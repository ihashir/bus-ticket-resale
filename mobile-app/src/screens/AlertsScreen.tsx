import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ApiClientError } from '../api/MarketplaceApiClient';
import { useSession } from '../context/SessionContext';
import { COLORS, formatDepartureTime } from '../theme/colors';
import { NotificationItem } from '../types/marketplace';

export function AlertsScreen() {
  const { api, activeUser, refreshUnreadCount } = useSession();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadNotifications = useCallback(async () => {
    setErrorMsg(null);
    try {
      const items = await api.getNotifications();
      setNotifications(items);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to load notifications');
    }
  }, [api]);

  useEffect(() => {
    setLoading(true);
    loadNotifications().finally(() => {
      setLoading(false);
    });
  }, [loadNotifications, activeUser.passengerId]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadNotifications();
    await refreshUnreadCount();
    setRefreshing(false);
  };

  const handleMarkRead = async (item: NotificationItem) => {
    if (item.isRead) {
      return;
    }
    try {
      const updated = await api.markNotificationRead(item.notificationId);
      setNotifications((prev) =>
        prev.map((n) => (n.notificationId === item.notificationId ? updated : n))
      );
      await refreshUnreadCount();
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to mark alert as read');
    }
  };

  const unreadTotal = notifications.filter((n) => !n.isRead).length;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.screenTitle}>Notifications</Text>
          <Text style={styles.screenSub}>
            Observer alerts for {activeUser.name} ({unreadTotal} unread)
          </Text>
        </View>
        <TouchableOpacity style={styles.refreshBtn} onPress={handleRefresh}>
          <Text style={styles.refreshBtnText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {errorMsg && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      )}

      {loading && notifications.length === 0 ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={COLORS.navy} />
        </View>
      ) : null}

      {!loading && notifications.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No notifications yet</Text>
          <Text style={styles.emptySub}>
            Ticket sales, withdrawals, expiries, and purchases appear here automatically.
          </Text>
        </View>
      ) : (
        notifications.map((item) => (
          <TouchableOpacity
            key={item.notificationId}
            style={[styles.alertCard, !item.isRead && styles.alertCardUnread]}
            onPress={() => {
              handleMarkRead(item);
            }}
            activeOpacity={0.8}
          >
            <View style={styles.alertTop}>
              <View style={styles.titleRow}>
                {!item.isRead && <View style={styles.unreadDot} />}
                <Text style={styles.alertTitle}>{item.title}</Text>
              </View>
              <Text style={styles.timeText}>{formatDepartureTime(item.createdAt)}</Text>
            </View>
            <Text style={styles.alertMessage}>{item.message}</Text>
            <Text style={styles.statusHint}>
              {item.isRead ? 'Read' : 'Tap to mark as read'}
            </Text>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.canvas,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  screenTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.navy,
  },
  screenSub: {
    fontSize: 12,
    color: COLORS.mutedText,
    marginTop: 2,
  },
  refreshBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  refreshBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.navy,
  },
  errorBanner: {
    backgroundColor: COLORS.redSoft,
    borderColor: '#FCA5A5',
    borderWidth: 1,
    padding: 12,
    borderRadius: 10,
  },
  errorText: {
    color: COLORS.red,
    fontSize: 13,
    fontWeight: '600',
  },
  centerBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.navy,
  },
  emptySub: {
    fontSize: 12,
    color: COLORS.mutedText,
    textAlign: 'center',
    marginTop: 6,
  },
  alertCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 6,
  },
  alertCardUnread: {
    borderColor: '#93C5FD',
    backgroundColor: '#F0F9FF',
  },
  alertTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 999,
    backgroundColor: COLORS.emerald,
  },
  alertTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.navy,
    flexShrink: 1,
  },
  timeText: {
    fontSize: 11,
    color: COLORS.mutedText,
  },
  alertMessage: {
    fontSize: 13,
    color: COLORS.slateText,
    lineHeight: 18,
  },
  statusHint: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.mutedText,
  },
});
