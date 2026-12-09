import { ListingContext, ListingState, ListingStatus, stateFromStatus } from './ListingStates';
import { logger } from '../utils/logger';

/**
 * Construction properties for a Listing domain entity.
 */
export interface ListingProps {
  listingId: string;
  sellerId: string;
  ticketId: string;
  operatorId: string;
  origin: string;
  destination: string;
  departureAt: Date;
  seatNo: string;
  originalPrice: number;
  resalePrice: number;
  platformFee: number;
  sellerAmount: number;
  expiresAt: Date;
  status?: ListingStatus;
  lockId?: string;
  withdrawing?: boolean;
  heldByBuyerId?: string | null;
  holdExpiresAt?: Date | null;
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

/**
 * Domain entity representing a resale bus ticket listing managed by a 7-state machine.
 */
export class Listing implements ListingContext {
  public readonly listingId: string;
  public readonly sellerId: string;
  public readonly ticketId: string;
  public readonly operatorId: string;
  public readonly origin: string;
  public readonly destination: string;
  public readonly departureAt: Date;
  public readonly seatNo: string;
  public readonly originalPrice: number;
  public readonly resalePrice: number;
  public readonly platformFee: number;
  public readonly sellerAmount: number;
  public readonly expiresAt: Date;
  public status: ListingStatus;
  public lockId: string;
  public withdrawing: boolean;
  public heldByBuyerId: string | null;
  public holdExpiresAt: Date | null;
  private state: ListingState;

  /**
   * Creates a Listing instance hydrated with its current State pattern handler.
   */
  constructor(props: ListingProps) {
    this.listingId = props.listingId;
    this.sellerId = props.sellerId;
    this.ticketId = props.ticketId;
    this.operatorId = props.operatorId;
    this.origin = props.origin;
    this.destination = props.destination;
    this.departureAt = props.departureAt;
    this.seatNo = props.seatNo;
    this.originalPrice = props.originalPrice;
    this.resalePrice = props.resalePrice;
    this.platformFee = props.platformFee;
    this.sellerAmount = props.sellerAmount;
    this.expiresAt = props.expiresAt;
    this.status = props.status ?? 'DRAFT';
    this.lockId = props.lockId ?? '';
    this.withdrawing = props.withdrawing ?? false;
    this.heldByBuyerId = props.heldByBuyerId ?? null;
    this.holdExpiresAt = props.holdExpiresAt ?? null;
    this.state = stateFromStatus(this.status);
  }

  private transitionTo(nextState: ListingState): void {
    const previous = this.status;
    this.state = nextState;
    this.status = nextState.status;
    logger.info('Listing state transitioned', {
      listingId: this.listingId,
      from: previous,
      to: this.status,
    });
  }

  /**
   * Publishes a DRAFT listing to ACTIVE after validating pricing and operator lock preconditions.
   */
  public publish(): void {
    const nextState = this.state.publish(this);
    this.transitionTo(nextState);
  }

  /**
   * Atomically reserves an ACTIVE listing for a buyer up to 120s (capped by expiresAt).
   *
   * @param buyerId - Buying passenger ID
   * @param now - Server timestamp
   */
  public reserve(buyerId: string, now: Date): void {
    const nextState = this.state.reserve(this, buyerId, now);
    this.transitionTo(nextState);
  }

  /**
   * Releases a HELD or TRANSFER_PENDING listing back to ACTIVE or EXPIRED depending on cutoff.
   *
   * @param now - Server timestamp
   */
  public releaseOrExpire(now: Date): void {
    const nextState = this.state.releaseOrExpire(this, now);
    this.transitionTo(nextState);
  }

  /**
   * Transitions a HELD listing into TRANSFER_PENDING once buyer payment succeeds.
   */
  public markPending(): void {
    const nextState = this.state.markPending(this);
    this.transitionTo(nextState);
  }

  /**
   * Transitions a TRANSFER_PENDING listing into terminal SOLD state.
   */
  public markSold(): void {
    const nextState = this.state.markSold(this);
    this.transitionTo(nextState);
  }

  /**
   * Begins seller withdrawal on an ACTIVE listing, blocking concurrent buyer holds.
   *
   * @param userId - Requesting seller passenger ID
   */
  public startWithdrawal(userId: string): void {
    this.state.startWithdrawal(this, userId);
  }

  /**
   * Clears the withdrawing flag if operator lock release fails.
   */
  public cancelWithdrawal(): void {
    this.state.cancelWithdrawal(this);
  }

  /**
   * Completes withdrawal to terminal WITHDRAWN state after lock release is confirmed.
   *
   * @param lockReleased - Whether operator confirmed lock release
   */
  public withdraw(lockReleased = true): void {
    const nextState = this.state.withdraw(this, lockReleased);
    this.transitionTo(nextState);
  }

  /**
   * Expires an ACTIVE or HELD listing past its cutoff deadline.
   *
   * @param now - Server timestamp
   */
  public expire(now: Date): void {
    const nextState = this.state.expire(this, now);
    this.transitionTo(nextState);
  }

  /**
   * Filters available ACTIVE listings matching route and optional departure date.
   *
   * @param listings - Candidate Listing instances
   * @param origin - Origin city code (e.g., ISB)
   * @param destination - Destination city code (e.g., LHR)
   * @param date - Optional departure calendar date filter
   * @param now - Server timestamp used to exclude past-cutoff listings
   */
  public static findAvailable(
    listings: Listing[],
    origin: string,
    destination: string,
    date?: Date,
    now: Date = new Date()
  ): Listing[] {
    const normalizedOrigin = origin.trim().toUpperCase();
    const normalizedDestination = destination.trim().toUpperCase();

    return listings
      .filter((item) => {
        if (item.status !== 'ACTIVE' || item.withdrawing) {
          return false;
        }
        if (item.expiresAt.getTime() <= now.getTime()) {
          return false;
        }
        if (
          item.origin.toUpperCase() !== normalizedOrigin ||
          item.destination.toUpperCase() !== normalizedDestination
        ) {
          return false;
        }
        if (date && !isSameCalendarDay(item.departureAt, date)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.departureAt.getTime() - b.departureAt.getTime());
  }
}
