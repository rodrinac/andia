import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

import { loadManagedMediaBlob, resolveDisplayMediaUriSync } from './media-file-system';
import { isIdbMediaUri } from './media-storage';

export const ORIGINAL_MAX_DIMENSION = 2048;
export const THUMB_MAX_DIMENSION = 400;
export const ORIGINAL_JPEG_QUALITY = 0.8;
export const THUMB_JPEG_QUALITY = 0.75;
export const MAX_SHARED_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_SHARED_THUMB_BYTES = 512 * 1024;

export type CompressedPhotoPair = {
  original: Uint8Array;
  thumb: Uint8Array;
  mime: 'image/jpeg';
};

async function readManipulatedBytes(uri: string): Promise<Uint8Array> {
  if (Platform.OS !== 'web' && uri.startsWith('file://')) {
    const file = new File(uri);
    const bytes = await file.bytes();
    try {
      if (file.exists) file.delete();
    } catch {
      // Best-effort temp file cleanup.
    }
    return bytes;
  }

  const response = await fetch(uri);
  if (!response.ok) {
    throw new Error(`Unable to read compressed image (HTTP ${response.status}).`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

function resizeTarget(
  width: number,
  height: number,
  maxDimension: number,
): { width?: number; height?: number } | null {
  const longest = Math.max(width, height);
  if (!Number.isFinite(longest) || longest <= maxDimension) {
    return null;
  }
  return width >= height ? { width: maxDimension } : { height: maxDimension };
}

/**
 * Compresses a local photo (native `media/...`, web `idb://media/...`, or direct URI)
 * into a <=2048px JPEG (~0.8 quality) and a <=400px thumbnail (~0.75 quality) on the client
 * so Cloudflare Workers never process image pixels.
 */
export async function compressPhotoForSharing(sourceUri: string): Promise<CompressedPhotoPair> {
  let playableUri = sourceUri;
  let temporaryObjectUrl: string | null = null;

  try {
    if (isIdbMediaUri(sourceUri)) {
      const blob = await loadManagedMediaBlob(sourceUri);
      if (!blob) {
        throw new Error('Stored photo could not be read from this device.');
      }
      temporaryObjectUrl = URL.createObjectURL(blob);
      playableUri = temporaryObjectUrl;
    } else {
      playableUri = resolveDisplayMediaUriSync(sourceUri);
    }

    const baseCtx = ImageManipulator.manipulate(playableUri);
    const baseRef = await baseCtx.renderAsync();
    const { width, height } = baseRef;

    const origResize = resizeTarget(width, height, ORIGINAL_MAX_DIMENSION);
    const origResult = origResize
      ? await (
          await ImageManipulator.manipulate(playableUri).resize(origResize).renderAsync()
        ).saveAsync({
          format: SaveFormat.JPEG,
          compress: ORIGINAL_JPEG_QUALITY,
        })
      : await baseRef.saveAsync({
          format: SaveFormat.JPEG,
          compress: ORIGINAL_JPEG_QUALITY,
        });

    const thumbResize = resizeTarget(width, height, THUMB_MAX_DIMENSION);
    const thumbResult = thumbResize
      ? await (
          await ImageManipulator.manipulate(playableUri).resize(thumbResize).renderAsync()
        ).saveAsync({
          format: SaveFormat.JPEG,
          compress: THUMB_JPEG_QUALITY,
        })
      : await baseRef.saveAsync({
          format: SaveFormat.JPEG,
          compress: THUMB_JPEG_QUALITY,
        });

    const [original, thumb] = await Promise.all([
      readManipulatedBytes(origResult.uri),
      readManipulatedBytes(thumbResult.uri),
    ]);

    if (original.byteLength > MAX_SHARED_PHOTO_BYTES) {
      throw new Error('Photo exceeds the 5 MB limit.');
    }
    if (thumb.byteLength > MAX_SHARED_THUMB_BYTES) {
      throw new Error('Photo thumbnail exceeds the 512 KB limit.');
    }

    return {
      original,
      thumb,
      mime: 'image/jpeg',
    };
  } finally {
    if (temporaryObjectUrl) {
      URL.revokeObjectURL(temporaryObjectUrl);
    }
  }
}
