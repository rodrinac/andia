import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import {
  MEDIA_ROOT_FOLDER,
  normalizeDirectoryUri,
  type MediaStorageAdapter,
} from './media-storage.ts';

/** Durable app-owned folder: `<documents>/media`. */
export function getMediaRootUri(): string {
  return new Directory(Paths.document, MEDIA_ROOT_FOLDER).uri;
}

/**
 * Wraps the expo-file-system API for trip media. Only call on native builds:
 * the web build has no durable filesystem here, so web keeps picker URIs in
 * memory for the session and skips persistence entirely.
 */
export const mediaStorageAdapter: MediaStorageAdapter = {
  ensureDirectory(uri) {
    const directory = new Directory(uri);
    if (!directory.exists) {
      directory.create({ intermediates: true, idempotent: true });
    }
  },
  copyFile(sourceUri, destinationUri) {
    const source = new File(sourceUri);
    const destination = new File(destinationUri);
    if (destination.exists) {
      destination.delete();
    }
    source.copySync(destination);
  },
  deleteFile(uri) {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  },
  deleteDirectory(uri) {
    const directory = new Directory(normalizeDirectoryUri(uri));
    if (directory.exists) {
      directory.delete();
    }
  },
};

/** Native builds copy media into app documents; web keeps session-only URIs. */
export const supportsDurableMedia = Platform.OS !== 'web';
