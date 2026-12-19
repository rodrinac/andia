import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { PointMap } from '@/components/point-map/point-map';
import { Latte } from '@/constants/theme';
import type { Coordinates } from '@/types/trip';
import { isAndiaApiConfigured, searchPlaces, type PlaceSearchResult } from '@/utils/andia-api';
import {
  formatCoordinates,
  normalizeCoordinates,
  parseCoordinates,
  resolveCoordinates,
} from '@/utils/coordinates';
import { regionForPlace } from '@/utils/map-viewport';

const LOCATION_ERROR = 'Use latitude, longitude or a full Google Maps link.';

export type LocationCommit = { ok: true; coordinates?: Coordinates } | { ok: false };

export interface LocationFieldHandle {
  /** Empty is valid and clears the pin. Unreadable text returns `{ ok: false }`. */
  commit: () => Promise<LocationCommit>;
}

interface LocationFieldProps {
  city: string;
  initialCoordinates?: Coordinates;
  onSelectSearchResult?: (result: PlaceSearchResult) => void;
}

export const LocationField = forwardRef<LocationFieldHandle, LocationFieldProps>(
  function LocationField({ city, initialCoordinates, onSelectSearchResult }, ref) {
    const validInitial = normalizeCoordinates(initialCoordinates);
    const initialText = validInitial ? formatCoordinates(validInitial) : '';
    const textRef = useRef(initialText);
    const [text, setText] = useState(initialText);
    const [coordinates, setCoordinates] = useState<Coordinates | undefined>(validInitial);
    const [error, setError] = useState<string | null>(null);

    const apiEnabled = isAndiaApiConfigured();
    const [searchQuery, setSearchQuery] = useState('');
    const [searching, setSearching] = useState(false);
    const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
    const [searchSearched, setSearchSearched] = useState(false);
    const [searchError, setSearchError] = useState<string | null>(null);

    const apply = useCallback((nextText: string, nextCoordinates: Coordinates | undefined) => {
      textRef.current = nextText;
      setText(nextText);
      setCoordinates(nextCoordinates);
    }, []);

    const commit = useCallback(async (): Promise<LocationCommit> => {
      const raw = textRef.current.trim();
      if (!raw) {
        apply('', undefined);
        setError(null);
        return { ok: true, coordinates: undefined };
      }

      const parsed = await resolveCoordinates(raw);
      if (textRef.current.trim() !== raw) {
        const newerRaw = textRef.current.trim();
        if (!newerRaw) {
          apply('', undefined);
          setError(null);
          return { ok: true, coordinates: undefined };
        }
        const newer = parseCoordinates(newerRaw);
        if (!newer) {
          setError(LOCATION_ERROR);
          setCoordinates(undefined);
          return { ok: false };
        }
        apply(formatCoordinates(newer), newer);
        setError(null);
        return { ok: true, coordinates: newer };
      }

      if (!parsed) {
        setError(LOCATION_ERROR);
        setCoordinates(undefined);
        return { ok: false };
      }

      apply(formatCoordinates(parsed), parsed);
      setError(null);
      return { ok: true, coordinates: parsed };
    }, [apply]);

    useImperativeHandle(ref, () => ({ commit }), [commit]);

    function handleText(next: string) {
      textRef.current = next;
      setText(next);
      setError(null);
      setCoordinates(parseCoordinates(next) ?? undefined);
    }

    function handlePick(next: Coordinates) {
      apply(formatCoordinates(next), next);
      setError(null);
    }

    function clear() {
      apply('', undefined);
      setError(null);
    }

    async function handleSearch() {
      const q = searchQuery.trim();
      if (q.length < 2) {
        setSearchError('Type at least 2 characters to search.');
        setSearchResults([]);
        setSearchSearched(false);
        return;
      }
      setSearching(true);
      setSearchError(null);
      setSearchSearched(false);
      try {
        const results = await searchPlaces(q, { city, limit: 5 });
        setSearchResults(results);
        setSearchSearched(true);
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : 'Unable to search places right now.');
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }

    function handleSelectResult(result: PlaceSearchResult) {
      apply(formatCoordinates(result.coordinates), result.coordinates);
      setError(null);
      setSearchResults([]);
      setSearchSearched(false);
      setSearchError(null);
      setSearchQuery(result.name);
      onSelectSearchResult?.(result);
    }

    const region = regionForPlace(city, coordinates);

    return (
      <View>
        <Text style={styles.label}>Location</Text>
        {apiEnabled ? (
          <View style={styles.searchWrap}>
            <View style={styles.searchRow}>
              <TextInput
                testID="place-search-input"
                accessibilityLabel="Search place"
                style={[styles.input, styles.searchInput]}
                placeholder={`Search a spot in ${city}…`}
                placeholderTextColor={Latte.overlay0}
                value={searchQuery}
                onChangeText={(next) => {
                  setSearchQuery(next);
                  setSearchError(null);
                }}
                returnKeyType="search"
                onSubmitEditing={() => {
                  void handleSearch();
                }}
              />
              <Pressable
                testID="place-search-button"
                accessibilityRole="button"
                accessibilityLabel="Search places"
                disabled={searching}
                style={({ pressed }) => [
                  styles.searchButton,
                  searching && styles.searchButtonDisabled,
                  pressed && !searching && styles.searchButtonPressed,
                ]}
                onPress={() => {
                  void handleSearch();
                }}
              >
                {searching ? (
                  <ActivityIndicator size="small" color={Latte.white} />
                ) : (
                  <MaterialIcons name="search" size={18} color={Latte.white} />
                )}
              </Pressable>
            </View>
            {searchError ? (
              <Text
                testID="place-search-error"
                accessibilityLiveRegion="polite"
                style={styles.error}
              >
                {searchError}
              </Text>
            ) : null}
            {searchSearched && searchResults.length === 0 && !searchError ? (
              <Text testID="place-search-empty" style={styles.searchHint}>
                No places found. Try a broader name or drop a pin below.
              </Text>
            ) : null}
            {searchResults.length > 0 ? (
              <View testID="place-search-results" style={styles.resultsList}>
                {searchResults.map((result) => (
                  <Pressable
                    key={result.id}
                    testID={`place-search-result-${result.id}`}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.resultRow, pressed && styles.resultRowPressed]}
                    onPress={() => handleSelectResult(result)}
                  >
                    <MaterialIcons name="place" size={16} color={Latte.mauve} />
                    <View style={styles.resultCopy}>
                      <Text style={styles.resultName} numberOfLines={1}>
                        {result.name}
                      </Text>
                      {result.subtitle ? (
                        <Text style={styles.resultSubtitle} numberOfLines={1}>
                          {result.subtitle}
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
        <TextInput
          testID="location-input"
          accessibilityLabel="Location"
          style={[styles.input, error ? styles.inputError : null]}
          placeholder="41.8902, 12.4922 or a Google Maps link"
          placeholderTextColor={Latte.overlay0}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          value={text}
          onChangeText={handleText}
          onBlur={() => {
            void commit();
          }}
        />
        {error ? (
          <Text testID="location-error" accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <View style={styles.mapFrame}>
          <PointMap
            testID="location-picker"
            coordinate={coordinates}
            region={region}
            interactive
            onPick={handlePick}
          />
        </View>
        <View style={styles.hintRow}>
          <Text style={styles.hint}>
            Optional. Tap the map, or paste coordinates or a Google Maps link.
          </Text>
          {text ? (
            <Pressable
              testID="clear-location"
              accessibilityRole="button"
              onPress={clear}
              hitSlop={8}
            >
              <Text style={styles.clear}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: Latte.subtext0,
    marginBottom: 6,
    marginTop: 16,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  input: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Latte.text,
    borderWidth: 1,
    borderColor: Latte.surface1,
  },
  inputError: {
    borderColor: Latte.red,
  },
  error: {
    marginTop: 6,
    fontSize: 13,
    color: Latte.red,
  },
  mapFrame: {
    height: 220,
    marginTop: 10,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Latte.surface1,
    backgroundColor: Latte.mantle,
  },
  hintRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  hint: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: Latte.overlay1,
  },
  clear: {
    fontSize: 13,
    fontWeight: '700',
    color: Latte.mauve,
  },
  searchWrap: {
    marginBottom: 10,
    gap: 6,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
  },
  searchButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: Latte.mauve,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchButtonDisabled: {
    opacity: 0.65,
  },
  searchButtonPressed: {
    opacity: 0.85,
  },
  searchHint: {
    fontSize: 12,
    color: Latte.overlay1,
  },
  resultsList: {
    borderRadius: 12,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: Latte.surface1,
    overflow: 'hidden',
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Latte.surface0,
  },
  resultRowPressed: {
    backgroundColor: Latte.mantle,
  },
  resultCopy: {
    flex: 1,
    minWidth: 0,
  },
  resultName: {
    fontSize: 14,
    fontWeight: '600',
    color: Latte.text,
  },
  resultSubtitle: {
    fontSize: 12,
    color: Latte.overlay1,
  },
});
