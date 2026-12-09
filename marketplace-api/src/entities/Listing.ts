import { ListingContext, ListingStatus } from './ListingStates';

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

/**
 * Domain entity representing a resale ticket listing backed by a 7-state machine.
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
  }

  /**
   * Publishes a DRAFT listing to ACTIVE after validating pricing and lock preconditions.
   */
  public publish(): void {
    throw new Error('Not implemented');
  }

  /**
   * Atomically reserves an ACTIVE listing for a buyer up to 120s (capped by expiresAt).
   */
  public reserve(_buyerId: string, _now: Date): void {
    throw new Error('Not implemented');
  }

  /**
   * Releases a HELD or TRANSFER_PENDING listing back to ACTIVE or EXPIRED depending on cutoff.
   */
  public releaseOrExpire(_now: Date): void {
    throw new Error('Not implemented');
  }

  /**
   * Transitions a HELD listing into TRANSFER_PENDING once payment succeeds.
   */
  public markPending(): void {
    throw new Error('Not implemented');
  }

  /**
   * Transitions a TRANSFER_PENDING listing into terminal SOLD state.
   */
  public markSold(): void {
    throw new Error('Not implemented');
  }

  /**
   * Begins seller withdrawal on an ACTIVE listing, blocking concurrent buyer holds.
   */
  public startWithdrawal(_userId: string): void {
    throw new Error('Not implemented');
  }

  /**
   * Cancels an in-progress withdrawal if operator lock release fails.
   */
  public cancelWithdrawal(): void {
    throw new Error('Not implemented');
  }

  /**
   * Completes withdrawal to terminal WITHDRAWN state after lock release is confirmed.
   */
  public withdraw(_lockReleased = true): void {
    throw new Error('Not implemented');
  }

  /**
   * Expires an ACTIVE or HELD listing past its cutoff deadline.
   */
  public expire(_now: Date): void {
    throw new Error('Not implemented');
  }

  /**
   * Filters available ACTIVE listings matching route and optional departure date.
   */
  public static findAvailable(
    _listings: Listing[],
    _origin: string,
    _destination: string,
    _date?: Date,
    _now?: Date
  ): Listing[] {
    throw new Error('Not implemented');
  }
}
