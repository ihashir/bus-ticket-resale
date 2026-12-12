import { PrismaClient } from '@prisma/client';
import { Mutex } from 'async-mutex';
import { OperatorGatewayFactory } from '../factories/OperatorGatewayFactory';
import { toListingEntity } from '../utils/listingMapper';
import { logger } from '../utils/logger';
import { GatewayResolver, ListingController } from './ListingController';
import { NotificationService } from './NotificationService';
import { PurchaseController } from './PurchaseController';

/**
 * Summary counts produced by one ExpiryReconciliationWorker cycle.
 */
export interface ReconciliationCycleResult {
  skipped: boolean;
  releasedHolds: number;
  expiredListings: number;
  reconciledTransfers: number;
}

/**
 * Periodic background worker handling hold expirations, departure cutoff expiration,
 * and idempotent reconciliation of TRANSFER_PENDING orders.
 */
export class ExpiryReconciliationWorker {
  private readonly prisma: PrismaClient;
  private readonly notificationService: NotificationService;
  private readonly listingController: ListingController;
  private readonly purchaseController: PurchaseController;
  private readonly resolveGateway: GatewayResolver;
  private readonly workerMutex: Mutex;
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;

  /**
   * @param prisma - Connected PrismaClient for marketplace.db
   * @param notificationService - Observer NotificationService for expiry alerts
   * @param listingController - Controller handling past-cutoff listing expiry
   * @param purchaseController - Controller handling TRANSFER_PENDING order recovery
   * @param gatewayResolver - Optional OperatorGateway resolver for unit testing
   * @param sharedMutex - Optional shared Mutex coordinating state mutations
   */
  constructor(
    prisma: PrismaClient,
    notificationService: NotificationService,
    listingController: ListingController,
    purchaseController: PurchaseController,
    gatewayResolver: GatewayResolver = (operatorId: string) =>
      OperatorGatewayFactory.create(operatorId),
    sharedMutex: Mutex = new Mutex()
  ) {
    this.prisma = prisma;
    this.notificationService = notificationService;
    this.listingController = listingController;
    this.purchaseController = purchaseController;
    this.resolveGateway = gatewayResolver;
    this.workerMutex = sharedMutex;
  }

  /**
   * Releases HELD reservations whose 120-second hold window has elapsed.
   * Transitions back to ACTIVE before cutoff, or EXPIRED after cutoff.
   */
  public async releaseExpiredHolds(now: Date = new Date()): Promise<number> {
    const expiredHolds = await this.prisma.listing.findMany({
      where: {
        status: 'HELD',
        holdExpiresAt: { lte: now },
      },
    });

    let releasedCount = 0;
    for (const candidate of expiredHolds) {
      const wasReleased = await this.releaseSingleExpiredHold(candidate.listingId, now);
      if (wasReleased) {
        releasedCount += 1;
      }
    }
    return releasedCount;
  }

