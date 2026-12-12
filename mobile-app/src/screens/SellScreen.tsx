import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ApiClientError } from '../api/MarketplaceApiClient';
import { SimulatedSmsBanner } from '../components/SimulatedSmsBanner';
import { StatusBadge } from '../components/StatusBadge';
import { useSession } from '../context/SessionContext';
import { COLORS, formatCountdown, formatDepartureTime, operatorDisplayName } from '../theme/colors';
import {
  ListingView,
  OtpChallengeResponse,
  VerifyOwnerResponse,
} from '../types/marketplace';

interface SampleBookingOption {
  ref: string;
  operatorId: string;
  label: string;
  tag: string;
}

const SAMPLE_BOOKINGS: SampleBookingOption[] = [
  { ref: 'DW-1001', operatorId: 'OP-DW', label: 'DW-1001 • ISB -> LHR (Rs 2,000)', tag: 'Happy Path' },
  { ref: 'FM-2002', operatorId: 'OP-FM', label: 'FM-2002 • RWP -> MUX (Rs 2,500)', tag: 'Withdraw / Decline' },
  { ref: 'DW-6006', operatorId: 'OP-DW', label: 'DW-6006 • ISB -> FSD (Rs 1,800)', tag: '504 Recovery' },
  { ref: 'FM-5005', operatorId: 'OP-FM', label: 'FM-5005 • ISB -> KHI (Rs 6,000)', tag: 'Reject Transfer' },
  { ref: 'SW-3003', operatorId: 'OP-SW', label: 'SW-3003 • ISB -> PEW (Rs 1,200)', tag: '10m Cutoff Fail' },
  { ref: 'DW-4004', operatorId: 'OP-DW', label: 'DW-4004 • LHR -> ISB (Rs 2,000)', tag: 'Non-Resellable' },
];

function formatListingMetaLabel(item: ListingView): string {
  if (item.status === 'ACTIVE' || item.status === 'HELD') {
    return `Cutoff: ${formatCountdown(item.remainingSeconds)}`;
  }
  return item.payoutCredited ? 'Payout Credited' : item.listingId;
}

