import crypto from 'node:crypto';
import {
  Listing as PrismaListing,
  Payment as PrismaPayment,
  PrismaClient,
  ResaleOrder as PrismaOrder,
} from '@prisma/client';
import { Mutex } from 'async-mutex';
import { Listing } from '../entities/Listing';
import {
  InvalidResaleStateException,
  ListingUnavailableException,
  NotFoundException,
  OperatorTransferException,
  UnauthorizedException,
  ValidationException,
} from '../exceptions/MarketplaceExceptions';
import { OperatorGatewayFactory } from '../factories/OperatorGatewayFactory';
import { PaymentStrategyFactory } from '../factories/PaymentStrategyFactory';
import { OperatorGateway, OperatorTicketInfo } from '../gateways/OperatorGateway';
import { PaymentGateway, PaymentMethod } from '../gateways/PaymentGateway';
import { logger } from '../utils/logger';
import { ListingView, toListingEntity, toListingView } from '../utils/listingMapper';
import { InputValidators, ValidatedTravelerDetails } from '../validators/InputValidators';
import { GatewayResolver } from './ListingController';
import { NotificationService } from './NotificationService';

export interface SearchListingsFilters {
  origin?: string;
  destination?: string;
  date?: string;
}

export interface PurchaseResult {
  status: 'CREATED' | 'CONFIRMED' | 'FAILED' | 'PENDING';
  order: PrismaOrder;
  listing: ListingView;
  payment?: PrismaPayment | null;
  replacementTicket?: OperatorTicketInfo;
  message?: string;
}

type OrderWithRelations = PrismaOrder & {
  listing: PrismaListing;
  payment: PrismaPayment | null;
};

/**
 * Coordinates UC2 buyer workflows: searching active listings, atomic reservation holds,
 * wallet payment execution, operator transfer, reversal on failure, and 504 reconciliation.
 */
export class PurchaseController {
  private readonly prisma: PrismaClient;
  private readonly notificationService: NotificationService;
  private readonly resolveGateway: GatewayResolver;
  private readonly paymentGateway: PaymentGateway;
  private readonly purchaseMutex: Mutex;

  /**
   * @param prisma - Connected PrismaClient for marketplace.db
   * @param notificationService - Observer NotificationService for buyer/seller alerts
   * @param gatewayResolver - Optional OperatorGateway resolver for unit tests
   * @param paymentGateway - Optional PaymentGateway override for unit tests
   * @param sharedMutex - Optional shared Mutex coordinating checkout and withdrawal
   */
  constructor(
    prisma: PrismaClient,
    notificationService: NotificationService,
    gatewayResolver: GatewayResolver = (operatorId: string) =>
      OperatorGatewayFactory.create(operatorId),
    paymentGateway: PaymentGateway = new PaymentGateway(),
    sharedMutex: Mutex = new Mutex()
  ) {
    this.prisma = prisma;
    this.notificationService = notificationService;
    this.resolveGateway = gatewayResolver;
    this.paymentGateway = paymentGateway;
    this.purchaseMutex = sharedMutex;
  }

  /**
   * Searches ACTIVE, non-withdrawing listings before cutoff with optional route/date filters.
   */
  public async search(
    filters: SearchListingsFilters = {},
    now: Date = new Date()
  ): Promise<ListingView[]> {
    const origin = filters.origin?.trim().toUpperCase();
    const destination = filters.destination?.trim().toUpperCase();
    const parsedDate = filters.date ? new Date(filters.date) : undefined;
    if (parsedDate && Number.isNaN(parsedDate.getTime())) {
      throw new ValidationException('Invalid date filter');
    }

    const rows = await this.prisma.listing.findMany({
      where: {
        status: 'ACTIVE',
        withdrawing: false,
        expiresAt: { gt: now },
      },
      orderBy: { departureAt: 'asc' },
    });

    if (origin && destination) {
      const entityMap = new Map<string, PrismaListing>(rows.map((r) => [r.listingId, r]));
      const entities = rows.map(toListingEntity);
      const matching = Listing.findAvailable(entities, origin, destination, parsedDate, now);
      return matching.map((entity) => toListingView(entityMap.get(entity.listingId)!, now));
    }

    const filtered = rows.filter((row) => {
      if (origin && row.origin.toUpperCase() !== origin) {
        return false;
      }
      if (destination && row.destination.toUpperCase() !== destination) {
        return false;
      }
      if (parsedDate) {
        const a = row.departureAt;
        return (
          a.getUTCFullYear() === parsedDate.getUTCFullYear() &&
          a.getUTCMonth() === parsedDate.getUTCMonth() &&
          a.getUTCDate() === parsedDate.getUTCDate()
        );
      }
      return true;
    });

    return filtered.map((row) => toListingView(row, now));
  }

