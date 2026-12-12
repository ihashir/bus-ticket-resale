import React, { useState } from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SessionProvider, useSession } from './src/context/SessionContext';
import { DemoScreen } from './src/screens/DemoScreen';
import { SellScreen } from './src/screens/SellScreen';
import { COLORS } from './src/theme/colors';

type TabKey = 'buy' | 'sell' | 'alerts' | 'demo';

function PlaceholderTab({ title }: { title: string }) {
  return (
    <View style={styles.placeholder}>
      <Text style={styles.placeholderTitle}>{title}</Text>
      <Text style={styles.placeholderSub}>Loading module...</Text>
    </View>
  );
}

function MainShell() {
  const [activeTab, setActiveTab] = useState<TabKey>('sell');
  const { activeUser, unreadCount } = useSession();

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>TicketResale PK</Text>
          <Text style={styles.headerSub}>Verified Operator-Backed Resale</Text>
        </View>
        <TouchableOpacity style={styles.userPill} onPress={() => setActiveTab('demo')}>
          <Text style={styles.userPillText}>
            {activeUser.passengerId} • {activeUser.name.split(' ')[0]}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.body}>
        {activeTab === 'buy' && <PlaceholderTab title="Buy Resale Ticket" />}
        {activeTab === 'sell' && <SellScreen />}
        {activeTab === 'alerts' && <PlaceholderTab title="Notifications" />}
        {activeTab === 'demo' && <DemoScreen />}
      </View>

      <View style={styles.tabBar}>
        {(
          [
            { key: 'buy', label: 'Buy' },
            { key: 'sell', label: 'Sell' },
            { key: 'alerts', label: unreadCount > 0 ? `Alerts (${unreadCount})` : 'Alerts' },
            { key: 'demo', label: 'Demo' },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.tabBtn, active && styles.tabBtnActive]}
              onPress={() => setActiveTab(tab.key)}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{tab.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <MainShell />
    </SessionProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.navy },
  header: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: { color: COLORS.white, fontSize: 18, fontWeight: '800' },
  headerSub: { color: '#94A3B8', fontSize: 11 },
  userPill: {
    backgroundColor: COLORS.emerald,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  userPillText: { color: COLORS.white, fontSize: 12, fontWeight: '700' },
  body: { flex: 1, backgroundColor: COLORS.canvas },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  tabBtn: { flex: 1, paddingVertical: 12, alignItems: 'center' },
  tabBtnActive: { borderTopWidth: 3, borderTopColor: COLORS.emerald },
  tabText: { fontSize: 13, fontWeight: '600', color: COLORS.mutedText },
  tabTextActive: { color: COLORS.navy, fontWeight: '800' },
  placeholder: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  placeholderTitle: { fontSize: 18, fontWeight: '700', color: COLORS.navy, marginBottom: 6 },
  placeholderSub: { fontSize: 13, color: COLORS.mutedText },
});
