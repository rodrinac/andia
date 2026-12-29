import type {
  Coordinates,
  MediaItem,
  PlaceCategory,
  PlacePin,
  PlaceStatus,
  Trip,
} from '@/types/trip';

import { buildTripAlbum, buildTripHighlights } from './album.ts';
import { getDaysBetween, isIsoDate, MAX_TRIP_DAYS } from './trip-dates.ts';
import { orderDayStops } from './stop-order.ts';

export const EXPORT_MANIFEST_SCHEMA_VERSION = 1;

const PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.gif']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.m4v']);

const DATA_URI_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-m4v': '.m4v',
};

export interface ExportPackageFilePlan {
  mediaId: string;
  placePinId: string;
  sourceUri: string;
  mediaType: MediaItem['type'];
  /** Archive-relative path (`01-dia/01-colosseum/0001_01-01-001_colosseum.jpg`). */
  archivePath: string;
  fileName: string;
  extension: string;
  dayFolder: string;
  placeFolder: string;
  dayNumber: number;
  date: string;
  placeIndex: number;
  itemIndex: number;
  globalOrder: number;
  caption: string | null;
  createdAt: string;
  sortOrder: number;
  isHighlight: boolean;
  storyOrder: number | null;
}

export interface ExportManifestItem {
  order: number;
  mediaId: string;
  type: MediaItem['type'];
  path: string;
  fileName: string;
  caption: string | null;
  createdAt: string;
  sortOrder: number;
  isHighlight: boolean;
  storyOrder: number | null;
}

export interface ExportManifestStop {
  id: string;
  orderInDay: number;
  timelineOrderInDay: number;
  folder: string | null;
  title: string;
  city: string;
  category: PlaceCategory;
  status: PlaceStatus;
  date: string;
  startTime: string | null;
  endTime: string | null;
  coordinates: Coordinates | null;
  notes: string | null;
  tips: string | null;
  reservationInfo: string | null;
  externalLink: string | null;
  mediaCount: number;
  items: ExportManifestItem[];
}

export interface ExportManifestDay {
  dayNumber: number;
  date: string;
  folder: string | null;
  mediaCount: number;
  stops: ExportManifestStop[];
}

export interface ExportManifestStoryItem {
  storyOrder: number;
  mediaId: string;
  dayNumber: number;
  date: string;
  placeId: string;
  placeTitle: string;
  path: string;
  caption: string | null;
}

export interface ExportManifest {
  schemaVersion: typeof EXPORT_MANIFEST_SCHEMA_VERSION;
  exportedAt: string;
  packageName: string;
  trip: {
    id: string;
    title: string;
    emoji: string | null;
    startDate: string;
    endDate: string;
    destinations: string[];
  };
  totals: {
    daysWithMedia: number;
    stops: number;
    stopsWithMedia: number;
    media: number;
    highlights: number;
    missingFiles: number;
  };
  days: ExportManifestDay[];
  storyHighlights: ExportManifestStoryItem[];
  missingFiles: Array<{
    mediaId: string;
    expectedPath: string;
    reason: string;
  }>;
}

export interface StructuredExportPlan {
  packageName: string;
  zipFileName: string;
  files: ExportPackageFilePlan[];
  manifest: ExportManifest;
  skippedUnavailableCount: number;
}

export interface ZipArchiveEntry {
  /** Forward-slash relative path inside the ZIP archive (no leading slash). */
  path: string;
  data: Uint8Array;
  modifiedAt?: Date;
}

/**
 * Turns arbitrary text into an ASCII lowercase hyphenated slug suitable for
 * portable cross-platform folder and file names (`"Café de Flore!"` -> `"cafe-de-flore"`).
 */
export function slugifyExportSegment(value: string, fallback: string, maxLength = 40): string {
  const normalized = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!normalized) return fallback;
  return normalized.slice(0, maxLength).replace(/-+$/g, '') || fallback;
}

export function padOrder(value: number, width: number): string {
  return String(Math.max(0, Math.trunc(value))).padStart(width, '0');
}

