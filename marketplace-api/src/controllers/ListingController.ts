import crypto from 'node:crypto';
import { Listing as PrismaListing, PrismaClient } from '@prisma/client';
import { Mutex } from 'async-mutex';
import { Listing } from '../entities/Listing';
import {
  CutoffPassedException,
  ListingUnavailableException,
  NotFoundException,
  OperatorTransferException,
  ValidationException,
} from '../exceptions/MarketplaceExceptions';
import { OperatorGatewayFactory } from '../factories/OperatorGatewayFactory';
import {
  OperatorGateway,
  OperatorTicketInfo,
  OtpChallengeResponse,
} from '../gateways/OperatorGateway';
import { logger } from '../utils/logger';
import { ListingView, toListingEntity, toListingView } from '../utils/listingMapper';
import { PricingBreakdown, PricingCalculator } from '../utils/pricing';
import { NotificationService } from './NotificationService';

/**
 * Resolves an OperatorGateway instance for a given operatorId.
 */
export type GatewayResolver = (operatorId: string) => OperatorGateway;

/**
 * Quote response returned after successful OTP ownership verification.
 */
export interface VerificationQuoteResult {
  verified: boolean;
  ticket: OperatorTicketInfo;
  quote: PricingBreakdown & { stepSize: number };
}

const BLOCKING_LISTING_STATUSES = ['DRAFT', 'ACTIVE', 'HELD', 'TRANSFER_PENDING', 'SOLD'];

function inferOperatorFromReference(reference: string): string {
  const upper = reference.trim().toUpperCase();
  if (upper.startsWith('FM-')) {
    return 'OP-FM';
  }
  if (upper.startsWith('SW-')) {
    return 'OP-SW';
  }
  return 'OP-DW';
}

function parseReferenceOrQr(
  referenceOrQr: string,
  explicitOperatorId?: string
): { reference: string; operatorId: string; explicitOperator?: string } {
  const raw = typeof referenceOrQr === 'string' ? referenceOrQr.trim() : '';
  if (!raw) {
    throw new ValidationException('Booking reference or QR payload is required');
  }

  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { bookingRef?: string; operatorId?: string };
      if (!parsed.bookingRef || !parsed.bookingRef.trim()) {
        throw new ValidationException('QR payload is missing bookingRef');
      }
      const op = explicitOperatorId ?? parsed.operatorId ?? inferOperatorFromReference(parsed.bookingRef);
      return {
        reference: parsed.bookingRef.trim(),
        operatorId: op,
        explicitOperator: explicitOperatorId ?? parsed.operatorId,
      };
    } catch (error: unknown) {
      if (error instanceof ValidationException) {
        throw error;
      }
      throw new ValidationException('Invalid QR code payload');
    }
  }

  if (raw.includes(':')) {
    const [opPart, refPart] = raw.split(':', 2);
    if (!refPart || !refPart.trim()) {
      throw new ValidationException('Malformed QR booking reference');
    }
    const op = explicitOperatorId ?? opPart.trim();
    return {
      reference: refPart.trim(),
      operatorId: op,
      explicitOperator: op,
    };
  }

  return {
    reference: raw,
    operatorId: explicitOperatorId ?? inferOperatorFromReference(raw),
    explicitOperator: explicitOperatorId,
  };
}

/**
 * Coordinates UC1 seller workflows: OTP ownership verification, pricing quote,
 * operator ticket locking, listing publication, withdrawal, and cutoff expiration.
 */
export class ListingController {
  private readonly prisma: PrismaClient;
  private readonly notificationService: NotificationService;
  private readonly resolveGateway: GatewayResolver;
  private readonly listingMutex: Mutex;

  /**
   * @param prisma - Connected PrismaClient for marketplace.db
   * @param notificationService - Observer NotificationService for seller alerts
   * @param gatewayResolver - Optional gateway factory override for unit testing
   * @param sharedMutex - Optional shared Mutex coordinating checkout and withdrawal
   */
  constructor(
    prisma: PrismaClient,
    notificationService: NotificationService,
    gatewayResolver: GatewayResolver = (operatorId: string) =>
      OperatorGatewayFactory.create(operatorId),
    sharedMutex: Mutex = new Mutex()
  ) {
    this.prisma = prisma;
    this.notificationService = notificationService;
    this.resolveGateway = gatewayResolver;
    this.listingMutex = sharedMutex;
  }

