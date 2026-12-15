import type { MediaItem, PlacePin, Trip } from '@/types/trip';

import {
  buildTripAlbum,
  buildTripHighlights,
  formatAlbumDayDate,
  type AlbumHighlightItem,
} from './album.ts';
import { inferMediaExtensionFromUri, padOrder, slugifyExportSegment } from './export-package.ts';
import { isIsoDate } from './trip-dates.ts';

export const INSTAGRAM_CAROUSEL_LIMIT = 10;
export const CAROUSEL_EXPORT_SCHEMA_VERSION = 1;

export type CarouselGroupBy = 'day' | 'place';
export type CollageLayoutKind = 'editorial' | 'grid' | 'carousel';

export interface InstagramCarouselGroup {
  id: string;
  groupIndex: number;
  groupBy: CarouselGroupBy;
  dayNumber: number;
  date: string;
  partNumber: number;
  partCount: number;
  partLabel: string | null;
  title: string;
  subtitle: string;
  folderName: string;
  placeIds: string[];
  placeTitles: string[];
  recommendedLayout: CollageLayoutKind;
  suggestedCaption: string;
  items: AlbumHighlightItem[];
}

export type EditorialCollageBand =
  { type: 'row'; indices: number[] } | { type: 'hero-split'; hero: number; side: [number, number] };

export interface CarouselExportFilePlan {
  groupId: string;
  groupIndex: number;
  groupFolder: string;
  slideOrder: number;
  mediaId: string;
  placePinId: string;
  sourceUri: string;
  mediaType: MediaItem['type'];
  /** Archive-relative path (`01-dia-01/01_colosseum.png`). */
  archivePath: string;
  fileName: string;
  extension: string;
  dayNumber: number;
  date: string;
  placeTitle: string;
  city: string;
  caption: string | null;
  createdAt: string;
  storyOrder: number | null;
}

export interface CarouselExportManifestItem {
  slideOrder: number;
  mediaId: string;
  type: MediaItem['type'];
  path: string;
  fileName: string;
  dayNumber: number;
  date: string;
  placeId: string;
  placeTitle: string;
  city: string;
  caption: string | null;
  createdAt: string;
  storyOrder: number | null;
}

export interface CarouselExportManifestGroup {
  groupOrder: number;
  id: string;
  title: string;
  subtitle: string;
  groupBy: CarouselGroupBy;
  folder: string;
  dayNumber: number;
  date: string;
  partNumber: number;
  partCount: number;
  placeIds: string[];
  placeTitles: string[];
  itemCount: number;
  maxItems: number;
  collageLayout: CollageLayoutKind;
  suggestedCaption: string;
  items: CarouselExportManifestItem[];
}

export interface CarouselExportManifest {
  schemaVersion: typeof CAROUSEL_EXPORT_SCHEMA_VERSION;
  kind: 'instagram-carousels';
  exportedAt: string;
  packageName: string;
  groupBy: CarouselGroupBy;
  scope: 'all' | 'single';
  carouselLimit: typeof INSTAGRAM_CAROUSEL_LIMIT;
  trip: {
    id: string;
    title: string;
    emoji: string | null;
    startDate: string;
    endDate: string;
    destinations: string[];
  };
  totals: {
    groups: number;
    media: number;
    missingFiles: number;
  };
  groups: CarouselExportManifestGroup[];
  missingFiles: Array<{
    mediaId: string;
    expectedPath: string;
    reason: string;
  }>;
}

export interface InstagramCarouselExportPlan {
  packageName: string;
  zipFileName: string;
  scope: 'all' | 'single';
  groupBy: CarouselGroupBy;
  files: CarouselExportFilePlan[];
  manifest: CarouselExportManifest;
}

export function getRecommendedCollageLayout(itemCount: number): CollageLayoutKind {
  if (itemCount <= 1) return 'carousel';
  if (itemCount <= 6) return 'editorial';
  return 'grid';
}

/**
 * Returns balanced editorial collage bands covering every slide `0..count-1`
 * without dropping or duplicating items (supports 1..10 Instagram carousel slides).
 */
