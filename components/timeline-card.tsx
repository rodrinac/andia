import { CategoryBadge } from '@/components/category-badge';
import { Colors, Latte, Mocha } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { CATEGORY_CONFIG, type PlacePin } from '@/types/trip';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

interface TimelineCardProps {
    place: PlacePin;
    isFirst: boolean;
    isLast: boolean;
    onPress: () => void;
}

const DEFAULT_CATEGORY_COLOR = Latte.overlay1;

export function TimelineCard({ place, isFirst, isLast, onPress }: TimelineCardProps) {
    const colorScheme = useColorScheme() ?? 'light';
    const themeColors = Colors[colorScheme];
    const categoryColor = CATEGORY_CONFIG[place.category]?.color ?? DEFAULT_CATEGORY_COLOR;
    const cardBackgroundColor = themeColors.card;
    const cardShadowColor = colorScheme === 'dark' ? Mocha.crust : Latte.overlay2;

    return (
        <View style={styles.row}>
            {/* Timeline rail */}
            <View style={styles.rail}>
                {!isFirst && <View style={styles.lineTop} />}
                <View style={[styles.dot, { backgroundColor: categoryColor, borderColor: cardBackgroundColor }]} />
                {!isLast && <View style={styles.lineBottom} />}
            </View>

            {/* Card */}
            <Pressable
                style={({ pressed }) => [
                    styles.card,
                    { backgroundColor: cardBackgroundColor, shadowColor: cardShadowColor },
                    pressed && styles.cardPressed,
                ]}
                onPress={onPress}
            >
                <View style={[styles.categoryBar, { backgroundColor: categoryColor }]} />

                <View style={styles.cardBody}>
                    <View style={styles.cardHeader}>
                        {place.startTime ? (
                            <Text style={styles.time}>{place.startTime}</Text>
                        ) : null}
                        <CategoryBadge category={place.category} />
                    </View>

                    <Text style={styles.title} numberOfLines={1}>
                        {place.title}
                    </Text>

                    {place.notes ? (
                        <Text style={styles.notes} numberOfLines={2}>
                            {place.notes}
                        </Text>
                    ) : null}

                    {place.reservationInfo || place.city ? (
                        <View style={styles.meta}>
                            {place.reservationInfo ? (
                                <View style={styles.metaItem}>
                                    <MaterialIcons name="confirmation-number" size={12} color={Latte.teal} />
                                    <Text style={styles.metaText}>Ticket / Reservation</Text>
                                </View>
                            ) : null}
                            {place.city ? (
                                <View style={styles.metaItem}>
                                    <MaterialIcons name="place" size={12} color={Latte.overlay1} />
                                    <Text style={styles.metaText}>{place.city}</Text>
                                </View>
                            ) : null}
                        </View>
                    ) : null}
                </View>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        paddingRight: 20,
        paddingLeft: 20,
    },
    rail: {
        width: 28,
        alignItems: 'center',
        marginRight: 12,
    },
    lineTop: {
        width: 2,
        flex: 1,
        backgroundColor: Latte.surface1,
    },
    lineBottom: {
        width: 2,
        flex: 1,
        backgroundColor: Latte.surface1,
    },
    dot: {
        width: 12,
        height: 12,
        borderRadius: 6,
        borderWidth: 2,
    },
    card: {
        flex: 1,
        flexDirection: 'row',
        borderRadius: 14,
        marginBottom: 10,
        overflow: 'hidden',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.06,
        shadowRadius: 4,
        elevation: 2,
    },
    cardPressed: {
        opacity: 0.92,
        transform: [{ scale: 0.98 }],
    },
    categoryBar: {
        width: 4,
    },
    cardBody: {
        flex: 1,
        padding: 12,
        gap: 6,
    },
    cardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    time: {
        fontSize: 13,
        fontWeight: '600',
        color: Latte.subtext0,
        fontVariant: ['tabular-nums'],
    },
    title: {
        fontSize: 16,
        fontWeight: '600',
        color: Latte.text,
    },
    notes: {
        fontSize: 13,
        color: Latte.subtext0,
        lineHeight: 18,
    },
    meta: {
        flexDirection: 'row',
        gap: 12,
        marginTop: 2,
    },
    metaItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
    },
    metaText: {
        fontSize: 11,
        color: Latte.overlay1,
        fontWeight: '500',
    },
});
