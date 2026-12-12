import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS } from '../theme/colors';
import { OtpChallengeResponse } from '../types/marketplace';

interface SimulatedSmsBannerProps {
  challenge: OtpChallengeResponse;
  onFillCode: (code: string) => void;
  onDismiss: () => void;
}

export function SimulatedSmsBanner({
  challenge,
  onFillCode,
  onDismiss,
}: SimulatedSmsBannerProps) {
  return (
    <View style={styles.banner}>
      <View style={styles.headerRow}>
        <Text style={styles.sender}>SIMULATED SMS • {challenge.maskedMobile}</Text>
        <TouchableOpacity onPress={onDismiss}>
          <Text style={styles.dismiss}>Dismiss</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.body}>
        Your OTP for booking <Text style={styles.bold}>{challenge.bookingRef}</Text> is{' '}
        <Text style={styles.otp}>{challenge.simulatedSmsOtp}</Text>
      </Text>
      <TouchableOpacity
        style={styles.fillBtn}
        onPress={() => onFillCode(challenge.simulatedSmsOtp)}
      >
        <Text style={styles.fillBtnText}>Tap to Autofill {challenge.simulatedSmsOtp}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: COLORS.navy,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.emerald,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  sender: {
    color: '#34D399',
    fontSize: 11,
    fontWeight: '700',
  },
  dismiss: {
    color: '#CBD5E1',
    fontSize: 12,
  },
  body: {
    color: COLORS.white,
    fontSize: 13,
    marginBottom: 8,
  },
  bold: {
    fontWeight: '700',
  },
  otp: {
    fontWeight: '800',
    fontSize: 15,
    color: '#FDE68A',
  },
  fillBtn: {
    backgroundColor: COLORS.emerald,
    borderRadius: 8,
    paddingVertical: 7,
    alignItems: 'center',
  },
  fillBtnText: {
    color: COLORS.white,
    fontWeight: '700',
    fontSize: 12,
  },
});