  /**
   * Validates traveler details, atomically reserves the listing, and creates a ResaleOrder.
   */
  public async checkout(
    listingId: string,
    buyerId: string,
    travelerDetails: ValidatedTravelerDetails,
    paymentMethod: PaymentMethod,
    now: Date = new Date()
  ): Promise<PurchaseResult> {
    const validated = InputValidators.validateTravelerDetails(travelerDetails);
    const strategy = PaymentStrategyFactory.create(paymentMethod);

    return this.purchaseMutex.runExclusive(async () => {
      return this.prisma.$transaction(async (tx) => {
        const record = await tx.listing.findUnique({ where: { listingId } });
        if (!record) {
          throw new NotFoundException(`Listing ${listingId} not found`);
        }
        if (record.status === 'HELD') {
          throw new ListingUnavailableException('Listing is currently held by another buyer');
        }

        const existingConfirmed = await tx.resaleOrder.findFirst({
          where: { listingId, status: 'CONFIRMED' },
        });
        if (existingConfirmed) {
          throw new ListingUnavailableException('Listing already has a confirmed order');
        }

        const entity = toListingEntity(record);
        entity.reserve(buyerId, now);

        const updatedListing = await tx.listing.update({
          where: { listingId },
          data: {
            status: entity.status,
            heldByBuyerId: entity.heldByBuyerId,
            holdExpiresAt: entity.holdExpiresAt,
          },
        });

        const orderId = `ORD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        const paymentId = `PAY-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

        const order = await tx.resaleOrder.create({
          data: {
            orderId,
            listingId: updatedListing.listingId,
            buyerId,
            travelerName: validated.name,
            travelerMobile: validated.mobile,
            travelerCnic: validated.cnic,
            total: updatedListing.resalePrice,
            sellerPayout: updatedListing.sellerAmount,
            status: 'CREATED',
          },
        });

        const payment = await tx.payment.create({
          data: {
            paymentId,
            orderId,
            method: strategy.method,
            amount: updatedListing.resalePrice,
            status: 'INITIATED',
          },
        });

        logger.info('Created resale order and hold', {
          orderId,
          listingId,
          buyerId,
          method: strategy.method,
        });

        return {
          status: 'CREATED',
          order,
          payment,
          listing: toListingView(updatedListing, now),
        };
      });
    });
  }

