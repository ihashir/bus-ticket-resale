export type ListingStatus =
  | 'DRAFT'
  | 'ACTIVE'
  | 'HELD'
  | 'TRANSFER_PENDING'
  | 'SOLD'
  | 'WITHDRAWN'
  | 'EXPIRED';

export interface ListingContext {
  status: ListingStatus;
  sellerId: string;
  lockId: string;
  withdrawing: boolean;
  heldByBuyerId: string | null;
  holdExpiresAt: Date | null;
  expiresAt: Date;
  originalPrice: number;
  resalePrice: number;
  platformFee: number;
  sellerAmount: number;
}

/**
 * State interface for the Listing 7-state machine.
 */
export interface ListingState {
  readonly status: ListingStatus;
  publish(listing: ListingContext): ListingState;
  reserve(listing: ListingContext, buyerId: string, now: Date): ListingState;
  releaseOrExpire(listing: ListingContext, now: Date): ListingState;
  markPending(listing: ListingContext): ListingState;
  markSold(listing: ListingContext): ListingState;
  startWithdrawal(listing: ListingContext, userId: string): void;
  cancelWithdrawal(listing: ListingContext): void;
  withdraw(listing: ListingContext, lockReleased: boolean): ListingState;
  expire(listing: ListingContext, now: Date): ListingState;
}

/**
 * Resolves a ListingStatus string into its corresponding ListingState instance.
 */
export function stateFromStatus(_status: ListingStatus): ListingState {
  throw new Error('Not implemented');
}
