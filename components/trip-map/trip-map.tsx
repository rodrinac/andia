import { AppleMaps, GoogleMaps } from 'expo-maps';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { zoomForRegion, type MapRegion } from '@/utils/map-viewport';
import { appleMarkerSymbol, pinCallout } from '@/utils/pin-marker';

import { TripMapFrame } from './trip-map-frame';
import type { TripMapHandle, TripMapProps } from './types';
import { iconForPin, usePinIcons } from './use-pin-icons';

function cameraFor(region: MapRegion) {
  return {
    coordinates: {
      latitude: region.latitude,
      longitude: region.longitude,
    },
    zoom: zoomForRegion(region),
  };
}

/**
 * Native TripMap. iOS uses Apple Maps and Android uses Google Maps,
 * both through expo-maps. The public props stay the same as the web file.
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
  const icons = usePinIcons();
  const appleRef = useRef<AppleMaps.MapView | null>(null);
  const googleRef = useRef<GoogleMaps.MapView | null>(null);
  const regionRef = useRef(region);
  const recenterRegionRef = useRef(recenterRegion ?? region);
  const pinsRef = useRef(pins);
  const onPinPressRef = useRef(onPinPress);

  useEffect(() => {
    regionRef.current = region;
    recenterRegionRef.current = recenterRegion ?? region;
    pinsRef.current = pins;
    onPinPressRef.current = onPinPress;
  }, [onPinPress, pins, recenterRegion, region]);

  const camera = useMemo(() => cameraFor(region), [region]);

  const appleMarkers = useMemo<AppleMaps.Marker[]>(
    () =>
      pins.flatMap((pin) =>
        pin.coordinates
          ? [
              {
                id: pin.id,
                coordinates: pin.coordinates,
                title: pin.title,
                tintColor: pin.color,
                systemImage: appleMarkerSymbol(pin),
              },
            ]
          : [],
      ),
    [pins],
  );

  const googleMarkers = useMemo<GoogleMaps.Marker[]>(
    () =>
      pins.flatMap((pin) => {
        if (!pin.coordinates) return [];
        const callout = pinCallout(pin);
        return [
          {
            id: pin.id,
            coordinates: pin.coordinates,
            title: callout.title,
            snippet: callout.snippet,
            icon: iconForPin(icons, pin),
            anchor: { x: 0.5, y: 0.5 },
            zIndex: pin.emphasized ? 3 : pin.status === 'skipped' ? 0 : 1,
          },
        ];
      }),
    [icons, pins],
  );

  function moveTo(target: MapRegion, duration: number) {
    const next = cameraFor(target);
    if (Platform.OS === 'ios') {
      void appleRef.current?.setCameraPosition(next).catch(() => undefined);
      return;
    }
    if (Platform.OS === 'android') {
      void googleRef.current?.setCameraPosition({ ...next, duration }).catch(() => undefined);
    }
  }

  useImperativeHandle(
    ref,
    () => ({
      recenter() {
        moveTo(recenterRegionRef.current, 280);
      },
      focusRegion(target: MapRegion) {
        moveTo(target, 280);
      },
    }),
    [],
  );

  const regionSignature = `${region.latitude},${region.longitude},${region.latitudeDelta},${region.longitudeDelta}`;

  useEffect(() => {
    moveTo(regionRef.current, 0);
  }, [regionSignature]);

  function handleMarkerClick(marker: { id?: string }) {
    if (!marker.id) return;
    const pin = pinsRef.current.find((item) => item.id === marker.id);
    if (pin) onPinPressRef.current?.(pin);
  }

  const canvas =
    Platform.OS === 'ios' ? (
      <AppleMaps.View
        ref={appleRef}
        style={styles.map}
        cameraPosition={camera}
        markers={appleMarkers}
        onMarkerClick={handleMarkerClick}
        colorScheme={AppleMaps.MapColorScheme.LIGHT}
        uiSettings={{ compassEnabled: true, myLocationButtonEnabled: false }}
      />
    ) : Platform.OS === 'android' ? (
      <GoogleMaps.View
        ref={googleRef}
        style={styles.map}
        cameraPosition={camera}
        markers={googleMarkers}
        onMarkerClick={handleMarkerClick}
        colorScheme={GoogleMaps.MapColorScheme.LIGHT}
        uiSettings={{
          compassEnabled: true,
          myLocationButtonEnabled: false,
          zoomControlsEnabled: false,
          mapToolbarEnabled: false,
        }}
      />
    ) : (
      <View style={styles.map} />
    );

  return (
    <TripMapFrame
      pins={pins}
      regionLabel={regionLabel}
      tilesUnavailable={false}
      recenterLabel={recenterLabel}
      floatingCard={floatingCard}
      emptyMessage={emptyMessage}
      onClearFilters={onClearFilters}
      onRecenter={() => moveTo(recenterRegionRef.current, 280)}
      onPinPress={onPinPress}
    >
      <View
        testID="trip-map-canvas"
        accessibilityLabel={`Map centered on ${regionLabel}`}
        collapsable={false}
        style={styles.canvas}
      >
        {canvas}
      </View>
    </TripMapFrame>
  );
});

const styles = StyleSheet.create({
  canvas: {
    flex: 1,
    minHeight: 240,
  },
  map: {
    flex: 1,
  },
});