  /**
   * Charges the buyer via PaymentGateway and executes atomic operator passenger transfer.
   */
  public async complete(orderId: string, now: Date = new Date()): Promise<PurchaseResult> {
    const orderRecord = await this.loadOrderWithRelations(orderId);
    if (orderRecord.status !== 'CREATED') {
      throw new InvalidResaleStateException(
        `Order ${orderId} cannot be completed from status ${orderRecord.status}`
      );
    }

    const listingEntity = toListingEntity(orderRecord.listing);
    if (listingEntity.status !== 'HELD') {
      throw new InvalidResaleStateException(
        `Listing ${listingEntity.listingId} must be HELD to complete purchase`
      );
    }

    if (listingEntity.holdExpiresAt && now.getTime() > listingEntity.holdExpiresAt.getTime()) {
      const releasedListing = await this.releaseListingAfterFailure(listingEntity, now);
      const expiredOrder = await this.prisma.resaleOrder.update({
        where: { orderId },
        data: { status: 'FAILED', failureReason: 'Reservation hold expired' },
      });
      throw new ListingUnavailableException(
        `Reservation hold expired for order ${expiredOrder.orderId} (listing ${releasedListing.status})`
      );
    }

    const method = (orderRecord.payment?.method ?? 'JAZZCASH') as PaymentMethod;
    const chargeResult = await this.paymentGateway.charge(orderId, orderRecord.total, method);

    if (chargeResult.status === 'FAILED') {
      const payment = await this.prisma.payment.update({
        where: { orderId },
        data: { status: 'FAILED' },
      });
      const failedOrder = await this.prisma.resaleOrder.update({
        where: { orderId },
        data: {
          status: 'FAILED',
          failureReason: chargeResult.reason ?? 'Payment declined',
        },
      });
      const released = await this.releaseListingAfterFailure(listingEntity, now);
      return {
        status: 'FAILED',
        order: failedOrder,
        payment,
        listing: toListingView(released, now),
        message: failedOrder.failureReason ?? undefined,
      };
    }

    listingEntity.markPending();
    await this.prisma.$transaction([
      this.prisma.payment.update({ where: { orderId }, data: { status: 'PAID' } }),
      this.prisma.resaleOrder.update({ where: { orderId }, data: { status: 'PENDING' } }),
      this.prisma.listing.update({
        where: { listingId: listingEntity.listingId },
        data: { status: listingEntity.status },
      }),
    ]);

    const gateway = this.resolveGateway(listingEntity.operatorId);
    try {
      const transferResult = await gateway.transfer(
        listingEntity.lockId,
        {
          name: orderRecord.travelerName,
          mobile: orderRecord.travelerMobile,
          cnic: orderRecord.travelerCnic,
        },
        orderId
      );
      return this.finalizeConfirmedTransfer(orderRecord, listingEntity, transferResult.replacementTicket, now);
    } catch (error: unknown) {
      if (error instanceof OperatorTransferException && error.statusCode === 504) {
        logger.warn('Operator transfer timed out; keeping TRANSFER_PENDING for recovery', {
          orderId,
          listingId: listingEntity.listingId,
        });
        const pendingOrder = await this.prisma.resaleOrder.findUniqueOrThrow({ where: { orderId } });
        const pendingListing = await this.prisma.listing.findUniqueOrThrow({
          where: { listingId: listingEntity.listingId },
        });
        const payment = await this.prisma.payment.findUnique({ where: { orderId } });
        return {
          status: 'PENDING',
          order: pendingOrder,
          payment,
          listing: toListingView(pendingListing, now),
          message: 'Transfer pending operator confirmation',
        };
      }

      const reason = error instanceof Error ? error.message : 'Operator rejected transfer';
      return this.handleTransferRejection(orderRecord, listingEntity, method, reason, now);
    }
  }

  /**
   * Reconciles a TRANSFER_PENDING order by querying the operator's idempotent transfer status.
   */
  public async recover(orderId: string, now: Date = new Date()): Promise<PurchaseResult> {
    const orderRecord = await this.loadOrderWithRelations(orderId);
    if (orderRecord.status === 'CONFIRMED') {
      return {
        status: 'CONFIRMED',
        order: orderRecord,
        payment: orderRecord.payment,
        listing: toListingView(orderRecord.listing, now),
      };
    }

    const listingEntity = toListingEntity(orderRecord.listing);
    if (orderRecord.status !== 'PENDING' || listingEntity.status !== 'TRANSFER_PENDING') {
      throw new InvalidResaleStateException(
        `Order ${orderId} is not in TRANSFER_PENDING state`
      );
    }

    const gateway = this.resolveGateway(listingEntity.operatorId);
    try {
      const transferResult = await gateway.getTransfer(orderId);
      return this.finalizeConfirmedTransfer(orderRecord, listingEntity, transferResult.replacementTicket, now);
    } catch (error: unknown) {
      if (error instanceof OperatorTransferException && error.statusCode === 504) {
        logger.warn('Transfer recovery still pending due to operator timeout', { orderId });
        return {
          status: 'PENDING',
          order: orderRecord,
          payment: orderRecord.payment,
          listing: toListingView(orderRecord.listing, now),
          message: 'Transfer still pending operator confirmation',
        };
      }

      const method = (orderRecord.payment?.method ?? 'JAZZCASH') as PaymentMethod;
      const reason = error instanceof Error ? error.message : 'Operator transfer did not complete';
      return this.handleTransferRejection(orderRecord, listingEntity, method, reason, now);
    }
  }

  /**
   * Returns the confirmed replacement boarding pass and QR token for a completed order.
   */
  public async getTicket(
    orderId: string,
    requesterId?: string
  ): Promise<{
    orderId: string;
    replacementTicketId: string;
    replacementBoardingToken: string;
    ticket: OperatorTicketInfo;
  }> {
    const order = await this.loadOrderWithRelations(orderId);
    if (requesterId && order.buyerId !== requesterId) {
      throw new UnauthorizedException('Only the purchasing buyer can view this ticket');
    }
    if (order.status !== 'CONFIRMED' || !order.replacementTicketId || !order.replacementBoardingToken) {
      throw new InvalidResaleStateException(
        `Replacement ticket is not available for order ${orderId} in status ${order.status}`
      );
    }

    const gateway = this.resolveGateway(order.listing.operatorId);
    const ticket = await gateway.getTicket(order.replacementTicketId);
    return {
      orderId: order.orderId,
      replacementTicketId: order.replacementTicketId,
      replacementBoardingToken: order.replacementBoardingToken,
      ticket,
    };
  }

