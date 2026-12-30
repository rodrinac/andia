import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { MediaItem, PlacePin, Trip } from '@/types/trip';

import {
  buildStructuredExportPlan,
  createZipArchive,
  decodeDataUriBytes,
  finalizeExportManifest,
  type ExportManifest,
  type ZipArchiveEntry,
} from './export-package.ts';
import {
  buildInstagramCarouselExportPlan,
  finalizeCarouselExportManifest,
  type CarouselExportManifest,
  type CarouselGroupBy,
  type CollageLayoutKind,
  type InstagramCarouselGroup,
} from './instagram-carousel.ts';
import { readManagedMediaBytes } from './media-file-system';

const EXPORTS_FOLDER = 'exports';

export interface ShareStructuredTripExportResult {
  zipFileName: string;
  packageName: string;
  exportedMediaCount: number;
  missingMediaCount: number;
  skippedUnavailableCount: number;
  manifest: ExportManifest;
  delivery: 'native-share' | 'web-share' | 'web-download';
}

export interface ShareInstagramCarouselExportResult {
  zipFileName: string;
  packageName: string;
  exportedGroupCount: number;
  exportedMediaCount: number;
  missingMediaCount: number;
  manifest: CarouselExportManifest;
  delivery: 'native-share' | 'web-share' | 'web-download';
}

async function readSourceMediaBytes(
  sourceUri: string,
  mediaId?: string,
  resolveRemoteMediaBytes?: (mediaId: string) => Promise<Uint8Array | null>,
): Promise<Uint8Array> {
  const uri = sourceUri.trim();
  if (!uri) {
    throw new Error('Empty media URI');
  }
  if (uri.startsWith('shared-media://') && mediaId && resolveRemoteMediaBytes) {
    const remoteBytes = await resolveRemoteMediaBytes(mediaId);
    if (!remoteBytes) {
      throw new Error('Shared photo could not be downloaded for export');
    }
    return remoteBytes;
  }
  if (uri.startsWith('data:')) {
    return decodeDataUriBytes(uri);
  }

  const managedBytes = await readManagedMediaBytes(uri);
  if (managedBytes) {
    return managedBytes;
  }

  if (Platform.OS !== 'web' && uri.startsWith('file://')) {
    const file = new File(uri);
    if (!file.exists) {
      throw new Error('Local media file not found');
    }
    return file.bytes();
  }

  const response = await fetch(uri);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}

async function deliverWebZip(zipBytes: Uint8Array, zipFileName: string, shareTitle: string) {
  const arrayBuffer = zipBytes.buffer.slice(
    zipBytes.byteOffset,
    zipBytes.byteOffset + zipBytes.byteLength,
  ) as ArrayBuffer;
  const blob = new Blob([arrayBuffer], { type: 'application/zip' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    typeof globalThis.File === 'function'
  ) {
    try {
      const webFile = new globalThis.File([blob], zipFileName, { type: 'application/zip' });
      if (navigator.canShare({ files: [webFile] })) {
        await navigator.share({
          title: shareTitle,
          files: [webFile],
        });
        return 'web-share' as const;
      }
    } catch (error) {
      // If the user dismissed the share sheet, treat it as delivered rather than falling back to a surprise download.
      if (error instanceof Error && error.name === 'AbortError') {
        return 'web-share' as const;
      }
    }
  }

  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('Web download is unavailable in this environment.');
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = zipFileName;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
  return 'web-download' as const;
}

async function deliverNativeZip(
  zipBytes: Uint8Array,
  zipFileName: string,
  packageName: string,
  entries: readonly ZipArchiveEntry[],
) {
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('Sharing is not available on this device.');
  }

  const exportsDir = new Directory(Paths.cache, EXPORTS_FOLDER);
  if (!exportsDir.exists) {
    exportsDir.create({ intermediates: true, idempotent: true });
  }

  // Materialize the structured folder (`<cache>/exports/<packageName>/NN-dia/NN-lugar/...` + `manifest.json`)
  // and write `<cache>/exports/<zipFileName>` for the OS share sheet.
  const packageDir = new Directory(exportsDir, packageName);
  if (packageDir.exists) {
    packageDir.delete();
  }
  packageDir.create({ intermediates: true, idempotent: true });

  for (const entry of entries) {
    const segments = entry.path.split('/').filter(Boolean);
    const leafName = segments.pop();
    if (!leafName) continue;
    let currentDir = packageDir;
    for (const folderName of segments) {
      currentDir = new Directory(currentDir, folderName);
      if (!currentDir.exists) {
        currentDir.create({ intermediates: true, idempotent: true });
      }
    }
    const targetFile = new File(currentDir, leafName);
    if (targetFile.exists) {
      targetFile.delete();
    }
    targetFile.create({ intermediates: true, overwrite: true });
    targetFile.writeSync(entry.data);
  }

  const zipFile = new File(exportsDir, zipFileName);
  if (zipFile.exists) {
    zipFile.delete();
  }
  zipFile.create({ intermediates: true, overwrite: true });
  zipFile.writeSync(zipBytes);

  await Sharing.shareAsync(zipFile.uri, {
    mimeType: 'application/zip',
    UTI: 'public.zip-archive',
    dialogTitle: `Export ${packageName}`,
  });

  return 'native-share' as const;
}