export function inferMediaExtensionFromUri(uri: string, mediaType: MediaItem['type']): string {
  const trimmed = uri.trim();
  if (trimmed.startsWith('data:')) {
    const mimeMatch = /^data:([^;,]+)/i.exec(trimmed);
    const mime = mimeMatch?.[1]?.toLowerCase() ?? '';
    const mapped = DATA_URI_MIME_EXTENSIONS[mime];
    if (mapped) return mapped;
    return mediaType === 'video' ? '.mp4' : '.jpg';
  }

  const cleanPath = trimmed.split(/[?#]/, 1)[0] ?? '';
  const extMatch = /(\.[a-zA-Z0-9]{1,5})$/.exec(cleanPath);
  if (extMatch) {
    const lower = extMatch[1]!.toLowerCase();
    if (mediaType === 'video' && VIDEO_EXTENSIONS.has(lower)) {
      return lower;
    }
    if (mediaType === 'photo' && PHOTO_EXTENSIONS.has(lower)) {
      return lower === '.jpeg' ? '.jpg' : lower;
    }
  }

  return mediaType === 'video' ? '.mp4' : '.jpg';
}

export function formatDayFolderName(dayNumber: number): string {
  return `${padOrder(dayNumber, 2)}-dia`;
}

export function formatPlaceFolderName(placeOrderInDay: number, placeTitle: string): string {
  const slug = slugifyExportSegment(placeTitle, 'lugar', 36);
  return `${padOrder(placeOrderInDay, 2)}-${slug}`;
}

/**
 * Predictable, zero-padded filename that preserves full chronological and gallery
 * order even when imported flat into Google Photos (`0001_01-01-001_colosseum.jpg`).
 */
export function formatExportMediaFileName({
  globalOrder,
  dayNumber,
  placeIndex,
  itemIndex,
  placeTitle,
  extension,
}: {
  globalOrder: number;
  dayNumber: number;
  placeIndex: number;
  itemIndex: number;
  placeTitle: string;
  extension: string;
}): string {
  const slug = slugifyExportSegment(placeTitle, 'lugar', 32);
  const ext = extension.startsWith('.') ? extension : `.${extension}`;
  return `${padOrder(globalOrder, 4)}_${padOrder(dayNumber, 2)}-${padOrder(placeIndex, 2)}-${padOrder(itemIndex, 3)}_${slug}${ext}`;
}

/**
 * Builds a deterministic structured export plan (`NN-dia/NN-lugar/<file>` + `manifest.json`)
 * for the active trip without touching the filesystem.
 */
export function buildStructuredExportPlan({
  trip,
  places,
  media,
  exportedAt = new Date().toISOString(),
}: {
  trip: Trip;
  places: readonly PlacePin[];
  media: readonly MediaItem[];
  exportedAt?: string;
}): StructuredExportPlan {
  const tripSlug = slugifyExportSegment(trip.title, 'viagem', 40);
  const dateSuffix = isIsoDate(trip.startDate) ? `-${trip.startDate}` : '';
  const packageName = `${tripSlug}${dateSuffix}-album`;
  const zipFileName = `${packageName}.zip`;

  const album = buildTripAlbum(trip, places, media);
  const highlights = buildTripHighlights(trip, places, media);

  const albumDaysByDate = new Map(album.days.map((day) => [day.date, day]));
  const tripDates =
    isIsoDate(trip.startDate) && isIsoDate(trip.endDate) && trip.startDate <= trip.endDate
      ? getDaysBetween(trip.startDate, trip.endDate).slice(0, MAX_TRIP_DAYS)
      : [];

  const placesByDate = new Map<string, PlacePin[]>();
  for (const place of places) {
    if (place.tripId !== trip.id) continue;
    const bucket = placesByDate.get(place.date);
    if (bucket) bucket.push(place);
    else placesByDate.set(place.date, [place]);
  }

  const files: ExportPackageFilePlan[] = [];
  const pathByMediaId = new Map<string, string>();
  const manifestDays: ExportManifestDay[] = [];

  let globalOrder = 0;
  let totalStops = 0;
  let skippedUnavailableCount = 0;

  tripDates.forEach((date, dayIdx) => {
    const dayNumber = dayIdx + 1;
    const orderedStops = orderDayStops(placesByDate.get(date) ?? []);
    const albumDay = albumDaysByDate.get(date);
    if (orderedStops.length === 0 && !albumDay) {
      return;
    }

    const mediaByPlaceId = new Map<string, MediaItem[]>();
    let dayAvailableCount = 0;
    for (const section of albumDay?.places ?? []) {
      const availableMedia = section.media.filter((item) => !item.unavailable);
      skippedUnavailableCount += section.media.length - availableMedia.length;
      if (availableMedia.length > 0) {
        mediaByPlaceId.set(section.place.id, availableMedia);
        dayAvailableCount += availableMedia.length;
      }
    }

    const dayFolder = dayAvailableCount > 0 ? formatDayFolderName(dayNumber) : null;

    let exportedStopOrder = 0;
    const manifestStops: ExportManifestStop[] = [];

    orderedStops.forEach((stop, timelineIdx) => {
      totalStops += 1;
      const stopMedia = mediaByPlaceId.get(stop.id) ?? [];
      const hasMedia = stopMedia.length > 0;
      if (hasMedia) {
        exportedStopOrder += 1;
      }

      const placeIndex = hasMedia ? exportedStopOrder : 0;
      const placeFolder =
        hasMedia && dayFolder ? formatPlaceFolderName(placeIndex, stop.title) : null;

      const manifestItems: ExportManifestItem[] = stopMedia.map((item, itemIdx) => {
        globalOrder += 1;
        const itemIndex = itemIdx + 1;
        const extension = inferMediaExtensionFromUri(item.uri, item.type);
        const fileName = formatExportMediaFileName({
          globalOrder,
          dayNumber,
          placeIndex,
          itemIndex,
          placeTitle: stop.title,
          extension,
        });
        const archivePath = `${dayFolder}/${placeFolder}/${fileName}`;
        pathByMediaId.set(item.id, archivePath);

        const planEntry: ExportPackageFilePlan = {
          mediaId: item.id,
          placePinId: stop.id,
          sourceUri: item.uri,
          mediaType: item.type,
          archivePath,
          fileName,
          extension,
          dayFolder: dayFolder!,
          placeFolder: placeFolder!,
          dayNumber,
          date,
          placeIndex,
          itemIndex,
          globalOrder,
          caption: item.caption ?? null,
          createdAt: item.createdAt,
          sortOrder: item.sortOrder,
          isHighlight: Boolean(item.isHighlight),
          storyOrder: item.storyOrder ?? null,
        };
        files.push(planEntry);

        return {
          order: globalOrder,
          mediaId: item.id,
          type: item.type,
          path: archivePath,
          fileName,
          caption: item.caption ?? null,
          createdAt: item.createdAt,
          sortOrder: item.sortOrder,
          isHighlight: Boolean(item.isHighlight),
          storyOrder: item.storyOrder ?? null,
        };
      });

      manifestStops.push({
        id: stop.id,
        orderInDay: placeIndex,
        timelineOrderInDay: timelineIdx + 1,
        folder: dayFolder && placeFolder ? `${dayFolder}/${placeFolder}` : null,
        title: stop.title,
        city: stop.city,
        category: stop.category,
        status: stop.status,
        date: stop.date,
        startTime: stop.startTime ?? null,
        endTime: stop.endTime ?? null,
        coordinates: stop.coordinates ?? null,
        notes: stop.notes ?? null,
        tips: stop.tips ?? null,
        reservationInfo: stop.reservationInfo ?? null,
        externalLink: stop.externalLink ?? null,
        mediaCount: manifestItems.length,
        items: manifestItems,
      });
    });

    manifestDays.push({
      dayNumber,
      date,
      folder: dayFolder,
      mediaCount: dayAvailableCount,
      stops: manifestStops,
    });
  });

  const storyHighlights: ExportManifestStoryItem[] = highlights
    .map((entry, idx) => {
      const archivePath = pathByMediaId.get(entry.media.id);
      if (!archivePath) return null;
      return {
        storyOrder: idx + 1,
        mediaId: entry.media.id,
        dayNumber: entry.dayNumber,
        date: entry.date,
        placeId: entry.place.id,
        placeTitle: entry.place.title,
        path: archivePath,
        caption: entry.media.caption ?? null,
      };
    })
    .filter((entry): entry is ExportManifestStoryItem => entry !== null);

  const manifest: ExportManifest = {
    schemaVersion: EXPORT_MANIFEST_SCHEMA_VERSION,
    exportedAt,
    packageName,
    trip: {
      id: trip.id,
      title: trip.title,
      emoji: trip.emoji ?? null,
      startDate: trip.startDate,
      endDate: trip.endDate,
      destinations: [...trip.destinations],
    },
    totals: {
      daysWithMedia: manifestDays.filter((day) => day.mediaCount > 0).length,
      stops: totalStops,
      stopsWithMedia: manifestDays.reduce(
        (sum, day) => sum + day.stops.filter((stop) => stop.mediaCount > 0).length,
        0,
      ),
      media: files.length,
      highlights: storyHighlights.length,
      missingFiles: 0,
    },
    days: manifestDays,
    storyHighlights,
    missingFiles: [],
  };

  return {
    packageName,
    zipFileName,
    files,
    manifest,
    skippedUnavailableCount,
  };
}

/**
 * Returns a finalized manifest copy recording any unreadable media URIs that
 * could not be packed into the archive.
 */
export function finalizeExportManifest(
  manifest: ExportManifest,
  missingFiles: ReadonlyArray<{ mediaId: string; expectedPath: string; reason: string }>,
): ExportManifest {
  if (missingFiles.length === 0) {
    return manifest;
  }
  const missingIds = new Set(missingFiles.map((entry) => entry.mediaId));

  const days: ExportManifestDay[] = manifest.days.map((day) => {
    const stops = day.stops.map((stop) => {
      const items = stop.items.filter((item) => !missingIds.has(item.mediaId));
      return {
        ...stop,
        mediaCount: items.length,
        items,
      };
    });
    const mediaCount = stops.reduce((sum, stop) => sum + stop.mediaCount, 0);
    return {
      ...day,
      mediaCount,
      stops,
    };
  });

  const storyHighlights = manifest.storyHighlights
    .filter((item) => !missingIds.has(item.mediaId))
    .map((item, idx) => ({ ...item, storyOrder: idx + 1 }));

  return {
    ...manifest,
    totals: {
      ...manifest.totals,
      daysWithMedia: days.filter((day) => day.mediaCount > 0).length,
      stopsWithMedia: days.reduce(
        (sum, day) => sum + day.stops.filter((stop) => stop.mediaCount > 0).length,
        0,
      ),
      media: Math.max(0, manifest.totals.media - missingIds.size),
      highlights: storyHighlights.length,
      missingFiles: missingFiles.length,
    },
    days,
    storyHighlights,
    missingFiles: [...missingFiles],
  };
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.min(2107, Math.max(1980, date.getUTCFullYear()));
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Encodes an array of files into a standard PKZIP (`STORE`, UTF-8 flag `0x0800`)
 * archive without external dependencies. Photos and videos are already compressed,
 * so `STORE` avoids CPU spikes and memory overhead on mobile devices.
 */
export function createZipArchive(entries: readonly ZipArchiveEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const prepared = entries.map((entry) => {
    const cleanPath = entry.path.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBytes = encoder.encode(cleanPath);
    const crc = computeCrc32(entry.data);
    const { dosTime, dosDate } = encodeDosDateTime(entry.modifiedAt ?? new Date());
    return {
      nameBytes,
      data: entry.data,
      crc,
      dosTime,
      dosDate,
    };
  });

  let localBytesTotal = 0;
  let centralBytesTotal = 0;
  for (const item of prepared) {
    localBytesTotal += 30 + item.nameBytes.length + item.data.length;
    centralBytesTotal += 46 + item.nameBytes.length;
  }

  const totalSize = localBytesTotal + centralBytesTotal + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  let localOffset = 0;
  const localHeaderOffsets: number[] = [];

  for (const item of prepared) {
    localHeaderOffsets.push(localOffset);

    // Local file header signature (0x04034b50)
    view.setUint32(localOffset, 0x04034b50, true);
    view.setUint16(localOffset + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(localOffset + 6, 0x0800, true); // General purpose bit flag: UTF-8
    view.setUint16(localOffset + 8, 0, true); // Compression method: 0 (STORE)
    view.setUint16(localOffset + 10, item.dosTime, true);
    view.setUint16(localOffset + 12, item.dosDate, true);
    view.setUint32(localOffset + 14, item.crc, true);
    view.setUint32(localOffset + 18, item.data.length, true); // Compressed size
    view.setUint32(localOffset + 22, item.data.length, true); // Uncompressed size
    view.setUint16(localOffset + 26, item.nameBytes.length, true);
    view.setUint16(localOffset + 28, 0, true); // Extra field length

    output.set(item.nameBytes, localOffset + 30);
    output.set(item.data, localOffset + 30 + item.nameBytes.length);

    localOffset += 30 + item.nameBytes.length + item.data.length;
  }

  const centralDirectoryStart = localOffset;
  let centralOffset = centralDirectoryStart;

  prepared.forEach((item, index) => {
    // Central directory file header signature (0x02014b50)
    view.setUint32(centralOffset, 0x02014b50, true);
    view.setUint16(centralOffset + 4, 20, true); // Version made by
    view.setUint16(centralOffset + 6, 20, true); // Version needed to extract
    view.setUint16(centralOffset + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(centralOffset + 10, 0, true); // STORE
    view.setUint16(centralOffset + 12, item.dosTime, true);
    view.setUint16(centralOffset + 14, item.dosDate, true);
    view.setUint32(centralOffset + 16, item.crc, true);
    view.setUint32(centralOffset + 20, item.data.length, true);
    view.setUint32(centralOffset + 24, item.data.length, true);
    view.setUint16(centralOffset + 28, item.nameBytes.length, true);
    view.setUint16(centralOffset + 30, 0, true); // Extra field length
    view.setUint16(centralOffset + 32, 0, true); // Comment length
    view.setUint16(centralOffset + 34, 0, true); // Disk number start
    view.setUint16(centralOffset + 36, 0, true); // Internal file attributes
    view.setUint32(centralOffset + 38, 0, true); // External file attributes
    view.setUint32(centralOffset + 42, localHeaderOffsets[index]!, true);

    output.set(item.nameBytes, centralOffset + 46);
    centralOffset += 46 + item.nameBytes.length;
  });

  const centralDirectorySize = centralOffset - centralDirectoryStart;

  // End of central directory record (0x06054b50)
  view.setUint32(centralOffset, 0x06054b50, true);
  view.setUint16(centralOffset + 4, 0, true); // Disk number
  view.setUint16(centralOffset + 6, 0, true); // Disk where central directory starts
  view.setUint16(centralOffset + 8, prepared.length, true);
  view.setUint16(centralOffset + 10, prepared.length, true);
  view.setUint32(centralOffset + 12, centralDirectorySize, true);
  view.setUint32(centralOffset + 16, centralDirectoryStart, true);
  view.setUint16(centralOffset + 20, 0, true); // Comment length

  return output;
}

export function decodeDataUriBytes(dataUri: string): Uint8Array {
  const commaIndex = dataUri.indexOf(',');
  if (commaIndex === -1) {
    throw new Error('Malformed data URI');
  }
  const header = dataUri.slice(0, commaIndex).toLowerCase();
  const payload = dataUri.slice(commaIndex + 1);

  if (header.includes(';base64')) {
    const clean = payload.replace(/\s+/g, '');
    if (typeof globalThis.atob === 'function') {
      const binary = globalThis.atob(clean);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    }
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }

  return new TextEncoder().encode(decodeURIComponent(payload));
}
