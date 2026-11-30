import 'leaflet/dist/leaflet.css';

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import { StyleSheet, View } from 'react-native';

import { zoomForRegion, type MapRegion, type TripMapPin } from '@/utils/map-viewport';
import { pinMarkerHtml } from '@/utils/pin-marker';

import { TripMapFrame } from './trip-map-frame';
import type { TripMapHandle, TripMapProps } from './types';

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ANDIA_CSS_ID = 'andia-map-css';

type LeafletModule = typeof import('leaflet');
type LeafletMap = import('leaflet').Map;

type MapHost = HTMLElement & {
  __andiaPan?: (x: number, y: number) => void;
};

function leafletNamespace(mod: LeafletModule & { default?: LeafletModule }): LeafletModule {
  if (typeof mod.map === 'function') return mod;
  if (mod.default && typeof mod.default.map === 'function') return mod.default;
  const globalLeaflet = (globalThis as { leaflet?: LeafletModule }).leaflet;
  if (globalLeaflet && typeof globalLeaflet.map === 'function') return globalLeaflet;
  throw new Error('Leaflet did not load');
}

function slotElement(current: unknown): HTMLElement | null {
  if (typeof HTMLElement !== 'undefined' && current instanceof HTMLElement) return current;
  if (typeof document === 'undefined') return null;
  return document.getElementById('andia-trip-map-slot');
}

function ensureAndiaCss() {
  if (document.getElementById(ANDIA_CSS_ID)) return;
  const style = document.createElement('style');
  style.id = ANDIA_CSS_ID;
  style.textContent = `
    .andia-leaflet.leaflet-container {
      background: #e6e9ef;
      height: 100%;
      width: 100%;
      font-family: Outfit, system-ui, sans-serif;
      isolation: isolate;
      z-index: 0;
    }
    .andia-pin.leaflet-div-icon {
      background: transparent;
      border: none;
    }
    .andia-marker-badge {
      position: absolute;
      right: 0;
      bottom: 0;
      width: 14px;
      height: 14px;
      border-radius: 99px;
      background: #40a02b;
      border: 2px solid #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
    }
    .andia-marker-slash {
      position: absolute;
      width: 2px;
      height: 68%;
      background: #ffffff;
      border-radius: 1px;
      transform: rotate(40deg);
      pointer-events: none;
    }
    .andia-marker svg {
      display: block;
      pointer-events: none;
    }
  `;
  document.head.appendChild(style);
}

function pinIcon(L: LeafletModule, pin: TripMapPin) {
  if (!pin.coordinates) return L.divIcon({ className: 'andia-pin' });
  const { html, size } = pinMarkerHtml({ ...pin, coordinates: pin.coordinates });
  return L.divIcon({
    className: 'andia-pin',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html,
  });
}

function writeCenter(host: HTMLElement, map: LeafletMap, label: string) {
  const center = map.getCenter();
  host.dataset.latitude = center.lat.toFixed(5);
  host.dataset.longitude = center.lng.toFixed(5);
  host.dataset.zoom = map.getZoom().toFixed(1);
  host.dataset.regionLabel = label;
  host.setAttribute('aria-label', `Map centered on ${label}`);
}

/**
 * Web TripMap. Leaflet draws the tiles; pins and the stop list are local
 * data, so they stay visible when the tile server can't be reached.
 */
