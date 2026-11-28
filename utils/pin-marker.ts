import type { MapCoordinate, TripMapPin, TripMapPinStatus } from './map-viewport.ts';

const PLANNED_SIZE = 28;
const NEXT_SIZE = 36;

/**
 * Material icon paths (24px grid) for the CATEGORY_CONFIG names, plus `place`
 * when a stop's category is not one of the known ones.
 */
const GLYPHS: Record<string, string> = {
  star: 'M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
  hotel: 'M7 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm12-6h-8v7H3V5H1v15h2v-3h18v3h2v-9a4 4 0 0 0-4-4z',
  restaurant:
    'M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z',
  tram: 'M19 16.94V8.5c0-2.79-2.61-3.4-6.01-3.49l.76-1.51H17V2H7v1.5h4.75l-.76 1.52C7.86 5.11 5 5.73 5 8.5v8.44c0 1.45 1.19 2.66 2.59 2.97L6 21.5v.5h2.23l2-2H14l2 2h2v-.5L16.5 20h-.08c1.69 0 2.58-1.37 2.58-3.06zM12 18.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zM17 14H7V9h10z',
  'photo-camera':
    'M9 3 7.17 5H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.17L15 3zm3 15a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0-2a3 3 0 1 1 0-6 3 3 0 0 1 0 6z',
  lightbulb:
    'M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7z',
  place:
    'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z',
};

/** SF Symbols that match the Material names above. Same mapping as IconSymbol. */
const APPLE_SYMBOLS: Record<string, string> = {
  star: 'star.fill',
  hotel: 'bed.double.fill',
  restaurant: 'fork.knife',
  tram: 'tram.fill',
  'photo-camera': 'camera.fill',
  lightbulb: 'lightbulb.fill',
  place: 'mappin.and.ellipse',
};

/** Circle variants that exist as SF Symbols, so the next stop reads larger. */
const APPLE_NEXT_SYMBOLS: Record<string, string> = {
  star: 'star.circle.fill',
  'photo-camera': 'camera.circle.fill',
  lightbulb: 'lightbulb.circle.fill',
  place: 'mappin.circle.fill',
};

const SAFE_COLOR = /^#[0-9a-fA-F]{6}$/;
const FALLBACK_COLOR = '#8839ef';

function escapeAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function markerColor(color: string): string {
  return SAFE_COLOR.test(color) ? color : FALLBACK_COLOR;
}

function glyphName(icon: string): string {
  return icon in GLYPHS ? icon : 'place';
}

function markerStatus(status: string | undefined): TripMapPinStatus {
  if (status === 'visited' || status === 'skipped') return status;
  return 'planned';
}

export function pinAccessibilityLabel(
  pin: Pick<TripMapPin, 'title' | 'status' | 'emphasized'>,
): string {
  if (pin.emphasized) return `Up next: ${pin.title}`;
  if (pin.status === 'visited') return `${pin.title}, visited`;
  if (pin.status === 'skipped') return `${pin.title}, skipped`;
  return pin.title;
}

/**
 * Apple marker glyph. The balloon tint stays the category color.
 * Visited and skipped swap in a status symbol because a marker holds one glyph.
 */
export function appleMarkerSymbol(pin: Pick<TripMapPin, 'icon' | 'status' | 'emphasized'>): string {
  const status = markerStatus(pin.status);
  if (status === 'visited') return 'checkmark.circle.fill';
  if (status === 'skipped') return 'xmark.circle.fill';
  const icon = glyphName(pin.icon);
  if (pin.emphasized && APPLE_NEXT_SYMBOLS[icon]) return APPLE_NEXT_SYMBOLS[icon];
  return APPLE_SYMBOLS[icon];
}

export function pinCallout(pin: Pick<TripMapPin, 'title' | 'subtitle' | 'status' | 'emphasized'>): {
  title: string;
  snippet?: string;
} {
  const state = pin.emphasized
    ? 'Up next'
    : pin.status === 'visited'
      ? 'Visited'
      : pin.status === 'skipped'
        ? 'Skipped'
        : undefined;
  const snippet = [state, pin.subtitle].filter(Boolean).join(' · ');
  return { title: pin.title, snippet: snippet || undefined };
}

/**
 * Leaflet HTML for one stop. Category color and glyph stay on every state.
 * Visited adds a check badge, skipped fades and slashes the pin, and the
 * next stop is larger with a halo in the same color.
 */
export function pinMarkerHtml(pin: TripMapPin & { coordinates: MapCoordinate }): {
  html: string;
  size: number;
} {
  const status = markerStatus(pin.status);
  const emphasized = Boolean(pin.emphasized) && status === 'planned';
  const color = markerColor(pin.color);
  const icon = glyphName(pin.icon);
  const size = emphasized ? NEXT_SIZE : PLANNED_SIZE;
  const glyph = emphasized ? 16 : 14;
  const shadow = emphasized
    ? `box-shadow:0 0 0 4px ${color}66,0 1px 4px rgba(76,79,105,.35);`
    : 'box-shadow:0 1px 4px rgba(76,79,105,.35);';
  const classes = [
    'andia-marker',
    emphasized ? 'andia-marker-next' : '',
    status === 'visited' ? 'andia-marker-visited' : '',
    status === 'skipped' ? 'andia-marker-skipped' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const badge =
    status === 'visited'
      ? '<span data-testid="map-marker-badge" class="andia-marker-badge" aria-hidden="true"><svg viewBox="0 0 24 24" width="10" height="10"><path fill="#ffffff" d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg></span>'
      : '';
  const slash =
    status === 'skipped'
      ? '<span data-testid="map-marker-slash" class="andia-marker-slash"></span>'
      : '';
  const opacity = status === 'skipped' ? 'opacity:.5;' : '';
  const safeId = pin.id.replace(/[^a-zA-Z0-9_-]/g, '');

  const html = `<div data-testid="map-marker" data-pin-id="${escapeAttr(safeId)}" data-title="${escapeAttr(pin.title)}" data-latitude="${pin.coordinates.latitude}" data-longitude="${pin.coordinates.longitude}" data-color="${color}" data-icon="${icon}" data-status="${status}" data-emphasized="${emphasized ? 'true' : 'false'}" class="${classes}" role="img" aria-label="${escapeAttr(pinAccessibilityLabel({ ...pin, status, emphasized }))}" style="width:${size}px;height:${size}px;box-sizing:border-box;border-radius:99px;background:${color};border:2px solid #ffffff;display:flex;align-items:center;justify-content:center;position:relative;${shadow}${opacity}"><svg data-icon="${icon}" width="${glyph}" height="${glyph}" viewBox="0 0 24 24" aria-hidden="true"><path fill="#ffffff" fill-rule="evenodd" d="${GLYPHS[icon]}"/></svg>${badge}${slash}</div>`;

  return { html, size };
}
