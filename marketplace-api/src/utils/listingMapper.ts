import { Listing as PrismaListing } from '@prisma/client';
import { Listing } from '../entities/Listing';
import { ListingStatus } from '../entities/ListingStates';

/**
 * Serialized listing DTO returned by marketplace API endpoints with server-computed countdown.
 */
export interface ListingView {
  listingId: string;
  sellerId: string;
  ticketId: string;
  operatorId: string;
  origin: string;
  destination: string;
  departureAt: string;
  seatNo: string;
  originalPrice: number;
  resalePrice: number;
  platformFee: number;
  sellerAmount: number;
  expiresAt: string;
  status: ListingStatus;
  lockId: string | null;
  withdrawing: boolean;
  heldByBuyerId: string | null;
  holdExpiresAt: string | null;
  payoutCredited: boolean;
  remainingSeconds: number;
  holdRemainingSeconds: number;
}

/**
 * Hydrates a Listing domain entity from a Prisma Listing record.
 */
export function toListingEntity(record: PrismaListing): Listing {
  return new Listing({
    listingId: record.listingId,
    sellerId: record.sellerId,
    ticketId: record.ticketId,
    operatorId: record.operatorId,
    origin: record.origin,
    destination: record.destination,
    departureAt: record.departureAt,
    seatNo: record.seatNo,
    originalPrice: record.originalPrice,
    resalePrice: record.resalePrice,
    platformFee: record.platformFee,
    sellerAmount: record.sellerAmount,
    expiresAt: record.expiresAt,
    status: record.status as ListingStatus,
    lockId: record.lockId ?? '',
    withdrawing: record.withdrawing,
    heldByBuyerId: record.heldByBuyerId,
    holdExpiresAt: record.holdExpiresAt,
  });
}

/**
 * Converts a Prisma Listing row into a client-ready ListingView with server countdowns.
 */
export function toListingView(record: PrismaListing, now: Date = new Date()): ListingView {
  const remainingSeconds = Math.max(
    0,
    Math.floor((record.expiresAt.getTime() - now.getTime()) / 1000)
  );
  const holdRemainingSeconds = record.holdExpiresAt
    ? Math.max(0, Math.floor((record.holdExpiresAt.getTime() - now.getTime()) / 1000))
    : 0;

  return {
    listingId: record.listingId,
    sellerId: record.sellerId,
    ticketId: record.ticketId,
    operatorId: record.operatorId,
    origin: record.origin,
    destination: record.destination,
    departureAt: record.departureAt.toISOString(),
    seatNo: record.seatNo,
    originalPrice: record.originalPrice,
    resalePrice: record.resalePrice,
    platformFee: record.platformFee,
    sellerAmount: record.sellerAmount,
    expiresAt: record.expiresAt.toISOString(),
    status: record.status as ListingStatus,
    lockId: record.lockId,
    withdrawing: record.withdrawing,
    heldByBuyerId: record.heldByBuyerId,
    holdExpiresAt: record.holdExpiresAt ? record.holdExpiresAt.toISOString() : null,
    payoutCredited: record.payoutCredited,
    remainingSeconds,
    holdRemainingSeconds,
  };
}
