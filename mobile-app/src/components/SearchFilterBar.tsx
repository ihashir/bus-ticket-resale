import React, { useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS } from '../theme/colors';

export interface CityOption {
  code: string;
  name: string;
}

export const CITY_OPTIONS: CityOption[] = [
  { code: 'ISB', name: 'Islamabad' },
  { code: 'RWP', name: 'Rawalpindi' },
  { code: 'LHR', name: 'Lahore' },
  { code: 'MUX', name: 'Multan' },
  { code: 'PEW', name: 'Peshawar' },
  { code: 'FSD', name: 'Faisalabad' },
  { code: 'KHI', name: 'Karachi' },
];

interface DateOption {
  isoDate: string;
  label: string;
}

interface SearchFilterBarProps {
  origin: string;
  destination: string;
  date: string;
  onChangeOrigin: (code: string) => void;
  onChangeDestination: (code: string) => void;
  onSwapCities: () => void;
  onChangeDate: (isoDate: string) => void;
  onSearchPress: () => void;
  onClearAll: () => void;
}

function toIsoDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatReadableDate(date: Date): string {
  return date.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function buildNextSevenDays(): DateOption[] {
  const options: DateOption[] = [];
  const base = new Date();
  for (let offset = 0; offset < 7; offset += 1) {
    const target = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
    options.push({
      isoDate: toIsoDateString(target),
      label: formatReadableDate(target),
    });
  }
  return options;
}

function getCityDisplay(code: string, placeholder: string): string {
  if (!code) {
    return placeholder;
  }
  const match = CITY_OPTIONS.find((c) => c.code === code);
  return match ? `${match.name} (${match.code})` : code;
}

function getDateBarMeta(date: string, upcomingDays: DateOption[]) {
  const todayIso = upcomingDays[0]?.isoDate ?? '';
  const tomorrowIso = upcomingDays[1]?.isoDate ?? '';
  const isCustomPickedDate = Boolean(date) && date !== todayIso && date !== tomorrowIso;
  const matched = upcomingDays.find((d) => d.isoDate === date);
  const pickDateLabel = isCustomPickedDate ? matched?.label ?? date : 'Pick Date';
  return { todayIso, tomorrowIso, isCustomPickedDate, pickDateLabel };
}

function DateChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={[styles.chip, active && styles.chipActive]} onPress={onPress}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

interface SelectionModalProps {
  visible: boolean;
  title: string;
  selectedValue: string;
  clearLabel: string;
  options: Array<{ value: string; label: string }>;
  onSelect: (value: string) => void;
  onClose: () => void;
}

function SelectionModal({
  visible,
  title,
  selectedValue,
  clearLabel,
  options,
  onSelect,
  onClose,
}: SelectionModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.modalClose}>Close</Text>
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.modalList}>
            <TouchableOpacity
              style={[styles.optionRow, !selectedValue && styles.optionRowSelected]}
              onPress={() => onSelect('')}
            >
              <Text style={[styles.optionText, !selectedValue && styles.optionTextSelected]}>
                {clearLabel}
              </Text>
              {!selectedValue && <Text style={styles.checkmark}>✓</Text>}
            </TouchableOpacity>

            {options.map((option) => {
              const selected = selectedValue === option.value;
              return (
                <TouchableOpacity
                  key={option.value}
                  style={[styles.optionRow, selected && styles.optionRowSelected]}
                  onPress={() => onSelect(option.value)}
                >
                  <Text style={[styles.optionText, selected && styles.optionTextSelected]}>
                    {option.label}
                  </Text>
                  {selected && <Text style={styles.checkmark}>✓</Text>}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function SearchFilterBar({
  origin,
  destination,
  date,
  onChangeOrigin,
  onChangeDestination,
  onSwapCities,
  onChangeDate,
  onSearchPress,
  onClearAll,
}: SearchFilterBarProps) {
  const [cityPickerField, setCityPickerField] = useState<'origin' | 'destination' | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);

  const upcomingDays = useMemo(() => buildNextSevenDays(), []);
  const { todayIso, tomorrowIso, isCustomPickedDate, pickDateLabel } = getDateBarMeta(
    date,
    upcomingDays
  );

  const hasActiveFilters = Boolean(origin || destination || date);
  const activeCityCode = cityPickerField === 'origin' ? origin : destination;

  const handleSelectCity = (code: string) => {
    if (cityPickerField === 'origin') {
      onChangeOrigin(code);
    } else if (cityPickerField === 'destination') {
      onChangeDestination(code);
    }
    setCityPickerField(null);
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.cardTitle}>Search Routes</Text>
        {hasActiveFilters && (
          <TouchableOpacity style={styles.resetPill} onPress={onClearAll}>
            <Text style={styles.resetPillText}>Reset Filters</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Origin / Swap / Destination Row */}
      <View style={styles.routeRow}>
        <TouchableOpacity
          style={[styles.dropdownBtn, Boolean(origin) && styles.dropdownBtnActive]}
          onPress={() => setCityPickerField('origin')}
        >
          <Text style={styles.dropdownLabel}>FROM</Text>
          <Text
            style={[styles.dropdownValue, !origin && styles.dropdownPlaceholder]}
            numberOfLines={1}
          >
            {getCityDisplay(origin, 'All Cities')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.swapBtn}
          onPress={onSwapCities}
          accessibilityLabel="Swap origin and destination cities"
        >
          <Text style={styles.swapText}>⇄</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.dropdownBtn, Boolean(destination) && styles.dropdownBtnActive]}
          onPress={() => setCityPickerField('destination')}
        >
          <Text style={styles.dropdownLabel}>TO</Text>
          <Text
            style={[styles.dropdownValue, !destination && styles.dropdownPlaceholder]}
            numberOfLines={1}
          >
            {getCityDisplay(destination, 'All Cities')}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Optional Date Selector Chips */}
      <Text style={styles.subLabel}>Departure Date (Optional)</Text>
      <View style={styles.chipRow}>
        <DateChip label="Any Date" active={!date} onPress={() => onChangeDate('')} />
        <DateChip
          label="Today"
          active={date === todayIso}
          onPress={() => onChangeDate(todayIso)}
        />
        <DateChip
          label="Tomorrow"
          active={date === tomorrowIso}
          onPress={() => onChangeDate(tomorrowIso)}
        />
        <DateChip
          label={pickDateLabel}
          active={isCustomPickedDate}
          onPress={() => setShowDatePicker(true)}
        />
      </View>

      <View style={styles.actionRow}>
        <TouchableOpacity style={styles.searchBtn} onPress={onSearchPress}>
          <Text style={styles.searchBtnText}>Search Listings</Text>
        </TouchableOpacity>
        {hasActiveFilters && (
          <TouchableOpacity style={styles.clearBtn} onPress={onClearAll}>
            <Text style={styles.clearBtnText}>Clear</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* City Picker Modal */}
      <SelectionModal
        visible={cityPickerField !== null}
        title={cityPickerField === 'origin' ? 'Select Origin City' : 'Select Destination City'}
        selectedValue={activeCityCode}
        clearLabel="All Cities"
        options={CITY_OPTIONS.map((city) => ({
          value: city.code,
          label: `${city.name} (${city.code})`,
        }))}
        onSelect={handleSelectCity}
        onClose={() => setCityPickerField(null)}
      />

      {/* 7-Day Date Picker Modal */}
      <SelectionModal
        visible={showDatePicker}
        title="Pick Departure Date"
        selectedValue={date}
        clearLabel="Any Date"
        options={upcomingDays.map((day) => ({
          value: day.isoDate,
          label: `${day.label} (${day.isoDate})`,
        }))}
        onSelect={(isoDate) => {
          onChangeDate(isoDate);
          setShowDatePicker(false);
        }}
        onClose={() => setShowDatePicker(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.navy,
  },
  resetPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  resetPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.slateText,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dropdownBtn: {
    flex: 1,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dropdownBtnActive: {
    borderColor: COLORS.navy,
    backgroundColor: '#EFF6FF',
  },
  dropdownLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.mutedText,
    letterSpacing: 0.5,
  },
  dropdownValue: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.navy,
    marginTop: 2,
  },
  dropdownPlaceholder: {
    color: COLORS.mutedText,
    fontWeight: '600',
  },
  swapBtn: {
    backgroundColor: COLORS.navySoft,
    width: 36,
    height: 36,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapText: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '800',
  },
  subLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.mutedText,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipActive: {
    backgroundColor: COLORS.navy,
    borderColor: COLORS.navy,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.slateText,
  },
  chipTextActive: {
    color: COLORS.white,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  searchBtn: {
    flex: 1,
    backgroundColor: COLORS.navy,
    paddingVertical: 11,
    borderRadius: 9,
    alignItems: 'center',
  },
  searchBtnText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '700',
  },
  clearBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 9,
    alignItems: 'center',
  },
  clearBtnText: {
    color: COLORS.slateText,
    fontSize: 13,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 16,
    maxHeight: '75%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.navy,
  },
  modalClose: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.red,
  },
  modalList: {
    maxHeight: 360,
  },
  optionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 8,
    marginBottom: 4,
  },
  optionRowSelected: {
    backgroundColor: COLORS.emeraldSoft,
  },
  optionText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.navy,
  },
  optionTextSelected: {
    color: COLORS.emerald,
    fontWeight: '800',
  },
  checkmark: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.emerald,
  },
});