  /**
   * Initiates UC1 by resolving the operator adapter and requesting an OTP challenge.
   */
  public async startListing(
    referenceOrQr: string,
    operatorId?: string
  ): Promise<OtpChallengeResponse> {
    const parsed = parseReferenceOrQr(referenceOrQr, operatorId);
    const gateway = this.resolveGateway(parsed.operatorId);
    const otpResult = await gateway.requestOTP(parsed.reference, parsed.explicitOperator);
    logger.info('Started listing OTP verification', {
      bookingRef: otpResult.bookingRef,
      challengeId: otpResult.challengeId,
    });
    return otpResult;
  }

  /**
   * Verifies the seller's OTP, checks operator eligibility and cutoff, and returns a live quote.
   */
  public async verifyOwner(
    challengeId: string,
    code: string,
    operatorId = 'OP-DW',
    now: Date = new Date()
  ): Promise<VerificationQuoteResult> {
    if (!challengeId || !code) {
      throw new ValidationException('challengeId and code are required');
    }

    const gateway = this.resolveGateway(operatorId);
    const verification = await gateway.verifyOTP(challengeId.trim(), code.trim());
    await this.assertTicketEligibleForListing(verification.ticket, now);

    const quote = PricingCalculator.calculate(verification.ticket.paidAmount);
    return {
      verified: true,
      ticket: verification.ticket,
      quote: {
        ...quote,
        stepSize: 50,
      },
    };
  }

