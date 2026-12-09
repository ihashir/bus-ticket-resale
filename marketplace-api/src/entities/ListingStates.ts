import {
  CutoffPassedException,
  InvalidPriceException,
  InvalidResaleStateException,
  ListingUnavailableException,
} from '../exceptions/MarketplaceExceptions';
import { PricingCalculator } from '../utils/pricing';

/**
 * Valid lifecycle states of a Marketplace Listing.
 */
export type ListingStatus =
  | 'DRAFT'
  | 'ACTIVE'
  | 'HELD'
  | 'TRANSFER_PENDING'
  | 'SOLD'
  | 'WITHDRAWN'
  | 'EXPIRED';

/**
 * Mutable listing context operated on by concrete ListingState implementations.
 */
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

const HOLD_DURATION_MS = 120 * 1000;

/**
 * State pattern interface defining lifecycle operations on a Listing.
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
 * Base state rejecting unsupported transitions with InvalidResaleStateException.
 */
abstract class BaseListingState implements ListingState {
  public abstract readonly status: ListingStatus;

  public publish(_listing: ListingContext): ListingState {
    throw new InvalidResaleStateException(`Cannot publish listing from state ${this.status}`);
  }

  public reserve(_listing: ListingContext, _buyerId: string, _now: Date): ListingState {
    throw new InvalidResaleStateException(`Cannot reserve listing from state ${this.status}`);
  }

  public releaseOrExpire(_listing: ListingContext, _now: Date): ListingState {
    throw new InvalidResaleStateException(`Cannot release listing from state ${this.status}`);
  }

  public markPending(_listing: ListingContext): ListingState {
    throw new InvalidResaleStateException(`Cannot mark listing pending from state ${this.status}`);
  }

  public markSold(_listing: ListingContext): ListingState {
    throw new InvalidResaleStateException(`Cannot mark listing sold from state ${this.status}`);
  }

  public startWithdrawal(_listing: ListingContext, _userId: string): void {
    throw new InvalidResaleStateException(`Cannot start withdrawal from state ${this.status}`);
  }

  public cancelWithdrawal(_listing: ListingContext): void {
    throw new InvalidResaleStateException(`Cannot cancel withdrawal from state ${this.status}`);
  }

  public withdraw(_listing: ListingContext, _lockReleased: boolean): ListingState {
    throw new InvalidResaleStateException(`Cannot withdraw listing from state ${this.status}`);
  }

  public expire(_listing: ListingContext, _now: Date): ListingState {
    throw new InvalidResaleStateException(`Cannot expire listing from state ${this.status}`);
  }
}

/**
 * Initial DRAFT state prior to operator lock and marketplace publication.
 */
export class DraftState extends BaseListingState {
  public readonly status: ListingStatus = 'DRAFT';

  /**
   * Transitions DRAFT -> ACTIVE after verifying lock and pricing invariants.
   */
  public override publish(listing: ListingContext): ListingState {
    // precondition: lockId must be present from operator lockTicket()
    if (!listing.lockId || listing.lockId.trim().length === 0) {
      throw new InvalidResaleStateException('Cannot publish listing without an operator lockId');
    }

    // precondition: resale price must satisfy 50% floor, 90% cap, and Rs 50 steps
    const breakdown = PricingCalculator.calculate(listing.originalPrice, listing.resalePrice);

    // invariant: sellerAmount === resalePrice - platformFee && sellerAmount > 0
    if (
      listing.platformFee !== breakdown.platformFee ||
      listing.sellerAmount !== listing.resalePrice - listing.platformFee ||
      listing.sellerAmount <= 0
    ) {
      throw new InvalidPriceException('Listing payout invariant failed during publish');
    }

    return new ActiveState();
  }
}

/**
 * Published ACTIVE state visible to buyers in marketplace search.
 */
export class ActiveState extends BaseListingState {
  public readonly status: ListingStatus = 'ACTIVE';

  /**
   * Atomically transitions ACTIVE -> HELD for a buyer up to 120s (capped by cutoff).
   */
  public override reserve(listing: ListingContext, buyerId: string, now: Date): ListingState {
    // precondition: withdrawal must not be in progress (mutual exclusion)
    if (listing.withdrawing) {
      throw new ListingUnavailableException('Listing is currently being withdrawn by the seller');
    }
    // precondition: buyer cannot purchase their own listing
    if (!buyerId || buyerId === listing.sellerId) {
      throw new InvalidResaleStateException('Seller cannot reserve or purchase their own listing');
    }
    // precondition: current time must be strictly before cutoff expiry
    if (now.getTime() >= listing.expiresAt.getTime()) {
      throw new CutoffPassedException('Listing cutoff deadline has already passed');
    }

    const maxHoldTime = now.getTime() + HOLD_DURATION_MS;
    const cappedHoldTime = Math.min(maxHoldTime, listing.expiresAt.getTime());
    listing.heldByBuyerId = buyerId;
    listing.holdExpiresAt = new Date(cappedHoldTime);

    // postcondition: holdExpiresAt must never exceed listing expiresAt
    if (listing.holdExpiresAt.getTime() > listing.expiresAt.getTime()) {
      throw new InvalidResaleStateException('Hold expiry postcondition exceeded listing cutoff');
    }

    return new HeldState();
  }