export function buildEditorialCollageBands(count: number): EditorialCollageBand[] {
  const safeCount = Math.max(0, Math.min(INSTAGRAM_CAROUSEL_LIMIT, Math.trunc(count)));
  switch (safeCount) {
    case 0:
      return [];
    case 1:
      return [{ type: 'row', indices: [0] }];
    case 2:
      return [{ type: 'row', indices: [0, 1] }];
    case 3:
      return [{ type: 'hero-split', hero: 0, side: [1, 2] }];
    case 4:
      return [
        { type: 'row', indices: [0, 1] },
        { type: 'row', indices: [2, 3] },
      ];
    case 5:
      return [
        { type: 'row', indices: [0, 1] },
        { type: 'row', indices: [2, 3, 4] },
      ];
    case 6:
      return [
        { type: 'hero-split', hero: 0, side: [1, 2] },
        { type: 'row', indices: [3, 4, 5] },
      ];
    case 7:
      return [
        { type: 'hero-split', hero: 0, side: [1, 2] },
        { type: 'row', indices: [3, 4] },
        { type: 'row', indices: [5, 6] },
      ];
    case 8:
      return [
        { type: 'row', indices: [0, 1] },
        { type: 'row', indices: [2, 3, 4] },
        { type: 'row', indices: [5, 6, 7] },
      ];
    case 9:
      return [
        { type: 'hero-split', hero: 0, side: [1, 2] },
        { type: 'row', indices: [3, 4, 5] },
        { type: 'row', indices: [6, 7, 8] },
      ];
    default:
      return [
        { type: 'hero-split', hero: 0, side: [1, 2] },
        { type: 'row', indices: [3, 4, 5] },
        { type: 'row', indices: [6, 7, 8, 9] },
      ];
  }
}

/**
 * Returns balanced square grid rows covering every slide `0..count-1`
 * without single-tile orphan rows when possible.
 */
export function buildGridCollageRows(count: number): number[][] {
  const safeCount = Math.max(0, Math.min(INSTAGRAM_CAROUSEL_LIMIT, Math.trunc(count)));
  switch (safeCount) {
    case 0:
      return [];
    case 1:
      return [[0]];
    case 2:
      return [[0, 1]];
    case 3:
      return [[0, 1, 2]];
    case 4:
      return [
        [0, 1],
        [2, 3],
      ];
    case 5:
      return [
        [0, 1, 2],
        [3, 4],
      ];
    case 6:
      return [
        [0, 1, 2],
        [3, 4, 5],
      ];
    case 7:
      return [
        [0, 1, 2],
        [3, 4],
        [5, 6],
      ];
    case 8:
      return [
        [0, 1, 2],
        [3, 4, 5],
        [6, 7],
      ];
    case 9:
      return [
        [0, 1, 2],
        [3, 4, 5],
        [6, 7, 8],
      ];
    default:
      return [
        [0, 1, 2],
        [3, 4, 5],
        [6, 7, 8, 9],
      ];
  }
}

export function formatCarouselGroupFolderName({
  groupIndex,
  groupBy,
  dayNumber,
  placeTitle,
  partNumber,
  partCount,
}: {
  groupIndex: number;
  groupBy: CarouselGroupBy;
  dayNumber: number;
  placeTitle?: string;
  partNumber: number;
  partCount: number;
}): string {
  const prefix = `${padOrder(groupIndex, 2)}-dia-${padOrder(dayNumber, 2)}`;
  const partSuffix = partCount > 1 ? `-parte-${partNumber}` : '';
  if (groupBy === 'place') {
    const placeSlug = slugifyExportSegment(placeTitle ?? '', 'lugar', 32);
    return `${prefix}-${placeSlug}${partSuffix}`;
  }
  return `${prefix}${partSuffix}`;
}

export function formatCarouselSlideFileName({
  slideOrder,
  placeTitle,
  extension,
}: {
  slideOrder: number;
  placeTitle: string;
  extension: string;
}): string {
  const slug = slugifyExportSegment(placeTitle, 'lugar', 32);
  const ext = extension.startsWith('.') ? extension : `.${extension}`;
  return `${padOrder(slideOrder, 2)}_${slug}${ext}`;
}

function uniqueStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (!value || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

function buildSuggestedCaption({
  groupBy,
  dayNumber,
  placeTitles,
  cities,
  partNumber,
  partCount,
}: {
  groupBy: CarouselGroupBy;
  dayNumber: number;
  placeTitles: readonly string[];
  cities: readonly string[];
  partNumber: number;
  partCount: number;
}): string {
  const partSuffix = partCount > 1 ? ` (Part ${partNumber}/${partCount})` : '';
  const placeSummary = placeTitles.join(', ');
  const citySummary = cities.join(' · ');

  if (groupBy === 'place') {
    const lead = placeSummary || `Day ${dayNumber}`;
    return citySummary
      ? `${lead}${partSuffix} — ${citySummary} (Day ${dayNumber})`
      : `${lead}${partSuffix} (Day ${dayNumber})`;
  }

  const base = placeSummary
    ? `Day ${dayNumber}${partSuffix}: ${placeSummary}`
    : `Day ${dayNumber}${partSuffix}`;
  return citySummary ? `${base} — ${citySummary}` : base;
}

/**
 * Moves a highlight one step earlier or later within its carousel group by
 * swapping it with its adjacent group neighbor inside the trip's persisted
 * story sequence, leaving highlights from other groups in place.
 */
export function moveCarouselItemInStory(
  allHighlightIds: readonly string[],
  groupItemIds: readonly string[],
  mediaId: string,
  step: -1 | 1,
): string[] {
  const groupIdx = groupItemIds.indexOf(mediaId);
  const targetGroupIdx = groupIdx + step;
  if (groupIdx === -1 || targetGroupIdx < 0 || targetGroupIdx >= groupItemIds.length) {
    return [...allHighlightIds];
  }

  const neighborId = groupItemIds[targetGroupIdx]!;
  const allIdxA = allHighlightIds.indexOf(mediaId);
  const allIdxB = allHighlightIds.indexOf(neighborId);
  if (allIdxA === -1 || allIdxB === -1) {
    return [...allHighlightIds];
  }

  const next = [...allHighlightIds];
  [next[allIdxA], next[allIdxB]] = [next[allIdxB]!, next[allIdxA]!];
  return next;
}

/**
 * Suggests Instagram-ready carousel groups (up to 10 items per group) from the
 * active trip's highlights, grouped either by trip day or by place.
 *
 * Within each group, items keep the user's curated story sequence (`storyOrder`).
 * Groups exceeding the 10-item Instagram carousel cap are automatically split
 * into ordered sequential parts (`Part 1 of 2`, `Part 2 of 2`, ...).
 */
export interface SuggestInstagramCarouselOptions {
  groupBy?: CarouselGroupBy;
  maxItemsPerGroup?: number;
}

export function suggestInstagramCarouselGroups(
  trip: Pick<Trip, 'id' | 'startDate' | 'endDate'> | undefined,
  places: readonly PlacePin[],
  media: readonly MediaItem[],
  options?: SuggestInstagramCarouselOptions,
): InstagramCarouselGroup[] {
  const groupBy: CarouselGroupBy = options?.groupBy ?? 'day';
  const rawMax = Math.trunc(options?.maxItemsPerGroup ?? INSTAGRAM_CAROUSEL_LIMIT);
  const maxItems = Math.max(1, Math.min(INSTAGRAM_CAROUSEL_LIMIT, rawMax));

  const highlights = buildTripHighlights(trip, places, media);
  if (highlights.length === 0) return [];

  const album = buildTripAlbum(trip, places, media);
  const placeTimelineRank = new Map<string, number>();
  let timelineRank = 0;
  for (const day of album.days) {
    for (const section of day.places) {
      placeTimelineRank.set(section.place.id, timelineRank);
      timelineRank += 1;
    }
  }

  interface Bucket {
    key: string;
    sortRank: number;
    dayNumber: number;
    date: string;
    primaryPlace: PlacePin;
    items: AlbumHighlightItem[];
  }

  const buckets = new Map<string, Bucket>();

  for (const entry of highlights) {
    const key = groupBy === 'day' ? entry.date : entry.place.id;
    const existing = buckets.get(key);
    if (existing) {
      existing.items.push(entry);
    } else {
      const placeRank = placeTimelineRank.get(entry.place.id) ?? Number.MAX_SAFE_INTEGER;
      const sortRank = groupBy === 'day' ? entry.dayNumber : placeRank;
      buckets.set(key, {
        key,
        sortRank,
        dayNumber: entry.dayNumber,
        date: entry.date,
        primaryPlace: entry.place,
        items: [entry],
      });
    }
  }

  const orderedBuckets = [...buckets.values()].sort(
    (a, b) => a.sortRank - b.sortRank || a.dayNumber - b.dayNumber || a.key.localeCompare(b.key),
  );

  const groups: InstagramCarouselGroup[] = [];
  let groupIndex = 0;

  for (const bucket of orderedBuckets) {
    const partCount = Math.ceil(bucket.items.length / maxItems);
    for (let chunkIdx = 0; chunkIdx < partCount; chunkIdx += 1) {
      groupIndex += 1;
      const partNumber = chunkIdx + 1;
      const chunkItems = bucket.items.slice(chunkIdx * maxItems, (chunkIdx + 1) * maxItems);
      const placeIds = uniqueStrings(chunkItems.map((entry) => entry.place.id));
      const placeTitles = uniqueStrings(chunkItems.map((entry) => entry.place.title));
      const cities = uniqueStrings(chunkItems.map((entry) => entry.place.city.trim()));

      const formattedDate = formatAlbumDayDate(bucket.date);
      const dayTitle = `Day ${bucket.dayNumber} · ${formattedDate}`;
      const title = groupBy === 'day' ? dayTitle : bucket.primaryPlace.title;
      const subtitle = groupBy === 'day' ? placeTitles.join(' · ') : dayTitle;
      const partLabel = partCount > 1 ? `Part ${partNumber} of ${partCount}` : null;

      const folderName = formatCarouselGroupFolderName({
        groupIndex,
        groupBy,
        dayNumber: bucket.dayNumber,
        placeTitle: bucket.primaryPlace.title,
        partNumber,
        partCount,
      });

      const id =
        groupBy === 'day'
          ? `day-${padOrder(bucket.dayNumber, 2)}-p${partNumber}`
          : `place-${bucket.primaryPlace.id}-p${partNumber}`;

      groups.push({
        id,
        groupIndex,
        groupBy,
        dayNumber: bucket.dayNumber,
        date: bucket.date,
        partNumber,
        partCount,
        partLabel,
        title,
        subtitle,
        folderName,
        placeIds,
        placeTitles,
        recommendedLayout: getRecommendedCollageLayout(chunkItems.length),
        suggestedCaption: buildSuggestedCaption({
          groupBy,
          dayNumber: bucket.dayNumber,
          placeTitles,
          cities,
          partNumber,
          partCount,
        }),
        items: chunkItems,
      });
    }
  }

  return groups;
}

/**
 * Builds a deterministic Instagram carousel export plan where each carousel group
 * lives in its own folder with zero-padded ordered slides (`01_...`..`10_...`)
 * plus a root `manifest.json`.
 */
export function buildInstagramCarouselExportPlan({
  trip,
  groups,
  groupBy,
  scope = groups.length === 1 ? 'single' : 'all',
  layoutOverrides,
  exportedAt = new Date().toISOString(),
}: {
  trip: Trip;
  groups: readonly InstagramCarouselGroup[];
  groupBy: CarouselGroupBy;
  scope?: 'all' | 'single';
  layoutOverrides?: Readonly<Record<string, CollageLayoutKind>>;
  exportedAt?: string;
}): InstagramCarouselExportPlan {
  const tripSlug = slugifyExportSegment(trip.title, 'viagem', 40);
  const dateSuffix = isIsoDate(trip.startDate) ? `-${trip.startDate}` : '';
  const singleGroup = scope === 'single' ? groups[0] : undefined;

  const packageName =
    scope === 'single' && singleGroup
      ? `${tripSlug}-${singleGroup.folderName}-carousel`
      : `${tripSlug}${dateSuffix}-carousels-${groupBy}`;
  const zipFileName = `${packageName}.zip`;

  const files: CarouselExportFilePlan[] = [];
  const manifestGroups: CarouselExportManifestGroup[] = [];

  groups.forEach((group, idx) => {
    const groupOrder = idx + 1;
    const collageLayout = layoutOverrides?.[group.id] ?? group.recommendedLayout;
    const manifestItems: CarouselExportManifestItem[] = group.items.map((entry, slideIdx) => {
      const slideOrder = slideIdx + 1;
      const extension = inferMediaExtensionFromUri(entry.media.uri, entry.media.type);
      const fileName = formatCarouselSlideFileName({
        slideOrder,
        placeTitle: entry.place.title,
        extension,
      });
      const archivePath = `${group.folderName}/${fileName}`;

      files.push({
        groupId: group.id,
        groupIndex: groupOrder,
        groupFolder: group.folderName,
        slideOrder,
        mediaId: entry.media.id,
        placePinId: entry.place.id,
        sourceUri: entry.media.uri,
        mediaType: entry.media.type,
        archivePath,
        fileName,
        extension,
        dayNumber: entry.dayNumber,
        date: entry.date,
        placeTitle: entry.place.title,
        city: entry.place.city,
        caption: entry.media.caption ?? null,
        createdAt: entry.media.createdAt,
        storyOrder: entry.media.storyOrder ?? null,
      });

      return {
        slideOrder,
        mediaId: entry.media.id,
        type: entry.media.type,
        path: archivePath,
        fileName,
        dayNumber: entry.dayNumber,
        date: entry.date,
        placeId: entry.place.id,
        placeTitle: entry.place.title,
        city: entry.place.city,
        caption: entry.media.caption ?? null,
        createdAt: entry.media.createdAt,
        storyOrder: entry.media.storyOrder ?? null,
      };
    });

    manifestGroups.push({
      groupOrder,
      id: group.id,
      title: group.title,
      subtitle: group.subtitle,
      groupBy: group.groupBy,
      folder: group.folderName,
      dayNumber: group.dayNumber,
      date: group.date,
      partNumber: group.partNumber,
      partCount: group.partCount,
      placeIds: [...group.placeIds],
      placeTitles: [...group.placeTitles],
      itemCount: manifestItems.length,
      maxItems: INSTAGRAM_CAROUSEL_LIMIT,
      collageLayout,
      suggestedCaption: group.suggestedCaption,
      items: manifestItems,
    });
  });

  const manifest: CarouselExportManifest = {
    schemaVersion: CAROUSEL_EXPORT_SCHEMA_VERSION,
    kind: 'instagram-carousels',
    exportedAt,
    packageName,
    groupBy,
    scope,
    carouselLimit: INSTAGRAM_CAROUSEL_LIMIT,
    trip: {
      id: trip.id,
      title: trip.title,
      emoji: trip.emoji ?? null,
      startDate: trip.startDate,
      endDate: trip.endDate,
      destinations: [...trip.destinations],
    },
    totals: {
      groups: manifestGroups.filter((group) => group.itemCount > 0).length,
      media: files.length,
      missingFiles: 0,
    },
    groups: manifestGroups,
    missingFiles: [],
  };

  return {
    packageName,
    zipFileName,
    scope,
    groupBy,
    files,
    manifest,
  };
}

/**
 * Returns an updated carousel manifest recording any unreadable media files
 * that could not be packed into the ZIP archive.
 */
export function finalizeCarouselExportManifest(
  manifest: CarouselExportManifest,
  missingFiles: ReadonlyArray<{ mediaId: string; expectedPath: string; reason: string }>,
): CarouselExportManifest {
  if (missingFiles.length === 0) {
    return manifest;
  }

  const missingIds = new Set(missingFiles.map((entry) => entry.mediaId));
  const groups = manifest.groups.map((group) => {
    const items = group.items
      .filter((item) => !missingIds.has(item.mediaId))
      .map((item, idx) => ({ ...item, slideOrder: idx + 1 }));
    return {
      ...group,
      itemCount: items.length,
      items,
    };
  });

  const mediaTotal = groups.reduce((sum, group) => sum + group.itemCount, 0);

  return {
    ...manifest,
    totals: {
      groups: groups.filter((group) => group.itemCount > 0).length,
      media: mediaTotal,
      missingFiles: missingFiles.length,
    },
    groups,
    missingFiles: [...missingFiles],
  };
}
