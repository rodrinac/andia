import 'leaflet/dist/leaflet.css';

import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Latte } from '@/constants/theme';
import type { Coordinates } from '@/types/trip';
import { zoomForRegion } from '@/utils/map-viewport';

import type { PointMapProps } from './types';

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const POINT_CSS_ID = 'andia-point-map-css';

type LeafletModule = typeof import('leaflet');
type LeafletMap = import('leaflet').Map;

function leafletNamespace(mod: LeafletModule & { default?: LeafletModule }): LeafletModule {
  if (typeof mod.map === 'function') return mod;
  if (mod.default && typeof mod.default.map === 'function') return mod.default;
  const globalLeaflet = (globalThis as { leaflet?: LeafletModule }).leaflet;
  if (globalLeaflet && typeof globalLeaflet.map === 'function') return globalLeaflet;
  throw new Error('Leaflet did not load');
}

function slotElement(current: unknown, id: string): HTMLElement | null {
  if (typeof HTMLElement !== 'undefined' && current instanceof HTMLElement) return current;
  if (typeof document === 'undefined') return null;
  return document.getElementById(id);
}

function ensurePointMapCss() {
  if (document.getElementById(POINT_CSS_ID)) return;
  const style = document.createElement('style');
  style.id = POINT_CSS_ID;
  style.textContent = `
    .andia-point-map.leaflet-container {
      background: #e6e9ef;
      height: 100%;
      width: 100%;
      font-family: Outfit, system-ui, sans-serif;
      touch-action: none;
    }
    .andia-point-pin.leaflet-div-icon {
      background: transparent;
      border: none;
    }
    .andia-point-map .leaflet-control-attribution {
      font-size: 10px;
    }
  `;
  document.head.appendChild(style);
}

function markerIcon(L: LeafletModule, coordinate: Coordinates) {
  return L.divIcon({
    className: 'andia-point-pin',
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    html: `<div data-testid="point-marker" data-latitude="${coordinate.latitude}" data-longitude="${coordinate.longitude}" style="width:18px;height:18px;border-radius:99px;background:#8839ef;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(76,79,105,.35)"></div>`,
  });
}

/**
 * Web single-pin map. A tap drops or moves the pin when `interactive` is set.
 */
export function PointMap({
  coordinate,
  region,
  interactive = false,
  onPick,
  testID = 'point-map',
}: PointMapProps) {
  const slotId = `andia-point-${testID.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const slotRef = useRef<ComponentRef<typeof View> | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const coordinateRef = useRef(coordinate);
  const regionRef = useRef(region);
  const onPickRef = useRef(onPick);
  const interactiveRef = useRef(interactive);
  const syncRef = useRef<(() => void) | null>(null);
  const [failed, setFailed] = useState(false);

  const coordinateKey = coordinate
    ? `${coordinate.latitude.toFixed(6)},${coordinate.longitude.toFixed(6)}`
    : '';

  useEffect(() => {
    coordinateRef.current = coordinate;
    regionRef.current = region;
    onPickRef.current = onPick;
    interactiveRef.current = interactive;
  }, [coordinate, interactive, onPick, region]);

  useEffect(() => {
    const slot = slotElement(slotRef.current, slotId);
    if (!slot) return;

    let disposed = false;
    let map: LeafletMap | null = null;

    void (async () => {
      try {
        const loaded = await import('leaflet');
        if (disposed) return;
        const L = leafletNamespace(loaded);
        ensurePointMapCss();

        const host = document.createElement('div');
        host.className = 'andia-point-map';
        host.dataset.testid = testID;
        host.style.position = 'absolute';
        host.style.inset = '0';
        host.setAttribute(
          'aria-label',
          interactiveRef.current ? 'Choose a location on the map' : 'Location map',
        );
        slot.appendChild(host);

        const current = regionRef.current;
        map = L.map(host, {
          zoomControl: false,
          attributionControl: true,
          center: [current.latitude, current.longitude],
          zoom: zoomForRegion(current),
          scrollWheelZoom: false,
          dragging: true,
        });
        if (disposed) {
          map.remove();
          host.remove();
          return;
        }

        mapRef.current = map;
        const activeMap = map;
        L.tileLayer(TILE_URL, {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(activeMap);

        const group = L.layerGroup().addTo(activeMap);
        syncRef.current = () => {
          group.clearLayers();
          const picked = coordinateRef.current;
          if (!picked) return;
          const marker = L.marker([picked.latitude, picked.longitude], {
            icon: markerIcon(L, picked),
            keyboard: true,
            title: 'Selected location',
          });
          group.addLayer(marker);
        };
        syncRef.current();

        activeMap.on('click', (event) => {
          if (!interactiveRef.current) return;
          const latlng = event.latlng;
          onPickRef.current?.({ latitude: latlng.lat, longitude: latlng.lng });
        });

        requestAnimationFrame(() => {
          if (disposed) return;
          activeMap.invalidateSize();
          host.dataset.ready = 'true';
        });
      } catch {
        if (!disposed) setFailed(true);
      }
    })();

    return () => {
      disposed = true;
      syncRef.current = null;
      mapRef.current = null;
      map?.remove();
      slot.replaceChildren();
    };
  }, [slotId, testID]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const current = regionRef.current;
    map.setView([current.latitude, current.longitude], zoomForRegion(current), { animate: false });
  }, [region.latitude, region.longitude, region.latitudeDelta, region.longitudeDelta]);

  useEffect(() => {
    syncRef.current?.();
  }, [coordinateKey]);

  return (
    <View style={styles.root}>
      <View ref={slotRef} nativeID={slotId} style={styles.canvas} />
      {failed ? (
        <View style={styles.fallback} pointerEvents="none">
          <Text style={styles.fallbackText}>Map preview unavailable</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    height: '100%',
    width: '100%',
  },
  canvas: {
    flex: 1,
    height: '100%',
    minHeight: 180,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#e6e9ef',
  },
  fallback: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  fallbackText: {
    fontSize: 13,
    color: Latte.subtext0,
    textAlign: 'center',
  },
});
