import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { COLORS } from '../theme/colors';

const STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  ACTIVE: { bg: COLORS.emeraldSoft, text: COLORS.emerald },
  CONFIRMED: { bg: COLORS.emeraldSoft, text: COLORS.emerald },
  PAID: { bg: COLORS.emeraldSoft, text: COLORS.emerald },
  SOLD: { bg: '#E0F2FE', text: '#0369A1' },
  HELD: { bg: COLORS.amberSoft, text: COLORS.amber },
  PENDING: { bg: COLORS.amberSoft, text: COLORS.amber },
  TRANSFER_PENDING: { bg: COLORS.amberSoft, text: COLORS.amber },
  FAILED: { bg: COLORS.redSoft, text: COLORS.red },
  EXPIRED: { bg: COLORS.redSoft, text: COLORS.red },
  REVERSED: { bg: COLORS.redSoft, text: COLORS.red },
  WITHDRAWN: { bg: '#F1F5F9', text: COLORS.mutedText },
};

export function StatusBadge({ status }: { status: string }) {
  const palette = STATUS_COLORS[status] ?? { bg: '#F1F5F9', text: COLORS.slateText };
  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]}>
      <Text style={[styles.text, { color: palette.text }]}>{status}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
  },
});
