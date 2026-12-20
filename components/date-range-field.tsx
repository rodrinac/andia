import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts, Latte } from '@/constants/theme';
import { addDays, countTripDays, formatTripRange, MAX_TRIP_DAYS } from '@/utils/trip-dates';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = [
  { id: 'mon', label: 'M' },
  { id: 'tue', label: 'T' },
  { id: 'wed', label: 'W' },
  { id: 'thu', label: 'T' },
  { id: 'fri', label: 'F' },
  { id: 'sat', label: 'S' },
  { id: 'sun', label: 'S' },
];

interface VisibleMonth {
  year: number;
  month: number; // 0-11
}

function monthOf(iso: string): VisibleMonth {
  return { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) - 1 };
}

function shiftMonth({ year, month }: VisibleMonth, delta: number): VisibleMonth {
  const total = year * 12 + month + delta;
  return { year: Math.floor(total / 12), month: total % 12 };
}

interface CalendarCell {
  key: string;
  day: string | null;
}

/** Monday-first grid of ISO dates for a month, padded with nulls. */
function buildMonthGrid({ year, month }: VisibleMonth): CalendarCell[] {
  const firstWeekday = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: CalendarCell[] = Array.from({ length: firstWeekday }, (_, i) => ({
    key: `${year}-${month}-lead-${i}`,
    day: null,
  }));
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    cells.push({ key: iso, day: iso });
  }
  let trail = 0;
  while (cells.length % 7 !== 0) {
    cells.push({ key: `${year}-${month}-trail-${trail++}`, day: null });
  }
  return cells;
}

function daysLabel(count: number) {
  return `${count} ${count === 1 ? 'day' : 'days'}`;
}

export interface DateRangeFieldProps {
  startDate: string;
  endDate: string;
  onChange: (startDate: string, endDate: string) => void;
  maxDays?: number;
  testID?: string;
}

