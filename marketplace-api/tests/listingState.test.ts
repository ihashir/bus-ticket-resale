import { Listing } from '../src/entities/Listing';
import { ListingStatus } from '../src/entities/ListingStates';
import {
  InvalidPriceException,
  InvalidResaleStateException,
  ListingUnavailableException,
} from '../src/exceptions/MarketplaceExceptions';

function makeListing(overrides: Partial<ConstructorParameters<typeof Listing>[0]> = {}): Listing {
  const now = new Date('2026-12-09T10:00:00.000Z');
  return new Listing({
    listingId: 'LST-1001',
    sellerId: 'P-001',
    ticketId: 'TKT-DW-1001',
    operatorId: 'OP-DW',
    origin: 'ISB',
    destination: 'LHR',
    departureAt: new Date(now.getTime() + 6 * 3600_000),
    seatNo: '12A',
    originalPrice: 2000,
    resalePrice: 1800,
    platformFee: 200,
    sellerAmount: 1600,
    expiresAt: new Date(now.getTime() + 5 * 3600_000 + 45 * 60_000),
    status: 'DRAFT',
    lockId: 'LOCK-1001',
    ...overrides,
  });
}

describe('Listing 7-State Machine', () => {
  // Valid partition: DRAFT -> ACTIVE
  it('publish_validDraftWithLockAndPricing_transitionsToActive', () => {
    const listing = makeListing();
    listing.publish();
    expect(listing.status).toBe('ACTIVE');
  });

  // Invalid partition: missing lockId
  it('publish_missingLockId_throwsInvalidResaleStateException', () => {
    const listing = makeListing({ lockId: '' });
    expect(() => listing.publish()).toThrow(InvalidResaleStateException);
  });

  // Invalid partition: pricing invariant violated on publish
  it('publish_invalidResalePriceBelowFloor_throwsInvalidPriceException', () => {
    const listing = makeListing({ resalePrice: 900, sellerAmount: 700 });
    expect(() => listing.publish()).toThrow(InvalidPriceException);
  });

  // Illegal state transition: ACTIVE -> publish
  it('publish_alreadyActiveListing_throwsInvalidResaleStateException', () => {
    const listing = makeListing({ status: 'ACTIVE' });
    expect(() => listing.publish()).toThrow(InvalidResaleStateException);
  });

  // Valid partition & boundary: ACTIVE -> HELD capped at 120s
  it('reserve_activeListingBeforeExpiry_transitionsToHeldCappedAt120s', () => {
    const now = new Date('2026-12-09T10:00:00.000Z');
    const listing = makeListing({ status: 'ACTIVE' });

    listing.reserve('P-002', now);

    expect(listing.status).toBe('HELD');
    expect(listing.heldByBuyerId).toBe('P-002');
    expect(listing.holdExpiresAt?.toISOString()).toBe('2026-12-09T10:02:00.000Z');
  });

  // Boundary value: hold capped at expiresAt when < 120s left
  it('reserve_activeListingUnder120sBeforeCutoff_capsHoldAtExpiresAt', () => {
    const now = new Date('2026-12-09T10:00:00.000Z');
    const expiresAt = new Date(now.getTime() + 45_000);
    const listing = makeListing({ status: 'ACTIVE', expiresAt });

    listing.reserve('P-002', now);

    expect(listing.status).toBe('HELD');
    expect(listing.holdExpiresAt).toEqual(expiresAt);
  });

  // Invalid partition: seller self-purchase forbidden
  it('reserve_sellerBuyingOwnListing_throwsInvalidResaleStateException', () => {
    const now = new Date('2026-12-09T10:00:00.000Z');
    const listing = makeListing({ status: 'ACTIVE', sellerId: 'P-001' });

    expect(() => listing.reserve('P-001', now)).toThrow(InvalidResaleStateException);
  });

  // Invalid partition: mutual exclusion with active withdrawal
  it('reserve_whileWithdrawing_throwsListingUnavailableException', () => {
    const now = new Date('2026-12-09T10:00:00.000Z');
    const listing = makeListing({ status: 'ACTIVE', withdrawing: true });

    expect(() => listing.reserve('P-002', now)).toThrow(ListingUnavailableException);
  });

  // Illegal transitions: buying terminal or held states
  it('reserve_soldOrWithdrawnListing_throwsInvalidResaleStateException', () => {
    const now = new Date('2026-12-09T10:00:00.000Z');
    const terminalStatuses: ListingStatus[] = ['SOLD', 'WITHDRAWN', 'EXPIRED', 'HELD'];

    for (const status of terminalStatuses) {
      const listing = makeListing({ status });
      expect(() => listing.reserve('P-002', now)).toThrow(InvalidResaleStateException);
    }
  });

  // Valid partition: HELD -> TRANSFER_PENDING -> SOLD
  it('markPendingAndMarkSold_heldListing_transitionsToSold', () => {
    const listing = makeListing({
      status: 'HELD',
      heldByBuyerId: 'P-002',
      holdExpiresAt: new Date('2026-12-09T10:02:00.000Z'),
    });

    listing.markPending();
    expect(listing.status).toBe('TRANSFER_PENDING');

    listing.markSold();
    expect(listing.status).toBe('SOLD');
  });

  // Valid & boundary partition: releaseOrExpire before vs at cutoff
  it('releaseOrExpire_heldBeforeCutoff_transitionsBackToActive', () => {
    const now = new Date('2026-12-09T10:05:00.000Z');
    const listing = makeListing({
      status: 'HELD',
      heldByBuyerId: 'P-002',
      holdExpiresAt: new Date('2026-12-09T10:02:00.000Z'),
      expiresAt: new Date('2026-12-09T15:00:00.000Z'),
    });

    listing.releaseOrExpire(now);

    expect(listing.status).toBe('ACTIVE');
    expect(listing.heldByBuyerId).toBeNull();
    expect(listing.holdExpiresAt).toBeNull();
  });

  it('releaseOrExpire_heldAtExactCutoffBoundary_transitionsToExpired', () => {
    const cutoff = new Date('2026-12-09T15:00:00.000Z');
    const listing = makeListing({
      status: 'HELD',
      heldByBuyerId: 'P-002',
      expiresAt: cutoff,
    });

    listing.releaseOrExpire(cutoff);
    expect(listing.status).toBe('EXPIRED');
  });

  // Valid withdrawal workflow: startWithdrawal -> withdraw -> WITHDRAWN
  it('withdraw_activeListingWithConfirmedUnlock_transitionsToWithdrawn', () => {
    const listing = makeListing({ status: 'ACTIVE' });

    listing.startWithdrawal('P-001');
    expect(listing.withdrawing).toBe(true);

    listing.withdraw(true);
    expect(listing.status).toBe('WITHDRAWN');
    expect(listing.withdrawing).toBe(false);
  });

  // Valid rollback: cancelWithdrawal clears flag
  it('cancelWithdrawal_activeWithdrawingListing_clearsWithdrawingFlag', () => {
    const listing = makeListing({ status: 'ACTIVE', withdrawing: true });
    listing.cancelWithdrawal();
    expect(listing.withdrawing).toBe(false);
    expect(listing.status).toBe('ACTIVE');
  });

  // Illegal withdrawal transitions
  it('startWithdrawal_transferPendingOrNonSeller_throwsInvalidResaleStateException', () => {
    const pendingListing = makeListing({ status: 'TRANSFER_PENDING' });
    expect(() => pendingListing.startWithdrawal('P-001')).toThrow(InvalidResaleStateException);

    const wrongOwner = makeListing({ status: 'ACTIVE', sellerId: 'P-001' });
    expect(() => wrongOwner.startWithdrawal('P-002')).toThrow(InvalidResaleStateException);
  });

  // Terminal states cannot expire or transition back
  it('expire_terminalSoldListing_throwsInvalidResaleStateException', () => {
    const soldListing = makeListing({ status: 'SOLD' });
    expect(() => soldListing.expire(new Date('2026-12-09T16:00:00.000Z'))).toThrow(
      InvalidResaleStateException
    );
  });

  // Static findAvailable helper
  it('findAvailable_matchingRouteAndActiveStatus_returnsMatchingActiveListings', () => {
    const now = new Date('2026-12-09T10:00:00.000Z');
    const activeMatch = makeListing({ listingId: 'L1', status: 'ACTIVE' });
    const heldOther = makeListing({ listingId: 'L2', status: 'HELD' });
    const otherRoute = makeListing({
      listingId: 'L3',
      status: 'ACTIVE',
      origin: 'LHR',
      destination: 'ISB',
    });

    const found = Listing.findAvailable(
      [activeMatch, heldOther, otherRoute],
      'ISB',
      'LHR',
      undefined,
      now
    );
    expect(found.map((item) => item.listingId)).toEqual(['L1']);
  });
});