export const TripMap = forwardRef<TripMapHandle, TripMapProps>(function TripMap(
  {
    pins,
    region,
    recenterRegion,
    recenterLabel,
    regionLabel,
    floatingCard,
    emptyMessage,
    onClearFilters,
    onPinPress,
  },
  ref,
) {
  const slotRef = useRef<ComponentRef<typeof View> | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const pinsRef = useRef(pins);
  const regionRef = useRef(region);
  const recenterRegionRef = useRef(recenterRegion ?? region);
  const labelRef = useRef(regionLabel);
  const onPinPressRef = useRef(onPinPress);
  const syncRef = useRef<(() => void) | null>(null);
  const [tilesUnavailable, setTilesUnavailable] = useState(false);

  const pinSignature = pins
    .map((pin) =>
      [
        pin.id,
        pin.title,
        pin.color,
        pin.icon,
        pin.status,
        pin.emphasized ? '1' : '0',
        pin.coordinates?.latitude ?? '',
        pin.coordinates?.longitude ?? '',
      ].join(':'),
    )
    .join('|');
  const regionSignature = `${region.latitude},${region.longitude},${region.latitudeDelta},${region.longitudeDelta}`;

  useEffect(() => {
    pinsRef.current = pins;
    regionRef.current = region;
    recenterRegionRef.current = recenterRegion ?? region;
    labelRef.current = regionLabel;
    onPinPressRef.current = onPinPress;
  }, [onPinPress, pins, recenterRegion, region, regionLabel]);

  function moveTo(target: MapRegion, animate: boolean) {
    const map = mapRef.current;
    if (!map) return;
    map.setView([target.latitude, target.longitude], zoomForRegion(target), { animate });
  }

  useImperativeHandle(
    ref,
    () => ({
      recenter() {
        moveTo(recenterRegionRef.current, true);
      },
      focusRegion(target: MapRegion) {
        moveTo(target, true);
      },
    }),
    [],
  );

  useEffect(() => {
    const slot = slotElement(slotRef.current);
    if (!slot) return;

    let disposed = false;
    let map: LeafletMap | null = null;
    let resizeObserver: ResizeObserver | null = null;

    void (async () => {
      try {
        const loaded = await import('leaflet');
        if (disposed) return;
        const L = leafletNamespace(loaded);
        ensureAndiaCss();

        const host = document.createElement('div');
        host.className = 'andia-leaflet';
        host.dataset.testid = 'trip-map-canvas';
        host.style.position = 'absolute';
        host.style.inset = '0';
        slot.appendChild(host);

        const current = regionRef.current;
        map = L.map(host, {
          zoomControl: false,
          attributionControl: true,
          center: [current.latitude, current.longitude],
          zoom: zoomForRegion(current),
          scrollWheelZoom: true,
        });
        if (disposed) {
          map.remove();
          host.remove();
          return;
        }

        mapRef.current = map;
        const activeMap = map;
        writeCenter(host, activeMap, labelRef.current);
        activeMap.on('moveend', () => writeCenter(host, activeMap, labelRef.current));

        const tiles = L.tileLayer(TILE_URL, {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        });
        let loadedTile = false;
        tiles.on('tileload', () => {
          loadedTile = true;
          setTilesUnavailable(false);
        });
        tiles.on('tileerror', () => {
          if (!loadedTile) setTilesUnavailable(true);
        });
        tiles.addTo(activeMap);

        const group = L.layerGroup().addTo(activeMap);
        syncRef.current = () => {
          group.clearLayers();
          for (const pin of pinsRef.current) {
            if (!pin.coordinates) continue;
            const marker = L.marker([pin.coordinates.latitude, pin.coordinates.longitude], {
              icon: pinIcon(L, pin),
              keyboard: true,
              title: pin.title,
              zIndexOffset: pin.emphasized ? 500 : pin.status === 'skipped' ? -100 : 0,
            });
            marker.on('click', () => {
              const latest = pinsRef.current.find((item) => item.id === pin.id);
              if (latest) onPinPressRef.current?.(latest);
            });
            group.addLayer(marker);
          }
        };
        syncRef.current();

        const hostWithPan = host as MapHost;
        // Exposed so the web e2e can pan the camera, then hit Recenter.
        hostWithPan.__andiaPan = (x, y) => activeMap.panBy([x, y]);

        resizeObserver = new ResizeObserver(() => activeMap.invalidateSize());
        resizeObserver.observe(slot);
        requestAnimationFrame(() => {
          if (disposed) return;
          activeMap.invalidateSize();
          writeCenter(host, activeMap, labelRef.current);
        });
      } catch {
        if (!disposed) setTilesUnavailable(true);
      }
    })();

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      syncRef.current = null;
      mapRef.current = null;
      map?.remove();
      slot.replaceChildren();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const current = regionRef.current;
    map.setView([current.latitude, current.longitude], zoomForRegion(current), { animate: false });
  }, [regionSignature]);

  useEffect(() => {
    syncRef.current?.();
  }, [pinSignature]);

  return (
    <TripMapFrame
      pins={pins}
      regionLabel={regionLabel}
      tilesUnavailable={tilesUnavailable}
      recenterLabel={recenterLabel}
      floatingCard={floatingCard}
      emptyMessage={emptyMessage}
      onClearFilters={onClearFilters}
      onRecenter={() => moveTo(recenterRegionRef.current, true)}
      onPinPress={onPinPress}
    >
      <View ref={slotRef} nativeID="andia-trip-map-slot" style={styles.canvas} />
    </TripMapFrame>
  );
});

const styles = StyleSheet.create({
  canvas: {
    flex: 1,
    minHeight: 240,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#e6e9ef',
  },
});
