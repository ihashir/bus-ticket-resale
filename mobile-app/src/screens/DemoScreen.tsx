import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ApiClientError, MarketplaceApiClient } from '../api/MarketplaceApiClient';
import { useSession } from '../context/SessionContext';
import { COLORS } from '../theme/colors';
import { ReconciliationCycleResult } from '../types/marketplace';

function getHealthDotStyle(status: 'unknown' | 'connected' | 'error') {
  if (status === 'connected') {
    return styles.dotOk;
  }
  if (status === 'error') {
    return styles.dotErr;
  }
  return styles.dotIdle;
}

export function DemoScreen() {
  const {
    apiBaseUrl,
    setApiBaseUrl,
    demoUsers,
    activeUser,
    setActiveUserId,
    api,
    refreshDemoUsers,
    refreshUnreadCount,
  } = useSession();

  const [urlDraft, setUrlDraft] = useState(apiBaseUrl);
  const [healthStatus, setHealthStatus] = useState<'unknown' | 'connected' | 'error'>('unknown');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [reconcileResult, setReconcileResult] = useState<ReconciliationCycleResult | null>(null);

  const handleSaveAndCheckHealth = async () => {
    const trimmed = urlDraft.trim();
    setApiBaseUrl(trimmed);
    setStatusMessage(null);
    try {
      const client = new MarketplaceApiClient(trimmed, activeUser.passengerId);
      const res = await client.checkHealth();
      setHealthStatus('connected');
      setStatusMessage(`Connected to ${res.service} (${res.status})`);
      const users = await client.getDemoUsers();
      if (users.length > 0) {
        await refreshDemoUsers();
      }
    } catch (err: unknown) {
      setHealthStatus('error');
      setStatusMessage(err instanceof ApiClientError ? err.message : 'Connection failed');
    }
  };

  const handleReconcile = async () => {
    setStatusMessage(null);
    try {
      const summary = await api.reconcileWorker();
      setReconcileResult(summary);
      await refreshUnreadCount();
    } catch (err: unknown) {
      setStatusMessage(err instanceof ApiClientError ? err.message : 'Reconcile cycle failed');
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.sectionTitle}>Demo Controls & Session</Text>

      {/* Account Switcher */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>1-Tap Demo Account Switcher (x-user-id)</Text>
        <Text style={styles.helper}>
          Active: {activeUser.name} ({activeUser.passengerId}) • {activeUser.mobile}
        </Text>
        {demoUsers.map((user) => {
          const isSelected = user.passengerId === activeUser.passengerId;
          return (
            <TouchableOpacity
              key={user.passengerId}
              style={[styles.userRow, isSelected && styles.userRowActive]}
              onPress={() => setActiveUserId(user.passengerId)}
            >
              <View>
                <Text style={[styles.userName, isSelected && styles.userNameActive]}>
                  {user.passengerId} • {user.name}
                </Text>
                <Text style={[styles.userMeta, isSelected && styles.userMetaActive]}>
                  {user.mobile} • CNIC {user.cnic}
                </Text>
              </View>
              <Text style={[styles.activeTag, isSelected && styles.activeTagSelected]}>
                {isSelected ? 'ACTIVE' : 'Switch'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* API Base URL */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Marketplace API URL</Text>
          <View
            style={[
              styles.dot,
              getHealthDotStyle(healthStatus),
            ]}
          />
        </View>
        <Text style={styles.helper}>
          Use localhost:4000 on Web/Emulator, or your PC LAN IP (e.g. 192.168.x.x:4000) on Expo Go.
        </Text>
        <TextInput
          style={styles.input}
          value={urlDraft}
          onChangeText={setUrlDraft}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="http://localhost:4000"
        />
        <TouchableOpacity style={styles.primaryBtn} onPress={handleSaveAndCheckHealth}>
          <Text style={styles.primaryBtnText}>Save URL & Check Health</Text>
        </TouchableOpacity>
        {statusMessage && <Text style={styles.feedbackText}>{statusMessage}</Text>}
      </View>

      {/* Reconcile Worker */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Background Worker & Recovery</Text>
        <Text style={styles.helper}>
          Trigger an immediate ExpiryReconciliationWorker cycle (releases expired 120s holds,
          expires past-cutoff listings, and reconciles TRANSFER_PENDING orders).
        </Text>
        <TouchableOpacity style={styles.amberBtn} onPress={handleReconcile}>
          <Text style={styles.amberBtnText}>Trigger Reconcile Worker</Text>
        </TouchableOpacity>

        {reconcileResult && (
          <View style={styles.resultBox}>
            <Text style={styles.resultLine}>
              Skipped: {reconcileResult.skipped ? 'Yes' : 'No'}
            </Text>
            <Text style={styles.resultLine}>
              Released Holds: {reconcileResult.releasedHolds}
            </Text>
            <Text style={styles.resultLine}>
              Expired Listings: {reconcileResult.expiredListings}
            </Text>
            <Text style={styles.resultLine}>
              Reconciled Transfers: {reconcileResult.reconciledTransfers}
            </Text>
          </View>
        )}
      </View>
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
  cardTitle: { fontSize: 14, fontWeight: '700', color: COLORS.navy, marginBottom: 6 },
  helper: { fontSize: 12, color: COLORS.mutedText, marginBottom: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  userRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
    backgroundColor: COLORS.canvas,
  },
  userRowActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  userName: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  userNameActive: { color: COLORS.white },
  userMeta: { fontSize: 11, color: COLORS.mutedText },
  userMetaActive: { color: '#CBD5E1' },
  activeTag: { fontSize: 12, fontWeight: '700', color: COLORS.emerald },
  activeTagSelected: { color: '#34D399' },
  dot: { width: 12, height: 12, borderRadius: 6 },
  dotOk: { backgroundColor: COLORS.emerald },
  dotErr: { backgroundColor: COLORS.red },
  dotIdle: { backgroundColor: COLORS.amber },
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
  primaryBtn: {
    backgroundColor: COLORS.emerald,
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
  },
  primaryBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 14 },
  amberBtn: {
    backgroundColor: COLORS.amber,
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
  },
  amberBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 14 },
  feedbackText: { marginTop: 8, fontSize: 12, fontWeight: '600', color: COLORS.navy },
  resultBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 8,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  resultLine: { fontSize: 12, color: COLORS.navy, fontWeight: '600', marginBottom: 2 },
});
