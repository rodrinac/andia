import type { MediaItem } from '@/types/trip';

export const MEDIA_CAPTION_MAX_LENGTH = 140;

/** Returns the ids in a new order with `id` moved one step left (-1) or right (+1). Unchanged at the edges. */
export function moveMediaId(orderedIds: readonly string[], id: string, step: -1 | 1): string[] {
  const index = orderedIds.indexOf(id);
  const target = index + step;
  if (index === -1 || target < 0 || target >= orderedIds.length) {
    return [...orderedIds];
  }
  const next = [...orderedIds];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Trims a caption and drops it when empty; caps its length. */
export function normalizeCaption(raw: string): string | undefined {
  const trimmed = raw.trim().slice(0, MEDIA_CAPTION_MAX_LENGTH);
  return trimmed.length > 0 ? trimmed : undefined;
}

/** Media items for a place sorted by their saved order. */
export function sortMediaForGallery(items: readonly MediaItem[]): MediaItem[] {
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder);
}
