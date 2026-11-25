import { AppleMaps, GoogleMaps } from 'expo-maps';
import { useEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { Latte } from '@/constants/theme';
import type { Coordinates } from '@/types/trip';
import { zoomForRegion, type MapRegion } from '@/utils/map-viewport';

import type { PointMapProps } from './types';

function cameraFor(region: MapRegion) {
  return {
    coordinates: {
      latitude: region.latitude,
      longitude: region.longitude,
    },
    zoom: zoomForRegion(region),
  };
}

function pickedCoordinate(coordinates: {
  latitude?: number;
  longitude?: number;
}): Coordinates | null {
  const { latitude, longitude } = coordinates;
  if (latitude == null || longitude == null) return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude };
}

/**
 * Native single-pin map. iOS uses Apple Maps and Android uses Google Maps.
 * The web file is the Leaflet version of the same props.
 */
export function PointMap({
  coordinate,
  region,
  interactive = false,
  onPick,
  testID = 'point-map',
}: PointMapProps) {
  const appleRef = useRef<AppleMaps.MapView | null>(null);
  const googleRef = useRef<GoogleMaps.MapView | null>(null);
  const { latitude, longitude, latitudeDelta, longitudeDelta } = region;
  const camera = useMemo(
    () => cameraFor({ latitude, longitude, latitudeDelta, longitudeDelta }),
    [latitude, longitude, latitudeDelta, longitudeDelta],
  );

  const appleMarkers = useMemo<AppleMaps.Marker[]>(
    () =>
      coordinate
        ? [
            {
              id: 'picked',
              coordinates: coordinate,
              title: 'Selected location',
              tintColor: Latte.mauve,
            },
          ]
        : [],
    [coordinate],
  );

  const googleMarkers = useMemo<GoogleMaps.Marker[]>(
    () =>
      coordinate ? [{ id: 'picked', coordinates: coordinate, title: 'Selected location' }] : [],
    [coordinate],
  );

  function handlePick(event: { coordinates: { latitude?: number; longitude?: number } }) {
    if (!interactive || !onPick) return;
    const next = pickedCoordinate(event.coordinates);
    if (next) onPick(next);
  }

  useEffect(() => {
    const next = cameraFor({ latitude, longitude, latitudeDelta, longitudeDelta });
    if (Platform.OS === 'ios') {
      void appleRef.current?.setCameraPosition(next).catch(() => undefined);
      return;
    }
    if (Platform.OS === 'android') {
      void googleRef.current?.setCameraPosition({ ...next, duration: 0 }).catch(() => undefined);
    }
  }, [latitude, longitude, latitudeDelta, longitudeDelta]);

  const canvas =
    Platform.OS === 'ios' ? (
      <AppleMaps.View
        ref={appleRef}
        style={styles.map}
        cameraPosition={camera}
        markers={appleMarkers}
        onMapClick={interactive ? handlePick : undefined}
        colorScheme={AppleMaps.MapColorScheme.LIGHT}
        uiSettings={{ compassEnabled: false, myLocationButtonEnabled: false }}
      />
    ) : Platform.OS === 'android' ? (
      <GoogleMaps.View
        ref={googleRef}
        style={styles.map}
        cameraPosition={camera}
        markers={googleMarkers}
        onMapClick={interactive ? handlePick : undefined}
        onPOIClick={interactive ? handlePick : undefined}
        colorScheme={GoogleMaps.MapColorScheme.LIGHT}
        uiSettings={{
          compassEnabled: false,
          myLocationButtonEnabled: false,
          zoomControlsEnabled: false,
          mapToolbarEnabled: false,
        }}
      />
    ) : (
      <View style={styles.map} />
    );

  return (
    <View testID={testID} style={styles.root}>
      {canvas}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    height: '100%',
    width: '100%',
  },
  map: {
    flex: 1,
  },
});