/**
 * Builds and shares a structured export package (`NN-dia/NN-lugar/<files>` + `manifest.json`)
 * for the given trip. Uses the native share sheet on iOS/Android and Web Share / `.zip`
 * download on web.
 */
export async function exportAndShareTripPackage({
  trip,
  places,
  media,
  exportedAt = new Date().toISOString(),
  resolveRemoteMediaBytes,
}: {
  trip: Trip;
  places: readonly PlacePin[];
  media: readonly MediaItem[];
  exportedAt?: string;
  resolveRemoteMediaBytes?: (mediaId: string) => Promise<Uint8Array | null>;
}): Promise<ShareStructuredTripExportResult> {
  const plan = buildStructuredExportPlan({ trip, places, media, exportedAt });
  if (plan.files.length === 0) {
    if (plan.skippedUnavailableCount > 0) {
      throw new Error(
        'All media items in this album are unavailable. Re-add missing photos or videos before exporting.',
      );
    }
    throw new Error('Add at least one photo or video before exporting this album.');
  }

  const archiveEntries: ZipArchiveEntry[] = [];
  const missingFiles: Array<{ mediaId: string; expectedPath: string; reason: string }> = [];

  for (const filePlan of plan.files) {
    try {
      const bytes = await readSourceMediaBytes(
        filePlan.sourceUri,
        filePlan.mediaId,
        resolveRemoteMediaBytes,
      );
      const createdDate = new Date(filePlan.createdAt);
      const modifiedAt = Number.isNaN(createdDate.getTime()) ? new Date(exportedAt) : createdDate;
      archiveEntries.push({
        path: filePlan.archivePath,
        data: bytes,
        modifiedAt,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unable to read media file';
      missingFiles.push({
        mediaId: filePlan.mediaId,
        expectedPath: filePlan.archivePath,
        reason,
      });
    }
  }

  if (archiveEntries.length === 0) {
    throw new Error(
      'None of the media files could be read for export. Re-add missing files or export from the original device.',
    );
  }

  const finalManifest = finalizeExportManifest(plan.manifest, missingFiles);
  const manifestBytes = new TextEncoder().encode(`${JSON.stringify(finalManifest, null, 2)}\n`);
  const exportTimestamp = new Date(exportedAt);
  const manifestModifiedAt = Number.isNaN(exportTimestamp.getTime()) ? new Date() : exportTimestamp;

  const fullEntries: ZipArchiveEntry[] = [
    {
      path: 'manifest.json',
      data: manifestBytes,
      modifiedAt: manifestModifiedAt,
    },
    ...archiveEntries,
  ];

  const zipBytes = createZipArchive(fullEntries);
  const delivery =
    Platform.OS === 'web'
      ? await deliverWebZip(zipBytes, plan.zipFileName, `${trip.title} — Album Export`)
      : await deliverNativeZip(zipBytes, plan.zipFileName, plan.packageName, fullEntries);

  return {
    zipFileName: plan.zipFileName,
    packageName: plan.packageName,
    exportedMediaCount: archiveEntries.length,
    missingMediaCount: missingFiles.length,
    skippedUnavailableCount: plan.skippedUnavailableCount,
    manifest: finalManifest,
    delivery,
  };
}

/**
 * Builds and shares an Instagram carousel export package where each carousel
 * group is stored in its own folder with zero-padded ordered slides (`01_...`..`10_...`)
 * plus a root `manifest.json`.
 */
export async function exportAndShareCarouselGroups({
  trip,
  groups,
  groupBy,
  scope = groups.length === 1 ? 'single' : 'all',
  layoutOverrides,
  exportedAt = new Date().toISOString(),
  resolveRemoteMediaBytes,
}: {
  trip: Trip;
  groups: readonly InstagramCarouselGroup[];
  groupBy: CarouselGroupBy;
  scope?: 'all' | 'single';
  layoutOverrides?: Readonly<Record<string, CollageLayoutKind>>;
  exportedAt?: string;
  resolveRemoteMediaBytes?: (mediaId: string) => Promise<Uint8Array | null>;
}): Promise<ShareInstagramCarouselExportResult> {
  const plan = buildInstagramCarouselExportPlan({
    trip,
    groups,
    groupBy,
    scope,
    layoutOverrides,
    exportedAt,
  });
  if (plan.files.length === 0) {
    throw new Error('Mark at least one highlight before exporting Instagram carousels.');
  }

  const archiveEntries: ZipArchiveEntry[] = [];
  const missingFiles: Array<{ mediaId: string; expectedPath: string; reason: string }> = [];

  for (const filePlan of plan.files) {
    try {
      const bytes = await readSourceMediaBytes(
        filePlan.sourceUri,
        filePlan.mediaId,
        resolveRemoteMediaBytes,
      );
      const createdDate = new Date(filePlan.createdAt);
      const modifiedAt = Number.isNaN(createdDate.getTime()) ? new Date(exportedAt) : createdDate;
      archiveEntries.push({
        path: filePlan.archivePath,
        data: bytes,
        modifiedAt,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unable to read media file';
      missingFiles.push({
        mediaId: filePlan.mediaId,
        expectedPath: filePlan.archivePath,
        reason,
      });
    }
  }

  if (archiveEntries.length === 0) {
    throw new Error(
      'None of the carousel media files could be read for export. Re-add missing files or export from the original device.',
    );
  }

  const finalManifest = finalizeCarouselExportManifest(plan.manifest, missingFiles);
  const manifestBytes = new TextEncoder().encode(`${JSON.stringify(finalManifest, null, 2)}\n`);
  const exportTimestamp = new Date(exportedAt);
  const manifestModifiedAt = Number.isNaN(exportTimestamp.getTime()) ? new Date() : exportTimestamp;

  const fullEntries: ZipArchiveEntry[] = [
    {
      path: 'manifest.json',
      data: manifestBytes,
      modifiedAt: manifestModifiedAt,
    },
    ...archiveEntries,
  ];

  const zipBytes = createZipArchive(fullEntries);
  const delivery =
    Platform.OS === 'web'
      ? await deliverWebZip(zipBytes, plan.zipFileName, `${trip.title} — Instagram Carousels`)
      : await deliverNativeZip(zipBytes, plan.zipFileName, plan.packageName, fullEntries);

  return {
    zipFileName: plan.zipFileName,
    packageName: plan.packageName,
    exportedGroupCount: finalManifest.totals.groups,
    exportedMediaCount: archiveEntries.length,
    missingMediaCount: missingFiles.length,
    manifest: finalManifest,
    delivery,
  };
}