export function DateRangeField({
  startDate,
  endDate,
  onChange,
  maxDays = MAX_TRIP_DAYS,
  testID = 'date-range-field',
}: DateRangeFieldProps) {
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(startDate);
  const [draftEnd, setDraftEnd] = useState(endDate);
  const [pickingEnd, setPickingEnd] = useState(false);
  const [hasPicked, setHasPicked] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => monthOf(startDate));

  const latestEnd = pickingEnd ? addDays(draftStart, maxDays - 1) : null;
  const cells = buildMonthGrid(visibleMonth);

  function openPicker() {
    setDraftStart(startDate);
    setDraftEnd(endDate);
    setPickingEnd(false);
    setHasPicked(false);
    setVisibleMonth(monthOf(startDate));
    setOpen(true);
  }

  function handleDayPress(day: string) {
    setHasPicked(true);
    if (!pickingEnd || day < draftStart) {
      setDraftStart(day);
      setDraftEnd(day);
      setPickingEnd(true);
      return;
    }
    setDraftEnd(day);
    setPickingEnd(false);
  }

  function handleDone() {
    // Only a finished range can be confirmed; mid-selection the end day hasn't been chosen yet.
    if (pickingEnd) return;
    onChange(draftStart, draftEnd);
    setOpen(false);
  }

  return (
    <>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`Trip dates: ${formatTripRange(startDate, endDate)}`}
        style={({ pressed }) => [styles.field, pressed && styles.pressed]}
        onPress={openPicker}
      >
        <MaterialIcons name="date-range" size={18} color={Latte.mauve} />
        <Text style={styles.fieldText} numberOfLines={1}>
          {formatTripRange(startDate, endDate)}
        </Text>
        <Text style={styles.fieldDays}>{daysLabel(countTripDays(startDate, endDate))}</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityLabel="Close date picker"
            onPress={() => setOpen(false)}
          />
          <View style={styles.sheet} testID="date-range-picker">
            <Text style={styles.prompt}>
              {pickingEnd
                ? 'Now pick the last day'
                : hasPicked
                  ? 'Your trip dates'
                  : 'Pick the first day'}
            </Text>
            <Text testID="date-range-summary" style={styles.summary}>
              {formatTripRange(draftStart, draftEnd)} ·{' '}
              {daysLabel(countTripDays(draftStart, draftEnd))}
            </Text>
            {pickingEnd ? (
              <Text testID="date-range-hint" style={styles.hint}>
                Tap the same day again for a one-day trip.
              </Text>
            ) : null}

            <View style={styles.monthRow}>
              <Pressable
                testID="calendar-prev-month"
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                hitSlop={8}
                style={styles.monthButton}
                onPress={() => setVisibleMonth((current) => shiftMonth(current, -1))}
              >
                <MaterialIcons name="chevron-left" size={22} color={Latte.text} />
              </Pressable>
              <Text testID="calendar-month-label" style={styles.monthLabel}>
                {MONTH_NAMES[visibleMonth.month]} {visibleMonth.year}
              </Text>
              <Pressable
                testID="calendar-next-month"
                accessibilityRole="button"
                accessibilityLabel="Next month"
                hitSlop={8}
                style={styles.monthButton}
                onPress={() => setVisibleMonth((current) => shiftMonth(current, 1))}
              >
                <MaterialIcons name="chevron-right" size={22} color={Latte.text} />
              </Pressable>
            </View>

            <View style={styles.grid}>
              {WEEKDAYS.map((weekday) => (
                <View key={weekday.id} style={styles.cell}>
                  <Text style={styles.weekday}>{weekday.label}</Text>
                </View>
              ))}
              {cells.map((cell) => {
                if (!cell.day) return <View key={cell.key} style={styles.cell} />;
                const day = cell.day;
                const isEdge = day === draftStart || day === draftEnd;
                const inRange = day > draftStart && day < draftEnd;
                const disabled = latestEnd !== null && day > latestEnd;
                return (
                  <View key={cell.key} style={styles.cell}>
                    {inRange || (isEdge && draftStart !== draftEnd) ? (
                      <View
                        style={[
                          styles.rangeBand,
                          day === draftStart && styles.rangeBandStart,
                          day === draftEnd && styles.rangeBandEnd,
                        ]}
                      />
                    ) : null}
                    <Pressable
                      testID={`calendar-day-${day}`}
                      accessibilityRole="button"
                      accessibilityLabel={day}
                      accessibilityState={{ selected: isEdge || inRange, disabled }}
                      disabled={disabled}
                      style={[styles.day, isEdge && styles.dayEdge]}
                      onPress={() => handleDayPress(day)}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          inRange && styles.dayTextInRange,
                          isEdge && styles.dayTextEdge,
                          disabled && styles.dayTextDisabled,
                        ]}
                      >
                        {Number(day.slice(8))}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>

            <View style={styles.actions}>
              <Pressable hitSlop={8} onPress={() => setOpen(false)} accessibilityRole="button">
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="calendar-done"
                accessibilityRole="button"
                accessibilityState={{ disabled: pickingEnd }}
                disabled={pickingEnd}
                style={({ pressed }) => [
                  styles.doneButton,
                  pickingEnd && styles.doneButtonDisabled,
                  pressed && styles.pressed,
                ]}
                onPress={handleDone}
              >
                <Text style={styles.doneText}>Done</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const CELL = `${100 / 7}%` as const;

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 46,
    backgroundColor: Latte.white,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: Latte.surface1,
  },
  fieldText: {
    flex: 1,
    fontSize: 15,
    color: Latte.text,
    fontFamily: Fonts.sans,
  },
  fieldDays: {
    fontSize: 12,
    fontWeight: '700',
    color: Latte.mauve,
    fontFamily: Fonts.sans,
  },
  pressed: {
    opacity: 0.85,
  },
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(76, 79, 105, 0.35)',
  },
  sheet: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: Latte.base,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Latte.surface0,
    padding: 18,
  },
  prompt: {
    fontSize: 18,
    fontWeight: '700',
    color: Latte.text,
    fontFamily: Fonts.serif,
  },
  summary: {
    marginTop: 4,
    fontSize: 13,
    color: Latte.subtext0,
    fontFamily: Fonts.sans,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    marginBottom: 6,
  },
  monthButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.mantle,
  },
  monthLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: Latte.text,
    fontFamily: Fonts.sans,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    width: CELL,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekday: {
    fontSize: 12,
    fontWeight: '700',
    color: Latte.overlay1,
    fontFamily: Fonts.sans,
  },
  rangeBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 4,
    bottom: 4,
    backgroundColor: Latte.mauve + '1f',
  },
  rangeBandStart: {
    left: '50%',
  },
  rangeBandEnd: {
    right: '50%',
  },
  day: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayEdge: {
    backgroundColor: Latte.mauve,
  },
  dayText: {
    fontSize: 14,
    color: Latte.text,
    fontFamily: Fonts.sans,
  },
  dayTextInRange: {
    color: Latte.mauve,
    fontWeight: '600',
  },
  dayTextEdge: {
    color: Latte.white,
    fontWeight: '700',
  },
  dayTextDisabled: {
    color: Latte.surface2,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 18,
    marginTop: 14,
  },
  cancelText: {
    fontSize: 15,
    color: Latte.overlay1,
  },
  doneButton: {
    backgroundColor: Latte.mauve,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  doneButtonDisabled: {
    backgroundColor: Latte.surface2,
  },
  hint: {
    marginTop: 4,
    fontSize: 12,
    color: Latte.overlay1,
    fontFamily: Fonts.sans,
  },
  doneText: {
    color: Latte.white,
    fontSize: 15,
    fontWeight: '700',
  },
});
