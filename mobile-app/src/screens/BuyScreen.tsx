import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ApiClientError } from '../api/MarketplaceApiClient';
import { BoardingPassModal } from '../components/BoardingPassModal';
import { StatusBadge } from '../components/StatusBadge';
import { useSession } from '../context/SessionContext';
import { COLORS, formatCountdown, formatDepartureTime, operatorDisplayName } from '../theme/colors';
import {
  ListingView,
  PaymentMethod,
  PurchaseResult,
  ReplacementTicketResponse,
  ResaleOrder,
} from '../types/marketplace';

const CNIC_REGEX = /^\d{5}-\d{7}-\d$/;
const MOBILE_REGEX = /^03\d{2}-\d{7}$/;
const NAME_REGEX = /^[A-Za-z][A-Za-z\s'.-]{1,79}$/;

interface TravelerFieldErrors {
  name?: string;
  mobile?: string;
  cnic?: string;
}

function validateTravelerInputs(name: string, mobile: string, cnic: string): TravelerFieldErrors {
  const errors: TravelerFieldErrors = {};
  const trimmedName = name.trim();
  const trimmedMobile = mobile.trim();
  const trimmedCnic = cnic.trim();

  if (!trimmedName) {
    errors.name = 'Passenger name is required';
  } else if (trimmedName.length < 2 || trimmedName.length > 80 || !NAME_REGEX.test(trimmedName)) {
    errors.name = 'Enter a valid name (2-80 letters)';
  }

  if (!MOBILE_REGEX.test(trimmedMobile)) {
    errors.mobile = 'Mobile must match 03XX-XXXXXXX';
  }

  if (!CNIC_REGEX.test(trimmedCnic)) {
    errors.cnic = 'CNIC must match XXXXX-XXXXXXX-X';
  }

  return errors;
}

function getLiveCutoffSeconds(item: ListingView, nowMs: number): number {
  const expiresMs = new Date(item.expiresAt).getTime();
  if (Number.isNaN(expiresMs)) {
    return item.remainingSeconds;
  }
  return Math.max(0, Math.floor((expiresMs - nowMs) / 1000));
}

function getSavingsAmount(item: ListingView): number {
  return Math.max(0, item.originalPrice - item.resalePrice);
}

export function BuyScreen() {
  const { api, activeUser, refreshUnreadCount } = useSession();

  const [originFilter, setOriginFilter] = useState('');
  const [destinationFilter, setDestinationFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const [listings, setListings] = useState<ListingView[]>([]);
  const [myOrders, setMyOrders] = useState<ResaleOrder[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const [checkoutListing, setCheckoutListing] = useState<ListingView | null>(null);
  const [travelerName, setTravelerName] = useState(activeUser.name);
  const [travelerMobile, setTravelerMobile] = useState(activeUser.mobile);
  const [travelerCnic, setTravelerCnic] = useState(activeUser.cnic);
  const [fieldErrors, setFieldErrors] = useState<TravelerFieldErrors>({});
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('JAZZCASH');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [pendingRecoveryOrder, setPendingRecoveryOrder] = useState<PurchaseResult | null>(null);

  const [boardingPassData, setBoardingPassData] = useState<ReplacementTicketResponse | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);

  const loadMarketplaceData = useCallback(
    async (filters?: { origin?: string; destination?: string; date?: string }) => {
      try {
        const [foundListings, foundOrders] = await Promise.all([
          api.searchListings(filters ?? {}),
          api.getMyOrders(),
        ]);
        setListings(foundListings);
        setMyOrders(foundOrders);
        setNowMs(Date.now());
      } catch (err) {
        setBannerError(err instanceof ApiClientError ? err.message : 'Failed to load marketplace');
      }
    },
    [api]
  );

  useEffect(() => {
    setLoading(true);
    setBannerError(null);
    loadMarketplaceData().finally(() => {
      setLoading(false);
    });
  }, [loadMarketplaceData, activeUser.passengerId]);

  const currentFilters = () => ({
    origin: originFilter.trim() || undefined,
    destination: destinationFilter.trim() || undefined,
    date: dateFilter.trim() || undefined,
  });

  const handleSearch = async () => {
    setLoading(true);
    setBannerError(null);
    await loadMarketplaceData(currentFilters());
    setLoading(false);
  };

  const handleClearSearch = async () => {
    setOriginFilter('');
    setDestinationFilter('');
    setDateFilter('');
    setLoading(true);
    setBannerError(null);
    await loadMarketplaceData({});
    setLoading(false);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setBannerError(null);
    await loadMarketplaceData(currentFilters());
    await refreshUnreadCount();
    setRefreshing(false);
  };

  const openCheckoutModal = (item: ListingView) => {
    setCheckoutListing(item);
    setTravelerName(activeUser.name);
    setTravelerMobile(activeUser.mobile);
    setTravelerCnic(activeUser.cnic);
    setFieldErrors({});
    setPaymentMethod('JAZZCASH');
    setCheckoutError(null);
    setPendingRecoveryOrder(null);
    setBannerError(null);
    setBannerSuccess(null);
  };

  const openBoardingPass = async (orderId: string) => {
    setBannerError(null);
    try {
      const ticketRes = await api.getOrderTicket(orderId);
      setBoardingPassData(ticketRes);
    } catch (err) {
      setBannerError(err instanceof ApiClientError ? err.message : 'Could not fetch boarding pass');
    }
  };

  const handlePurchaseOutcome = async (result: PurchaseResult) => {
    await loadMarketplaceData(currentFilters());
    await refreshUnreadCount();

    if (result.status === 'CONFIRMED') {
      setCheckoutListing(null);
      setPendingRecoveryOrder(null);
      setBannerSuccess(`Ticket confirmed! Order ${result.order.orderId} issued.`);
      await openBoardingPass(result.order.orderId);
      return;
    }

    if (result.status === 'PENDING') {
      setPendingRecoveryOrder(result);
      setCheckoutError(null);
      return;
    }

    const reason = result.message || result.order.failureReason || 'Purchase could not be completed';
    setCheckoutListing(null);
    setPendingRecoveryOrder(null);
    setBannerError(reason);
  };

  const handleReserveAndPay = async () => {
    if (!checkoutListing) {
      return;
    }
    const validation = validateTravelerInputs(travelerName, travelerMobile, travelerCnic);
    setFieldErrors(validation);
    if (validation.name || validation.mobile || validation.cnic) {
      return;
    }

    setCheckoutBusy(true);
    setCheckoutError(null);
    try {
      const created = await api.checkoutOrder(
        checkoutListing.listingId,
        {
          name: travelerName.trim(),
          mobile: travelerMobile.trim(),
          cnic: travelerCnic.trim(),
        },
        paymentMethod
      );
      const result = await api.completeOrder(created.order.orderId);
      await handlePurchaseOutcome(result);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setCheckoutError(err.message);
        if (err.status === 409 || err.status === 410) {
          await loadMarketplaceData(currentFilters());
        }
      } else {
        setCheckoutError('Unexpected network error during checkout');
      }
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleRecoverOrder = async (orderId: string) => {
    setCheckoutBusy(true);
    setCheckoutError(null);
    setBannerError(null);
    try {
      const result = await api.recoverOrder(orderId);
      await handlePurchaseOutcome(result);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Recovery attempt failed';
      setCheckoutError(msg);
      setBannerError(msg);
    } finally {
      setCheckoutBusy(false);
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.screenTitle}>Buy Resale Ticket</Text>
          <Text style={styles.screenSub}>Verified P2P seats • Active buyer: {activeUser.name}</Text>
        </View>
        <TouchableOpacity style={styles.refreshBtn} onPress={handleRefresh}>
          <Text style={styles.refreshBtnText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {bannerError && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{bannerError}</Text>
        </View>
      )}
      {bannerSuccess && (
        <View style={styles.successBanner}>
          <Text style={styles.successText}>{bannerSuccess}</Text>
        </View>
      )}

      {/* Search Card */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Search Routes</Text>
        <View style={styles.filterRow}>
          <TextInput
            style={[styles.input, styles.filterInput]}
            value={originFilter}
            onChangeText={setOriginFilter}
            placeholder="Origin (e.g. Islamabad)"
          />
          <TextInput
            style={[styles.input, styles.filterInput]}
            value={destinationFilter}
            onChangeText={setDestinationFilter}
            placeholder="Destination (e.g. Lahore)"
          />
        </View>
        <TextInput
          style={styles.input}
          value={dateFilter}
          onChangeText={setDateFilter}
          placeholder="Optional date (YYYY-MM-DD)"
          autoCapitalize="none"
        />
        <View style={styles.filterActions}>
          <TouchableOpacity style={[styles.primaryBtn, styles.flexBtn]} onPress={handleSearch}>
            <Text style={styles.primaryBtnText}>Search Listings</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondaryBtn} onPress={handleClearSearch}>
            <Text style={styles.secondaryBtnText}>Clear</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Available Listings */}
      <Text style={styles.sectionTitle}>Available Listings ({listings.length})</Text>
      {loading && listings.length === 0 ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={COLORS.navy} />
        </View>
      ) : null}

      {!loading && listings.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No active resale listings</Text>
          <Text style={styles.emptySub}>
            Try clearing route filters or list a booking from the Sell tab first.
          </Text>
        </View>
      ) : (
        listings.map((item) => {
          const isOwnListing = item.sellerId === activeUser.passengerId;
          const savings = getSavingsAmount(item);
          const liveSecs = getLiveCutoffSeconds(item, nowMs);
          return (
            <View key={item.listingId} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.routeTitle}>
                  {item.origin} → {item.destination}
                </Text>
                <StatusBadge status={item.status} />
              </View>

              <Text style={styles.metaText}>
                {operatorDisplayName(item.operatorId)} • Seat {item.seatNo} • {formatDepartureTime(item.departureAt)}
              </Text>

              <View style={styles.priceRow}>
                <View style={styles.priceGroup}>
                  <Text style={styles.resalePrice}>Rs {item.resalePrice}</Text>
                  <Text style={styles.originalPrice}>Rs {item.originalPrice}</Text>
                </View>
                {savings > 0 && (
                  <View style={styles.savingsBadge}>
                    <Text style={styles.savingsText}>Save Rs {savings}</Text>
                  </View>
                )}
              </View>

              <View style={styles.rowBetween}>
                <Text style={styles.cutoffText}>Cutoff in {formatCountdown(liveSecs)}</Text>
                {isOwnListing && (
                  <View style={styles.ownPill}>
                    <Text style={styles.ownPillText}>Your Listing</Text>
                  </View>
                )}
              </View>

              <TouchableOpacity
                style={[styles.emeraldBtn, (isOwnListing || liveSecs <= 0) && styles.disabledBtn]}
                disabled={isOwnListing || liveSecs <= 0}
                onPress={() => openCheckoutModal(item)}
              >
                <Text style={styles.primaryBtnText}>
                  {isOwnListing ? 'Switch Account to Buy' : 'Buy Resale Ticket'}
                </Text>
              </TouchableOpacity>
            </View>
          );
        })
      )}

      {/* My Orders */}
      <Text style={styles.sectionTitle}>My Orders ({myOrders.length})</Text>
      {myOrders.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptySub}>No purchases made by {activeUser.name} yet.</Text>
        </View>
      ) : (
        myOrders.map((order) => (
          <View key={order.orderId} style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.orderTitle}>
                {order.listing
                  ? `${order.listing.origin} → ${order.listing.destination} (Seat ${order.listing.seatNo})`
                  : order.orderId}
              </Text>
              <StatusBadge status={order.status} />
            </View>
            <Text style={styles.metaText}>
              Traveler: {order.travelerName} • Total Rs {order.total}
              {order.payment ? ` • ${order.payment.method}` : ''}
            </Text>

            {order.status === 'PENDING' && (
              <View style={styles.pendingBox}>
                <Text style={styles.pendingText}>
                  Operator transfer timed out (504). Payout is withheld safely until reconciled.
                </Text>
                <TouchableOpacity
                  style={styles.amberBtn}
                  onPress={() => {
                    handleRecoverOrder(order.orderId);
                  }}
                  disabled={checkoutBusy}
                >
                  <Text style={styles.primaryBtnText}>Reconcile / Recover Order</Text>
                </TouchableOpacity>
              </View>
            )}

            {order.status === 'FAILED' && order.failureReason && (
              <Text style={styles.failedReason}>Reason: {order.failureReason}</Text>
            )}

            {order.status === 'CONFIRMED' && (
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => {
                  openBoardingPass(order.orderId);
                }}
              >
                <Text style={styles.primaryBtnText}>View Boarding Pass</Text>
              </TouchableOpacity>
            )}
          </View>
        ))
      )}

      {/* Checkout Modal */}
      <Modal
        visible={checkoutListing !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setCheckoutListing(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <ScrollView contentContainerStyle={styles.modalContent}>
              <View style={styles.rowBetween}>
                <Text style={styles.modalTitle}>Checkout & Seat Transfer</Text>
                <TouchableOpacity onPress={() => setCheckoutListing(null)}>
                  <Text style={styles.closeLink}>Cancel</Text>
                </TouchableOpacity>
              </View>

              {checkoutListing && (
                <View style={styles.summaryBox}>
                  <Text style={styles.routeTitle}>
                    {checkoutListing.origin} → {checkoutListing.destination}
                  </Text>
                  <Text style={styles.metaText}>
                    {operatorDisplayName(checkoutListing.operatorId)} • Seat {checkoutListing.seatNo} • Rs {checkoutListing.resalePrice}
                  </Text>
                </View>
              )}

              {checkoutError && (
                <View style={styles.errorBanner}>
                  <Text style={styles.errorText}>{checkoutError}</Text>
                </View>
              )}

              {pendingRecoveryOrder ? (
                <View style={styles.pendingBox}>
                  <Text style={styles.pendingTitle}>Transfer Pending (504 Timeout)</Text>
                  <Text style={styles.pendingText}>
                    Order {pendingRecoveryOrder.order.orderId} is safely paused in TRANSFER_PENDING.
                    Click below to check operator status and finalize or reverse payment.
                  </Text>
                  <TouchableOpacity
                    style={styles.amberBtn}
                    onPress={() => {
                      handleRecoverOrder(pendingRecoveryOrder.order.orderId);
                    }}
                    disabled={checkoutBusy}
                  >
                    {checkoutBusy ? (
                      <ActivityIndicator color={COLORS.white} />
                    ) : (
                      <Text style={styles.primaryBtnText}>Reconcile / Recover Order</Text>
                    )}
                  </TouchableOpacity>
                </View>
              ) : (
                <>
                  <Text style={styles.fieldLabel}>Full Name (New Ticket Holder)</Text>
                  <TextInput
                    style={styles.input}
                    value={travelerName}
                    onChangeText={setTravelerName}
                    placeholder="e.g. Bilal Ahmed"
                  />
                  {fieldErrors.name && <Text style={styles.inlineError}>{fieldErrors.name}</Text>}

                  <Text style={styles.fieldLabel}>Pakistani Mobile (03XX-XXXXXXX)</Text>
                  <TextInput
                    style={styles.input}
                    value={travelerMobile}
                    onChangeText={setTravelerMobile}
                    placeholder="0321-4445566"
                    autoCapitalize="none"
                  />
                  {fieldErrors.mobile && <Text style={styles.inlineError}>{fieldErrors.mobile}</Text>}

                  <Text style={styles.fieldLabel}>CNIC (XXXXX-XXXXXXX-X)</Text>
                  <TextInput
                    style={styles.input}
                    value={travelerCnic}
                    onChangeText={setTravelerCnic}
                    placeholder="61101-2222222-2"
                    autoCapitalize="none"
                  />
                  {fieldErrors.cnic && <Text style={styles.inlineError}>{fieldErrors.cnic}</Text>}

                  <Text style={styles.fieldLabel}>Payment Gateway</Text>
                  <View style={styles.gatewayRow}>
                    {(['JAZZCASH', 'EASYPAISA'] as PaymentMethod[]).map((method) => {
                      const active = paymentMethod === method;
                      return (
                        <TouchableOpacity
                          key={method}
                          style={[styles.gatewayBtn, active && styles.gatewayBtnActive]}
                          onPress={() => setPaymentMethod(method)}
                        >
                          <Text style={[styles.gatewayText, active && styles.gatewayTextActive]}>
                            {method === 'JAZZCASH' ? 'JazzCash' : 'EasyPaisa'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <TouchableOpacity
                    style={styles.emeraldBtn}
                    onPress={() => {
                      handleReserveAndPay();
                    }}
                    disabled={checkoutBusy}
                  >
                    {checkoutBusy ? (
                      <ActivityIndicator color={COLORS.white} />
                    ) : (
                      <Text style={styles.primaryBtnText}>
                        Reserve & Pay Rs {checkoutListing?.resalePrice ?? 0}
                      </Text>
                    )}
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <BoardingPassModal
        visible={boardingPassData !== null}
        ticketData={boardingPassData}
        onClose={() => setBoardingPassData(null)}
      />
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
    paddingBottom: 36,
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
  successBanner: {
    backgroundColor: COLORS.emeraldSoft,
    borderColor: '#A7F3D0',
    borderWidth: 1,
    padding: 12,
    borderRadius: 10,
  },
  successText: {
    color: COLORS.emerald,
    fontSize: 13,
    fontWeight: '600',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 8,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.navy,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.navy,
    marginTop: 6,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterInput: {
    flex: 1,
  },
  filterActions: {
    flexDirection: 'row',
    gap: 8,
  },
  flexBtn: {
    flex: 1,
  },
  input: {
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
    color: COLORS.navy,
  },
  primaryBtn: {
    backgroundColor: COLORS.navy,
    paddingVertical: 11,
    borderRadius: 9,
    alignItems: 'center',
  },
  emeraldBtn: {
    backgroundColor: COLORS.emerald,
    paddingVertical: 11,
    borderRadius: 9,
    alignItems: 'center',
    marginTop: 4,
  },
  amberBtn: {
    backgroundColor: COLORS.amber,
    paddingVertical: 11,
    borderRadius: 9,
    alignItems: 'center',
  },
  disabledBtn: {
    backgroundColor: '#94A3B8',
  },
  primaryBtnText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '700',
  },
  secondaryBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 9,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: COLORS.slateText,
    fontSize: 13,
    fontWeight: '700',
  },
  centerBox: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.navy,
  },
  emptySub: {
    fontSize: 12,
    color: COLORS.mutedText,
    textAlign: 'center',
    marginTop: 4,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  routeTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.navy,
  },
  orderTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.navy,
    flex: 1,
  },
  metaText: {
    fontSize: 12,
    color: COLORS.mutedText,
  },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  priceGroup: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  resalePrice: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.navy,
  },
  originalPrice: {
    fontSize: 13,
    color: COLORS.mutedText,
    textDecorationLine: 'line-through',
  },
  savingsBadge: {
    backgroundColor: COLORS.emeraldSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  savingsText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.emerald,
  },
  cutoffText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.amber,
  },
  ownPill: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  ownPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.slateText,
  },
  pendingBox: {
    backgroundColor: COLORS.amberSoft,
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  pendingTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.amber,
  },
  pendingText: {
    fontSize: 12,
    color: COLORS.slateText,
    lineHeight: 17,
  },
  failedReason: {
    fontSize: 12,
    color: COLORS.red,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    maxHeight: '90%',
  },
  modalContent: {
    padding: 18,
    gap: 8,
    paddingBottom: 28,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.navy,
  },
  closeLink: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.red,
  },
  summaryBox: {
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 10,
    gap: 2,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.slateText,
    marginTop: 4,
  },
  inlineError: {
    fontSize: 11,
    color: COLORS.red,
    fontWeight: '600',
  },
  gatewayRow: {
    flexDirection: 'row',
    gap: 10,
  },
  gatewayBtn: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingVertical: 10,
    alignItems: 'center',
  },
  gatewayBtnActive: {
    borderColor: COLORS.navy,
    backgroundColor: '#EFF6FF',
  },
  gatewayText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.mutedText,
  },
  gatewayTextActive: {
    color: COLORS.navy,
  },
});