export function SellScreen() {
  const { api, activeUser, refreshUnreadCount } = useSession();

  const [referenceInput, setReferenceInput] = useState('DW-1001');
  const [selectedOperatorId, setSelectedOperatorId] = useState('OP-DW');
  const [showSamplePicker, setShowSamplePicker] = useState(false);

  const [challenge, setChallenge] = useState<OtpChallengeResponse | null>(null);
  const [showSmsBanner, setShowSmsBanner] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [verifiedData, setVerifiedData] = useState<VerifyOwnerResponse | null>(null);
  const [resalePrice, setResalePrice] = useState<number>(0);

  const [myListings, setMyListings] = useState<ListingView[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadMyListings = useCallback(async () => {
    try {
      const items = await api.getMyListings();
      setMyListings(items);
    } catch {
      // Surface errors on explicit actions
    }
  }, [api]);

  useEffect(() => {
    void loadMyListings();
  }, [loadMyListings]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadMyListings();
    await refreshUnreadCount();
    setRefreshing(false);
  };

  const resetWizard = () => {
    setChallenge(null);
    setShowSmsBanner(false);
    setOtpInput('');
    setVerifiedData(null);
    setResalePrice(0);
  };

  const handleStartListing = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setVerifiedData(null);
    setLoading(true);
    try {
      const res = await api.startListing(referenceInput, selectedOperatorId);
      setChallenge(res);
      setShowSmsBanner(true);
      setOtpInput('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to request OTP');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOwner = async () => {
    if (!challenge) {
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await api.verifyOwner(challenge.challengeId, otpInput, selectedOperatorId);
      setVerifiedData(res);
      setResalePrice(res.quote.defaultResalePrice);
      setShowSmsBanner(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'OTP verification failed');
    } finally {
      setLoading(false);
    }
  };

  const handleStepPrice = (delta: number) => {
    if (!verifiedData) {
      return;
    }
    const { minResalePrice, defaultResalePrice } = verifiedData.quote;
    const next = resalePrice + delta;
    if (next >= minResalePrice && next <= defaultResalePrice) {
      setResalePrice(next);
    }
  };

  const handlePublish = async () => {
    if (!verifiedData) {
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const created = await api.publishListing(
        verifiedData.ticket.ticketId,
        resalePrice,
        verifiedData.ticket.operatorId
      );
      setSuccessMsg(
        `Listing ${created.listingId} published (${created.origin} -> ${created.destination}) at Rs ${created.resalePrice}.`
      );
      resetWizard();
      await loadMyListings();
    } catch (err: unknown) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to publish listing');
    } finally {
      setLoading(false);
    }
  };

  const handleWithdraw = async (listingId: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const updated = await api.withdrawListing(listingId);
      setSuccessMsg(`Listing ${updated.listingId} withdrawn and operator lock released.`);
      await loadMyListings();
      await refreshUnreadCount();
    } catch (err: unknown) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Withdrawal failed');
    } finally {
      setLoading(false);
    }
  };

  const sellerPayout = verifiedData ? resalePrice - verifiedData.quote.platformFee : 0;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      <Text style={styles.sectionTitle}>Sell Ticket (UC1) — {activeUser.name}</Text>

      {challenge && showSmsBanner && (
        <SimulatedSmsBanner
          challenge={challenge}
          onFillCode={(code) => setOtpInput(code)}
          onDismiss={() => setShowSmsBanner(false)}
        />
      )}

      {errorMsg && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      )}

      {successMsg && (
        <View style={styles.successBox}>
          <Text style={styles.successText}>{successMsg}</Text>
        </View>
      )}

      {/* Step 1: Reference / QR + Sample Picker */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>1. Booking Reference or QR</Text>
          <TouchableOpacity onPress={() => setShowSamplePicker((prev) => !prev)}>
            <Text style={styles.linkText}>
              {showSamplePicker ? 'Hide Samples' : 'Pick Sample Booking'}
            </Text>
          </TouchableOpacity>
        </View>

        {showSamplePicker && (
          <View style={styles.sampleList}>
            {SAMPLE_BOOKINGS.map((sample) => (
              <TouchableOpacity
                key={sample.ref}
                style={styles.sampleItem}
                onPress={() => {
                  setReferenceInput(sample.ref);
                  setSelectedOperatorId(sample.operatorId);
                  setShowSamplePicker(false);
                  resetWizard();
                }}
              >
                <Text style={styles.sampleLabel}>{sample.label}</Text>
                <Text style={styles.sampleTag}>{sample.tag}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        <TextInput
          style={styles.input}
          value={referenceInput}
          onChangeText={setReferenceInput}
          placeholder='Booking ref (e.g. DW-1001) or {"bookingRef":"DW-1001"}'
          autoCapitalize="characters"
        />

        <View style={styles.opRow}>
          {(['OP-DW', 'OP-FM', 'OP-SW'] as const).map((op) => {
            const active = selectedOperatorId === op;
            return (
              <TouchableOpacity
                key={op}
                style={[styles.opChip, active && styles.opChipActive]}
                onPress={() => setSelectedOperatorId(op)}
              >
                <Text style={[styles.opChipText, active && styles.opChipTextActive]}>
                  {operatorDisplayName(op)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity
          style={[styles.primaryBtn, loading && styles.disabledBtn]}
          onPress={handleStartListing}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color={COLORS.white} />
          ) : (
            <Text style={styles.primaryBtnText}>Request Operator OTP</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Step 2: Verify OTP */}
      {challenge && !verifiedData && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>2. Verify Ownership (OTP)</Text>
          <Text style={styles.helper}>
            Enter the 6-digit OTP sent to {challenge.maskedMobile} for {challenge.bookingRef}.
          </Text>
          <TextInput
            style={styles.input}
            value={otpInput}
            onChangeText={setOtpInput}
            placeholder="6-digit OTP"
            keyboardType="number-pad"
            maxLength={6}
          />
          <TouchableOpacity
            style={[styles.primaryBtn, loading && styles.disabledBtn]}
            onPress={handleVerifyOwner}
            disabled={loading}
          >
            <Text style={styles.primaryBtnText}>Verify OTP & Check Eligibility</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Step 3: Pricing Quote + Rs 50 Downward Stepper + Publish */}
      {verifiedData && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>3. Price Quote & Publish</Text>
          <Text style={styles.routeBig}>
            {verifiedData.ticket.origin} -&gt; {verifiedData.ticket.destination}
          </Text>
          <Text style={styles.helper}>
            {verifiedData.ticket.operatorName} • Seat {verifiedData.ticket.seatNo} •{' '}
            {formatDepartureTime(verifiedData.ticket.departureAt)}
          </Text>

          <View style={styles.priceRow}>
            <Text style={styles.priceLabel}>Original Face Value</Text>
            <Text style={styles.priceValue}>Rs {verifiedData.quote.originalPrice}</Text>
          </View>
          <View style={styles.priceRow}>
            <Text style={styles.priceLabel}>Resale Price (50%–90%)</Text>
            <Text style={styles.priceValueStrong}>Rs {resalePrice}</Text>
          </View>
          <View style={styles.priceRow}>
            <Text style={styles.priceLabel}>Platform Fee (10%)</Text>
            <Text style={styles.priceValue}>- Rs {verifiedData.quote.platformFee}</Text>
          </View>
          <View style={[styles.priceRow, styles.payoutHighlight]}>
            <Text style={styles.payoutLabel}>Your Payout (Credited on Transfer)</Text>
            <Text style={styles.payoutValue}>Rs {sellerPayout}</Text>
          </View>

          <View style={styles.stepperRow}>
            <TouchableOpacity
              style={[
                styles.stepBtn,
                resalePrice <= verifiedData.quote.minResalePrice && styles.stepBtnDisabled,
              ]}
              disabled={resalePrice <= verifiedData.quote.minResalePrice}
              onPress={() => handleStepPrice(-verifiedData.quote.stepSize)}
            >
              <Text style={styles.stepBtnText}>- Rs 50</Text>
            </TouchableOpacity>

            <Text style={styles.floorInfo}>
              Floor: Rs {verifiedData.quote.minResalePrice} | Cap: Rs{' '}
              {verifiedData.quote.defaultResalePrice}
            </Text>

            <TouchableOpacity
              style={[
                styles.stepBtn,
                resalePrice >= verifiedData.quote.defaultResalePrice && styles.stepBtnDisabled,
              ]}
              disabled={resalePrice >= verifiedData.quote.defaultResalePrice}
              onPress={() => handleStepPrice(verifiedData.quote.stepSize)}
            >
              <Text style={styles.stepBtnText}>+ Rs 50</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[styles.primaryBtn, loading && styles.disabledBtn]}
            onPress={handlePublish}
            disabled={loading}
          >
            <Text style={styles.primaryBtnText}>Lock Ticket & Publish Listing</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* My Listings */}
      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>My Listings ({myListings.length})</Text>
        <TouchableOpacity onPress={handleRefresh}>
          <Text style={styles.linkText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {myListings.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.helper}>No listings created by {activeUser.name} yet.</Text>
        </View>
      ) : (
        myListings.map((item) => (
          <View key={item.listingId} style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.routeMedium}>
                {item.origin} -&gt; {item.destination} • Seat {item.seatNo}
              </Text>
              <StatusBadge status={item.status} />
            </View>
            <Text style={styles.helper}>
              {operatorDisplayName(item.operatorId)} • {formatDepartureTime(item.departureAt)}
            </Text>
            <View style={styles.rowBetween}>
              <Text style={styles.priceValueStrong}>
                Resale: Rs {item.resalePrice} (Payout Rs {item.sellerAmount})
              </Text>
              <Text style={styles.cutoffText}>
                {formatListingMetaLabel(item)}
              </Text>
            </View>

            {item.status === 'ACTIVE' && (
              <TouchableOpacity
                style={styles.withdrawBtn}
                onPress={() => handleWithdraw(item.listingId)}
                disabled={loading}
              >
                <Text style={styles.withdrawBtnText}>Withdraw Listing</Text>
              </TouchableOpacity>
            )}
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.canvas },
  content: { padding: 16, paddingBottom: 32 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: COLORS.navy, marginBottom: 10 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  cardTitle: { fontSize: 14, fontWeight: '700', color: COLORS.navy, marginBottom: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  linkText: { color: COLORS.emerald, fontWeight: '700', fontSize: 13 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: COLORS.navy,
    backgroundColor: COLORS.canvas,
    marginBottom: 10,
  },
  opRow: { flexDirection: 'row', gap: 6, marginBottom: 10, flexWrap: 'wrap' },
  opChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.canvas,
  },
  opChipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  opChipText: { fontSize: 12, color: COLORS.slateText, fontWeight: '600' },
  opChipTextActive: { color: COLORS.white },
  primaryBtn: {
    backgroundColor: COLORS.emerald,
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
  },
  disabledBtn: { opacity: 0.6 },
  primaryBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 14 },
  helper: { fontSize: 12, color: COLORS.mutedText, marginBottom: 8 },
  sampleList: { marginBottom: 10, gap: 6 },
  sampleItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 9,
    borderRadius: 8,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sampleLabel: { fontSize: 12, fontWeight: '600', color: COLORS.navy, flex: 1 },
  sampleTag: { fontSize: 11, fontWeight: '700', color: COLORS.amber, marginLeft: 8 },
  routeBig: { fontSize: 17, fontWeight: '800', color: COLORS.navy, marginBottom: 2 },
  routeMedium: { fontSize: 14, fontWeight: '700', color: COLORS.navy },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  priceLabel: { fontSize: 13, color: COLORS.slateText },
  priceValue: { fontSize: 13, color: COLORS.navy, fontWeight: '600' },
  priceValueStrong: { fontSize: 14, color: COLORS.navy, fontWeight: '700' },
  payoutHighlight: {
    backgroundColor: COLORS.emeraldSoft,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    marginTop: 4,
    marginBottom: 10,
  },
  payoutLabel: { fontSize: 13, fontWeight: '700', color: COLORS.emerald },
  payoutValue: { fontSize: 15, fontWeight: '800', color: COLORS.emerald },
  stepperRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  stepBtn: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  stepBtnDisabled: { opacity: 0.35 },
  stepBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 13 },
  floorInfo: { fontSize: 11, color: COLORS.mutedText },
  cutoffText: { fontSize: 12, color: COLORS.amber, fontWeight: '700' },
  withdrawBtn: {
    marginTop: 8,
    borderWidth: 1,
    borderColor: COLORS.red,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  withdrawBtnText: { color: COLORS.red, fontWeight: '700', fontSize: 13 },
  errorBox: {
    backgroundColor: COLORS.redSoft,
    borderColor: COLORS.red,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
  },
  errorText: { color: COLORS.red, fontSize: 13, fontWeight: '600' },
  successBox: {
    backgroundColor: COLORS.emeraldSoft,
    borderColor: COLORS.emerald,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
  },
  successText: { color: COLORS.emerald, fontSize: 13, fontWeight: '600' },
});