  /**
   * Sets withdrawing = true on an ACTIVE listing owned by userId.
   */
  public override startWithdrawal(listing: ListingContext, userId: string): void {
    // precondition: only the listing owner can initiate withdrawal
    if (userId !== listing.sellerId) {
      throw new InvalidResaleStateException('Only the listing seller can withdraw this listing');
    }
    if (listing.withdrawing) {
      throw new InvalidResaleStateException('Listing withdrawal is already in progress');
    }
    listing.withdrawing = true;
  }

  /**
   * Clears withdrawing flag if operator lock release fails.
   */
  public override cancelWithdrawal(listing: ListingContext): void {
    listing.withdrawing = false;
  }

  /**
   * Transitions ACTIVE -> WITHDRAWN after operator lock release is confirmed.
   */
  public override withdraw(listing: ListingContext, lockReleased: boolean): ListingState {
    // precondition: withdrawal must have started and operator lock release must be confirmed
    if (!listing.withdrawing) {
      throw new InvalidResaleStateException('Withdrawal must be started before confirming');
    }
    if (!lockReleased) {
      throw new InvalidResaleStateException('Operator lock release must succeed before withdrawing');
    }

    // postcondition: withdrawing flag cleared on transition to terminal WITHDRAWN
    listing.withdrawing = false;
    return new WithdrawnState();
  }

  /**
   * Transitions ACTIVE -> EXPIRED when departure cutoff has passed.
   */
  public override expire(listing: ListingContext, now: Date): ListingState {
    // precondition: current time must be at or past listing expiresAt
    if (now.getTime() < listing.expiresAt.getTime()) {
      throw new InvalidResaleStateException('Cannot expire listing before its cutoff deadline');
    }
    return new ExpiredState();
  }
}

function releaseHoldOrExpireState(listing: ListingContext, now: Date): ListingState {
  listing.heldByBuyerId = null;
  listing.holdExpiresAt = null;
  if (now.getTime() >= listing.expiresAt.getTime()) {
    return new ExpiredState();
  }
  return new ActiveState();
}

/**
 * Temporarily HELD state during buyer checkout (max 120 seconds).
 */
export class HeldState extends BaseListingState {
  public readonly status: ListingStatus = 'HELD';

  /**
   * Releases an expired or failed hold back to ACTIVE, or EXPIRED if past cutoff.
   */
  public override releaseOrExpire(listing: ListingContext, now: Date): ListingState {
    return releaseHoldOrExpireState(listing, now);
  }

  /**
   * Transitions HELD -> TRANSFER_PENDING once buyer payment succeeds.
   */
  public override markPending(_listing: ListingContext): ListingState {
    return new TransferPendingState();
  }

  /**
   * Expires a HELD listing when cutoff has passed.
   */
  public override expire(listing: ListingContext, now: Date): ListingState {
    if (now.getTime() < listing.expiresAt.getTime()) {
      throw new InvalidResaleStateException('Cannot expire held listing before its cutoff deadline');
    }
    listing.heldByBuyerId = null;
    listing.holdExpiresAt = null;
    return new ExpiredState();
  }
}

/**
 * TRANSFER_PENDING state while operator seat swap is in flight or reconciling.
 */
export class TransferPendingState extends BaseListingState {
  public readonly status: ListingStatus = 'TRANSFER_PENDING';

  /**
   * Transitions TRANSFER_PENDING -> SOLD after operator transfer confirmation.
   */
  public override markSold(_listing: ListingContext): ListingState {
    return new SoldState();
  }

  /**
   * Releases listing after confirmed operator rejection + payment reversal.
   */
  public override releaseOrExpire(listing: ListingContext, now: Date): ListingState {
    return releaseHoldOrExpireState(listing, now);
  }
}

/**
 * Terminal SOLD state after successful ticket transfer and buyer issuance.
 */
export class SoldState extends BaseListingState {
  public readonly status: ListingStatus = 'SOLD';
}

/**
 * Terminal WITHDRAWN state after seller withdraws and operator lock is released.
 */
export class WithdrawnState extends BaseListingState {
  public readonly status: ListingStatus = 'WITHDRAWN';
}

/**
 * Terminal EXPIRED state after departure cutoff passes without a sale.
 */
export class ExpiredState extends BaseListingState {
  public readonly status: ListingStatus = 'EXPIRED';
}

const STATE_MAP: Record<ListingStatus, () => ListingState> = {
  DRAFT: () => new DraftState(),
  ACTIVE: () => new ActiveState(),
  HELD: () => new HeldState(),
  TRANSFER_PENDING: () => new TransferPendingState(),
  SOLD: () => new SoldState(),
  WITHDRAWN: () => new WithdrawnState(),
  EXPIRED: () => new ExpiredState(),
};

/**
 * Maps a persisted ListingStatus string to its corresponding State pattern instance.
 *
 * @param status - Persisted listing status
 * @returns Concrete ListingState object
 */
export function stateFromStatus(status: ListingStatus): ListingState {
  const factory = STATE_MAP[status];
  if (!factory) {
    throw new InvalidResaleStateException(`Unknown listing status: ${String(status)}`);
  }
  return factory();
}