  /**
   * Lists all resale orders placed by a buyer ordered newest-first.
   */
  public async listOrdersForBuyer(buyerId: string) {
    return this.prisma.resaleOrder.findMany({
      where: { buyerId },
      include: { listing: true, payment: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async loadOrderWithRelations(orderId: string): Promise<OrderWithRelations> {
    const order = await this.prisma.resaleOrder.findUnique({
      where: { orderId },
      include: { listing: true, payment: true },
    });
    if (!order) {
      throw new NotFoundException(`ResaleOrder ${orderId} not found`);
    }
    return order;
  }

  private async finalizeConfirmedTransfer(
    orderRecord: OrderWithRelations,
    listingEntity: Listing,
    replacementTicket: OperatorTicketInfo,
    now: Date
  ): Promise<PurchaseResult> {
    listingEntity.markSold();

    const [updatedOrder, updatedListing] = await this.prisma.$transaction([
      this.prisma.resaleOrder.update({
        where: { orderId: orderRecord.orderId },
        data: {
          status: 'CONFIRMED',
          replacementTicketId: replacementTicket.ticketId,
          replacementBoardingToken: replacementTicket.boardingToken,
        },
      }),
      this.prisma.listing.update({
        where: { listingId: listingEntity.listingId },
        data: {
          status: listingEntity.status,
          payoutCredited: true,
        },
      }),
    ]);

    await this.notificationService.emitListingEvent({
      type: 'SOLD',
      listingId: updatedListing.listingId,
      sellerId: updatedListing.sellerId,
      buyerId: updatedOrder.buyerId,
      routeLabel: `${updatedListing.origin} -> ${updatedListing.destination}`,
      sellerAmount: updatedListing.sellerAmount,
    });

    const payment = await this.prisma.payment.findUnique({ where: { orderId: orderRecord.orderId } });
    return {
      status: 'CONFIRMED',
      order: updatedOrder,
      payment,
      listing: toListingView(updatedListing, now),
      replacementTicket,
    };
  }

  private async handleTransferRejection(
    orderRecord: OrderWithRelations,
    listingEntity: Listing,
    method: PaymentMethod,
    reason: string,
    now: Date
  ): Promise<PurchaseResult> {
    await this.paymentGateway.reverse(orderRecord.orderId, orderRecord.total, method);
    const payment = await this.prisma.payment.update({
      where: { orderId: orderRecord.orderId },
      data: { status: 'REVERSED' },
    });
    const failedOrder = await this.prisma.resaleOrder.update({
      where: { orderId: orderRecord.orderId },
      data: { status: 'FAILED', failureReason: reason },
    });

    const updatedListing = await this.releaseListingAfterFailure(listingEntity, now);
    return {
      status: 'FAILED',
      order: failedOrder,
      payment,
      listing: toListingView(updatedListing, now),
      message: reason,
    };
  }

  private async releaseListingAfterFailure(
    listingEntity: Listing,
    now: Date
  ): Promise<PrismaListing> {
    listingEntity.releaseOrExpire(now);
    const updated = await this.prisma.listing.update({
      where: { listingId: listingEntity.listingId },
      data: {
        status: listingEntity.status,
        heldByBuyerId: null,
        holdExpiresAt: null,
      },
    });

    if (listingEntity.status === 'EXPIRED') {
      if (listingEntity.lockId) {
        const gateway = this.resolveGateway(listingEntity.operatorId);
        await this.tryReleaseLock(gateway, listingEntity.lockId);
      }
      await this.notificationService.emitListingEvent({
        type: 'EXPIRED',
        listingId: updated.listingId,
        sellerId: updated.sellerId,
        routeLabel: `${updated.origin} -> ${updated.destination}`,
      });
    }

    return updated;
  }

  private async tryReleaseLock(gateway: OperatorGateway, lockId: string): Promise<void> {
    try {
      await gateway.releaseLock(lockId);
    } catch (error: unknown) {
      logger.warn('Could not release operator lock during listing expiry', {
        lockId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