  /**
   * Rechecks eligibility, locks the ticket at the operator, and publishes an ACTIVE listing.
   */
  public async publish(
    ticketId: string,
    sellerId: string,
    resalePrice: number,
    operatorId = 'OP-DW',
    now: Date = new Date()
  ): Promise<ListingView> {
    if (!ticketId || !sellerId) {
      throw new ValidationException('ticketId and sellerId are required');
    }

    return this.listingMutex.runExclusive(async () => {
      const gateway = this.resolveGateway(operatorId);
      const ticket = await gateway.getTicket(ticketId.trim());
      await this.assertTicketEligibleForListing(ticket, now);

      const pricing = PricingCalculator.calculate(ticket.paidAmount, resalePrice);
      const lock = await gateway.lockTicket(ticket.ticketId);
      const expiresAt = new Date(ticket.cutoffAt);
      const listingId = `LST-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

      const domainListing = new Listing({
        listingId,
        sellerId,
        ticketId: ticket.ticketId,
        operatorId: ticket.operatorId,
        origin: ticket.origin,
        destination: ticket.destination,
        departureAt: new Date(ticket.departureAt),
        seatNo: ticket.seatNo,
        originalPrice: pricing.originalPrice,
        resalePrice: pricing.resalePrice,
        platformFee: pricing.platformFee,
        sellerAmount: pricing.sellerAmount,
        expiresAt,
        status: 'DRAFT',
        lockId: lock.lockId,
      });

      try {
        domainListing.publish();
        const created = await this.prisma.listing.create({
          data: {
            listingId: domainListing.listingId,
            sellerId: domainListing.sellerId,
            ticketId: domainListing.ticketId,
            operatorId: domainListing.operatorId,
            origin: domainListing.origin,
            destination: domainListing.destination,
            departureAt: domainListing.departureAt,
            seatNo: domainListing.seatNo,
            originalPrice: domainListing.originalPrice,
            resalePrice: domainListing.resalePrice,
            platformFee: domainListing.platformFee,
            sellerAmount: domainListing.sellerAmount,
            expiresAt: domainListing.expiresAt,
            status: domainListing.status,
            lockId: domainListing.lockId,
          },
        });
        logger.info('Published ACTIVE resale listing', {
          listingId: created.listingId,
          ticketId: created.ticketId,
          sellerId: created.sellerId,
          resalePrice: created.resalePrice,
        });
        return toListingView(created, now);
      } catch (error: unknown) {
        await this.compensateReleaseLock(gateway, lock.lockId);
        throw error;
      }
    });
  }

  /**
   * Withdraws an ACTIVE listing owned by sellerId after confirming operator lock release.
   */
  public async withdraw(listingId: string, sellerId: string): Promise<ListingView> {
    const lockedListing = await this.listingMutex.runExclusive(async () => {
      const entity = await this.loadListingEntity(listingId);
      entity.startWithdrawal(sellerId);

      await this.prisma.listing.update({
        where: { listingId },
        data: { withdrawing: true },
      });
      return entity;
    });

    const gateway = this.resolveGateway(lockedListing.operatorId);
    try {
      await gateway.releaseLock(lockedListing.lockId);
    } catch (error: unknown) {
      const isTimeout = error instanceof OperatorTransferException && error.statusCode === 504;
      if (!isTimeout) {
        lockedListing.cancelWithdrawal();
        await this.prisma.listing.update({
          where: { listingId },
          data: { withdrawing: false },
        });
      }
      throw error;
    }

    lockedListing.withdraw(true);
    const updated = await this.prisma.listing.update({
      where: { listingId },
      data: { status: lockedListing.status, withdrawing: false },
    });

    await this.emitListingAlert('WITHDRAWN', updated);

    return toListingView(updated);
  }

  /**
   * Expires an unsold listing past its cutoff, releases its operator lock, and notifies the seller.
   */
  public async expire(listingId: string, now: Date = new Date()): Promise<ListingView> {
    return this.listingMutex.runExclusive(async () => {
      const entity = await this.loadListingEntity(listingId);
      entity.expire(now);

      if (entity.lockId) {
        const gateway = this.resolveGateway(entity.operatorId);
        await this.releaseLockForExpiry(gateway, entity.lockId);
      }

      const updated = await this.prisma.listing.update({
        where: { listingId },
        data: {
          status: entity.status,
          heldByBuyerId: null,
          holdExpiresAt: null,
        },
      });

      await this.emitListingAlert('EXPIRED', updated);

      return toListingView(updated, now);
    });
  }

  /**
   * Lists all listings created by a seller ordered newest-first.
   */
  public async listForSeller(sellerId: string, now: Date = new Date()): Promise<ListingView[]> {
    const records = await this.prisma.listing.findMany({
      where: { sellerId },
      orderBy: { createdAt: 'desc' },
    });
    return records.map((row) => toListingView(row, now));
  }

  private async assertTicketEligibleForListing(
    ticket: OperatorTicketInfo,
    now: Date
  ): Promise<void> {
    if (now.getTime() >= new Date(ticket.cutoffAt).getTime()) {
      throw new CutoffPassedException(`Departure cutoff has passed for ${ticket.bookingRef}`);
    }
    if (!ticket.isResaleEligible || ticket.status !== 'CONFIRMED') {
      throw new ListingUnavailableException(
        `Ticket ${ticket.bookingRef} is not eligible for resale`
      );
    }
    const existing = await this.prisma.listing.findFirst({
      where: {
        ticketId: ticket.ticketId,
        status: { in: BLOCKING_LISTING_STATUSES },
      },
    });
    if (existing) {
      throw new ListingUnavailableException(
        `Ticket ${ticket.bookingRef} already has an active or sold listing`
      );
    }
  }

  private async loadListingEntity(listingId: string): Promise<Listing> {
    const record = await this.prisma.listing.findUnique({ where: { listingId } });
    if (!record) {
      throw new NotFoundException(`Listing ${listingId} not found`);
    }
    return toListingEntity(record);
  }

  private async emitListingAlert(
    type: 'WITHDRAWN' | 'EXPIRED',
    listing: PrismaListing
  ): Promise<void> {
    await this.notificationService.emitListingEvent({
      type,
      listingId: listing.listingId,
      sellerId: listing.sellerId,
      routeLabel: `${listing.origin} -> ${listing.destination}`,
    });
  }

  private async compensateReleaseLock(gateway: OperatorGateway, lockId: string): Promise<void> {
    try {
      await gateway.releaseLock(lockId);
    } catch (releaseError: unknown) {
      logger.error('Failed to release operator lock after publish rollback', {
        lockId,
        error: releaseError instanceof Error ? releaseError.message : String(releaseError),
      });
    }
  }

  private async releaseLockForExpiry(gateway: OperatorGateway, lockId: string): Promise<void> {
    try {
      await gateway.releaseLock(lockId);
    } catch (error: unknown) {
      if (error instanceof OperatorTransferException && error.statusCode === 504) {
        throw error;
      }
      logger.warn('Operator lock already released or unavailable during expiry', {
        lockId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