  /**
   * Expires unsold ACTIVE and HELD listings once their departure cutoff has passed.
   */
  public async expirePastCutoffListings(now: Date = new Date()): Promise<number> {
    const pastCutoff = await this.prisma.listing.findMany({
      where: {
        status: { in: ['ACTIVE', 'HELD'] },
        expiresAt: { lte: now },
      },
    });

    let expiredCount = 0;
    for (const record of pastCutoff) {
      try {
        await this.failUncompletedOrders(record.listingId, 'Listing departure cutoff passed');
        await this.listingController.expire(record.listingId, now);
        expiredCount += 1;
      } catch (error: unknown) {
        logger.warn('Failed to expire past-cutoff listing in worker cycle', {
          listingId: record.listingId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return expiredCount;
  }

  /**
   * Reconciles TRANSFER_PENDING listings / PENDING orders via PurchaseController.recover().
   * Never auto-unlocks TRANSFER_PENDING listings without operator confirmation or rejection.
   */
  public async reconcilePendingTransfers(now: Date = new Date()): Promise<number> {
    const pendingOrders = await this.prisma.resaleOrder.findMany({
      where: {
        status: 'PENDING',
        listing: { status: 'TRANSFER_PENDING' },
      },
    });

    let reconciledCount = 0;
    for (const order of pendingOrders) {
      try {
        const result = await this.purchaseController.recover(order.orderId, now);
        if (result.status !== 'PENDING') {
          reconciledCount += 1;
        }
      } catch (error: unknown) {
        logger.warn('Failed to reconcile pending order in worker cycle', {
          orderId: order.orderId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return reconciledCount;
  }

  /**
   * Executes one full hold-release, cutoff-expiry, and transfer-reconciliation cycle.
   * Skips overlapping execution if a previous cycle is still active.
   */
  public async runCycle(now: Date = new Date()): Promise<ReconciliationCycleResult> {
    if (this.isRunning) {
      logger.warn('Skipping overlapping ExpiryReconciliationWorker cycle');
      return {
        skipped: true,
        releasedHolds: 0,
        expiredListings: 0,
        reconciledTransfers: 0,
      };
    }

    this.isRunning = true;
    try {
      const releasedHolds = await this.releaseExpiredHolds(now);
      const expiredListings = await this.expirePastCutoffListings(now);
      const reconciledTransfers = await this.reconcilePendingTransfers(now);

      const summary: ReconciliationCycleResult = {
        skipped: false,
        releasedHolds,
        expiredListings,
        reconciledTransfers,
      };
      logger.info('Completed expiry and reconciliation cycle', summary);
      return summary;
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Starts the background interval timer (default 10s), unreffed so tests/shutdown never hang.
   */
  public start(intervalMs = 10_000): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      this.runCycle().catch((error: unknown) => {
        logger.error('ExpiryReconciliationWorker cycle threw unexpected error', {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }, intervalMs);
    this.timer.unref();
    logger.info('Started ExpiryReconciliationWorker', { intervalMs });
  }

  /**
   * Stops the background interval timer cleanly.
   */
  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info('Stopped ExpiryReconciliationWorker');
    }
  }

  private async releaseSingleExpiredHold(listingId: string, now: Date): Promise<boolean> {
    return this.workerMutex.runExclusive(async () => {
      const record = await this.prisma.listing.findUnique({ where: { listingId } });
      if (!record || record.status !== 'HELD' || !record.holdExpiresAt) {
        return false;
      }
      if (record.holdExpiresAt.getTime() > now.getTime()) {
        return false;
      }

      const entity = toListingEntity(record);
      entity.releaseOrExpire(now);

      if (entity.status === 'EXPIRED' && entity.lockId) {
        await this.tryReleaseLock(entity.operatorId, entity.lockId);
      }

      await this.prisma.listing.update({
        where: { listingId },
        data: {
          status: entity.status,
          heldByBuyerId: null,
          holdExpiresAt: null,
        },
      });

      await this.failUncompletedOrders(listingId, 'Reservation hold expired');

      if (entity.status === 'EXPIRED') {
        await this.notificationService.emitListingEvent({
          type: 'EXPIRED',
          listingId: record.listingId,
          sellerId: record.sellerId,
          routeLabel: `${record.origin} -> ${record.destination}`,
        });
      }

      return true;
    });
  }

  private async failUncompletedOrders(listingId: string, reason: string): Promise<void> {
    const createdOrders = await this.prisma.resaleOrder.findMany({
      where: { listingId, status: 'CREATED' },
    });
    for (const order of createdOrders) {
      await this.prisma.$transaction([
        this.prisma.resaleOrder.update({
          where: { orderId: order.orderId },
          data: { status: 'FAILED', failureReason: reason },
        }),
        this.prisma.payment.updateMany({
          where: { orderId: order.orderId, status: 'INITIATED' },
          data: { status: 'FAILED' },
        }),
      ]);
    }
  }

  private async tryReleaseLock(operatorId: string, lockId: string): Promise<void> {
    try {
      const gateway = this.resolveGateway(operatorId);
      await gateway.releaseLock(lockId);
    } catch (error: unknown) {
      logger.warn('Could not release operator lock for expired hold', {
        lockId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
