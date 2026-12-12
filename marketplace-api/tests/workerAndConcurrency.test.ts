import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Express } from 'express';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { Mutex } from 'async-mutex';
import { createMarketplaceApp } from '../src/app';
import { ExpiryReconciliationWorker } from '../src/controllers/ExpiryReconciliationWorker';
import { ListingController } from '../src/controllers/ListingController';
import { NotificationService } from '../src/controllers/NotificationService';
import { PurchaseController } from '../src/controllers/PurchaseController';
import { createPrismaClient } from '../src/db/prisma';
import {
  InvalidResaleStateException,
  ListingUnavailableException,
  OperatorTransferException,
} from '../src/exceptions/MarketplaceExceptions';
import {
  BuyerTransferDetails,
  OperatorGateway,
  OperatorTicketInfo,
  OtpChallengeResponse,
  TransferResult,
} from '../src/gateways/OperatorGateway';
import { resetAndSeedMarketplaceDatabase } from '../prisma/seedData';

const TEST_DB_PATH = path.resolve(__dirname, '../prisma/test-worker.db');
const TEST_DB_URL = `file:${TEST_DB_PATH}`;

class WorkerMockOperatorGateway extends OperatorGateway {
  public tickets = new Map<string, OperatorTicketInfo>();
  public transferMode: 'CONFIRMED' | 'REJECT' | 'TIMEOUT_ONCE' = 'CONFIRMED';
  public recoverMode: 'CONFIRMED' | 'REJECT' | 'TIMEOUT' = 'CONFIRMED';
  public releaseDelayMs = 0;
  public releaseCalls: string[] = [];

  public seedTicket(overrides: Partial<OperatorTicketInfo> = {}): OperatorTicketInfo {
    const departureAt = new Date(Date.now() + 6 * 3600_000);
    const cutoffAt = new Date(departureAt.getTime() - 15 * 60_000);
    const ticket: OperatorTicketInfo = {
      ticketId: 'TKT-DW-1001',
      bookingRef: 'DW-1001',
      operatorId: 'OP-DW',
      operatorName: 'Daewoo Express',
      cutoffMinutes: 15,
      tripId: 'TRP-DW-1001',
      origin: 'ISB',
      destination: 'LHR',
      departureAt: departureAt.toISOString(),
      cutoffAt: cutoffAt.toISOString(),
      passengerName: 'Ali Hassan',
      registeredMobile: '0300-1112233',
      cnic: '61101-1111111-1',
      seatNo: '12A',
      paidAmount: 2000,
      boardingToken: 'QR-ORIG-DW-1001',
      status: 'CONFIRMED',
      lockId: null,
      isResaleEligible: true,
      isResellable: true,
      ...overrides,
    };
    this.tickets.set(ticket.ticketId, ticket);
    return ticket;
  }

  public async requestOTP(reference: string): Promise<OtpChallengeResponse> {
    const ticket = [...this.tickets.values()].find((t) => t.bookingRef === reference) ?? this.seedTicket();
    return {
      challengeId: `OTP-${ticket.bookingRef}`,
      ticketId: ticket.ticketId,
      bookingRef: ticket.bookingRef,
      registeredMobile: ticket.registeredMobile,
      maskedMobile: '0300-***2233',
      simulatedSmsOtp: '654321',
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    };
  }

  public async verifyOTP(): Promise<{ verified: boolean; ticket: OperatorTicketInfo }> {
    const ticket = this.tickets.get('TKT-DW-1001') ?? this.seedTicket();
    return { verified: true, ticket };
  }

  public async getTicket(ticketId: string): Promise<OperatorTicketInfo> {
    return this.tickets.get(ticketId) ?? this.seedTicket({ ticketId });
  }

  public async lockTicket(
    ticketId: string
  ): Promise<{ lockId: string; ticketId: string; status: string }> {
    const ticket = await this.getTicket(ticketId);
    const lockId = `LOCK-${ticket.bookingRef}`;
    ticket.status = 'LOCKED';
    ticket.lockId = lockId;
    return { lockId, ticketId, status: 'LOCKED' };
  }

  public async releaseLock(
    lockId: string
  ): Promise<{ released: boolean; ticketId: string; status: string }> {
    if (this.releaseDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.releaseDelayMs));
    }
    this.releaseCalls.push(lockId);
    const ticket = [...this.tickets.values()].find((t) => t.lockId === lockId);
    if (ticket) {
      ticket.status = 'CONFIRMED';
      ticket.lockId = null;
    }
    return { released: true, ticketId: ticket?.ticketId ?? 'TKT-DW-1001', status: 'CONFIRMED' };
  }

  public async transfer(
    lockId: string,
    buyerDetails: BuyerTransferDetails,
    orderId: string
  ): Promise<TransferResult> {
    if (this.transferMode === 'REJECT') {
      throw new OperatorTransferException('Operator rejected passenger transfer', 422);
    }
    const orig = [...this.tickets.values()].find((t) => t.lockId === lockId) ?? this.seedTicket();
    orig.status = 'TRANSFERRED';
    orig.lockId = null;

    const replacement: OperatorTicketInfo = {
      ...orig,
      ticketId: `TKT-REP-${orderId}`,
      bookingRef: `${orig.bookingRef}-R1`,
      passengerName: buyerDetails.name,
      registeredMobile: buyerDetails.mobile,
      cnic: buyerDetails.cnic,
      boardingToken: `QR-NEW-${orderId}`,
      status: 'CONFIRMED',
      lockId: null,
      isResaleEligible: false,
      isResellable: false,
    };
    this.tickets.set(replacement.ticketId, replacement);

    if (this.transferMode === 'TIMEOUT_ONCE') {
      this.transferMode = 'CONFIRMED';
      throw new OperatorTransferException('Simulated 504 timeout after swap', 504);
    }

    return { status: 'CONFIRMED', replacementTicket: replacement };
  }

  public async getTransfer(orderId: string): Promise<TransferResult> {
    if (this.recoverMode === 'TIMEOUT') {
      throw new OperatorTransferException('Still waiting on operator', 504);
    }
    if (this.recoverMode === 'REJECT') {
      throw new OperatorTransferException('Operator rejected transfer', 422);
    }
    const replacement = this.tickets.get(`TKT-REP-${orderId}`);
    if (!replacement) {
      throw new OperatorTransferException('Transfer not found', 422);
    }
    return { status: 'CONFIRMED', replacementTicket: replacement };
  }
}

let prisma: PrismaClient;
let gateway: WorkerMockOperatorGateway;
let sharedMutex: Mutex;
let notificationService: NotificationService;
let listingController: ListingController;
let purchaseController: PurchaseController;
let worker: ExpiryReconciliationWorker;
let app: Express;

beforeAll(async () => {
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }
  const prismaEntry = require.resolve('prisma/build/index.js');
  execFileSync(
    process.execPath,
    [prismaEntry, 'db', 'push', '--skip-generate', '--accept-data-loss'],
    {
      cwd: path.resolve(__dirname, '..'),
      env: { ...process.env, DATABASE_URL: TEST_DB_URL },
      stdio: 'pipe',
    }
  );
  prisma = createPrismaClient(TEST_DB_URL);
  await prisma.$connect();
}, 20000);

beforeEach(async () => {
  await resetAndSeedMarketplaceDatabase(prisma);
  gateway = new WorkerMockOperatorGateway();
  gateway.seedTicket();
  sharedMutex = new Mutex();
  notificationService = new NotificationService(prisma);
  const resolver = () => gateway;
  listingController = new ListingController(prisma, notificationService, resolver, sharedMutex);
  purchaseController = new PurchaseController(
    prisma,
    notificationService,
    resolver,
    undefined,
    sharedMutex
  );
  worker = new ExpiryReconciliationWorker(
    prisma,
    notificationService,
    listingController,
    purchaseController,
    resolver,
    sharedMutex
  );
  app = createMarketplaceApp(prisma, {
    notificationService,
    listingController,
    purchaseController,
    expiryWorker: worker,
    sharedMutex,
  });
});

afterEach(() => {
  worker.stop();
});

afterAll(async () => {
  await prisma.$disconnect();
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }
});

describe('ExpiryReconciliationWorker & Concurrency', () => {
  it('Hold Expiry: returns expired 120s hold to ACTIVE before cutoff, and EXPIRED + lock release after cutoff', async () => {
    const listing = await listingController.publish('TKT-DW-1001', 'P-001', 1800);
    const checkout = await purchaseController.checkout(
      listing.listingId,
      'P-002',
      { name: 'Bilal Ahmed', mobile: '0321-4445566', cnic: '61101-2222222-2' },
      'JAZZCASH'
    );

    // 125s later (still well before 5h45m cutoff) -> returns to ACTIVE, fails CREATED order
    const afterHold = new Date(Date.now() + 125_000);
    const releasedCount = await worker.releaseExpiredHolds(afterHold);
    expect(releasedCount).toBe(1);

    const activeRow = await prisma.listing.findUniqueOrThrow({
      where: { listingId: listing.listingId },
    });
    expect(activeRow.status).toBe('ACTIVE');
    expect(activeRow.heldByBuyerId).toBeNull();
    expect(gateway.releaseCalls).toHaveLength(0);

    const failedOrder = await prisma.resaleOrder.findUniqueOrThrow({
      where: { orderId: checkout.order.orderId },
    });
    expect(failedOrder.status).toBe('FAILED');

    // Reserve again, then advance past cutoff -> EXPIRED + operator lock released
    await purchaseController.checkout(
      listing.listingId,
      'P-003',
      { name: 'Ayesha Khan', mobile: '0333-7778899', cnic: '61101-3333333-3' },
      'JAZZCASH'
    );
    const afterCutoff = new Date(new Date(listing.expiresAt).getTime() + 5_000);
    const expiredCount = await worker.releaseExpiredHolds(afterCutoff);
    expect(expiredCount).toBe(1);

    const expiredRow = await prisma.listing.findUniqueOrThrow({
      where: { listingId: listing.listingId },
    });
    expect(expiredRow.status).toBe('EXPIRED');
    expect(gateway.releaseCalls).toContain('LOCK-DW-1001');
  });

  it('Cutoff Expiry: expires ACTIVE listing past 15-minute cutoff, releases lock, and notifies seller', async () => {
    const listing = await listingController.publish('TKT-DW-1001', 'P-001', 1800);
    const afterCutoff = new Date(new Date(listing.expiresAt).getTime() + 1_000);

    const summary = await worker.runCycle(afterCutoff);
    expect(summary.skipped).toBe(false);
    expect(summary.expiredListings).toBe(1);

    const updated = await prisma.listing.findUniqueOrThrow({
      where: { listingId: listing.listingId },
    });
    expect(updated.status).toBe('EXPIRED');
    expect(gateway.releaseCalls).toContain('LOCK-DW-1001');

    const alerts = await notificationService.listForPassenger('P-001');
    expect(alerts.some((a) => a.title === 'Listing Expired')).toBe(true);
  });

  it('504 Reconciliation: recovers confirmed TRANSFER_PENDING to SOLD and reverses rejected transfers', async () => {
    // 1) Confirmed recovery via POST /api/demo/reconcile
    const listing1 = await listingController.publish('TKT-DW-1001', 'P-001', 1800);
    gateway.transferMode = 'TIMEOUT_ONCE';

    const checkout1 = await purchaseController.checkout(
      listing1.listingId,
      'P-002',
      { name: 'Bilal Ahmed', mobile: '0321-4445566', cnic: '61101-2222222-2' },
      'JAZZCASH'
    );
    const pendingRes = await purchaseController.complete(checkout1.order.orderId);
    expect(pendingRes.status).toBe('PENDING');

    // While still 504 on getTransfer, worker must NOT auto-unlock TRANSFER_PENDING
    gateway.recoverMode = 'TIMEOUT';
    const stillPendingCycle = await worker.runCycle();
    expect(stillPendingCycle.reconciledTransfers).toBe(0);
    const stillPendingListing = await prisma.listing.findUniqueOrThrow({
      where: { listingId: listing1.listingId },
    });
    expect(stillPendingListing.status).toBe('TRANSFER_PENDING');

    // Once operator returns CONFIRMED, demo/reconcile endpoint marks SOLD & credits payout
    gateway.recoverMode = 'CONFIRMED';
    const reconcileHttp = await request(app).post('/api/demo/reconcile');
    expect(reconcileHttp.status).toBe(200);
    expect(reconcileHttp.body.reconciledTransfers).toBe(1);

    const soldListing = await prisma.listing.findUniqueOrThrow({
      where: { listingId: listing1.listingId },
    });
    expect(soldListing.status).toBe('SOLD');
    expect(soldListing.payoutCredited).toBe(true);

    // 2) Rejected recovery reverses payment & releases listing back to ACTIVE
    gateway.seedTicket({ ticketId: 'TKT-FM-2002', bookingRef: 'FM-2002', operatorId: 'OP-FM' });
    const listing2 = await listingController.publish('TKT-FM-2002', 'P-001', 1800, 'OP-FM');
    gateway.transferMode = 'TIMEOUT_ONCE';
    const checkout2 = await purchaseController.checkout(
      listing2.listingId,
      'P-003',
      { name: 'Ayesha Khan', mobile: '0333-7778899', cnic: '61101-3333333-3' },
      'JAZZCASH'
    );
    await purchaseController.complete(checkout2.order.orderId);

    gateway.recoverMode = 'REJECT';
    const rejectedCount = await worker.reconcilePendingTransfers();
    expect(rejectedCount).toBe(1);

    const reversedPayment = await prisma.payment.findUniqueOrThrow({
      where: { orderId: checkout2.order.orderId },
    });
    const releasedListing = await prisma.listing.findUniqueOrThrow({
      where: { listingId: listing2.listingId },
    });
    expect(reversedPayment.status).toBe('REVERSED');
    expect(releasedListing.status).toBe('ACTIVE');
  });

  it('Concurrency: two simultaneous checkout() calls yield 1 HELD and 1 ListingUnavailableException (409)', async () => {
    const listing = await listingController.publish('TKT-DW-1001', 'P-001', 1800);

    const [resA, resB] = await Promise.allSettled([
      purchaseController.checkout(
        listing.listingId,
        'P-002',
        { name: 'Bilal Ahmed', mobile: '0321-4445566', cnic: '61101-2222222-2' },
        'JAZZCASH'
      ),
      purchaseController.checkout(
        listing.listingId,
        'P-003',
        { name: 'Ayesha Khan', mobile: '0333-7778899', cnic: '61101-3333333-3' },
        'JAZZCASH'
      ),
    ]);

    const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled');
    const rejected = [resA, resB].filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected'
    );

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ListingUnavailableException);
    expect((rejected[0].reason as ListingUnavailableException).statusCode).toBe(409);

    const persisted = await prisma.listing.findUniqueOrThrow({
      where: { listingId: listing.listingId },
    });
    expect(persisted.status).toBe('HELD');
  });

  it('Concurrency: simultaneous withdraw() and checkout() are mutually exclusive and never corrupt state', async () => {
    const listing = await listingController.publish('TKT-DW-1001', 'P-001', 1800);
    gateway.releaseDelayMs = 40;

    const [withdrawRes, checkoutRes] = await Promise.allSettled([
      listingController.withdraw(listing.listingId, 'P-001'),
      purchaseController.checkout(
        listing.listingId,
        'P-002',
        { name: 'Bilal Ahmed', mobile: '0321-4445566', cnic: '61101-2222222-2' },
        'JAZZCASH'
      ),
    ]);

    // Exactly one operation succeeds and the competing one fails cleanly with 409
    const outcomes = [withdrawRes.status, checkoutRes.status].sort((a, b) => a.localeCompare(b));
    expect(outcomes).toEqual(['fulfilled', 'rejected']);

    const finalListing = await prisma.listing.findUniqueOrThrow({
      where: { listingId: listing.listingId },
    });
    const orders = await prisma.resaleOrder.findMany({ where: { listingId: listing.listingId } });

    if (withdrawRes.status === 'fulfilled') {
      expect(finalListing.status).toBe('WITHDRAWN');
      expect(finalListing.withdrawing).toBe(false);
      expect(orders).toHaveLength(0);
      expect((checkoutRes as PromiseRejectedResult).reason).toBeInstanceOf(
        ListingUnavailableException
      );
    } else {
      expect(finalListing.status).toBe('HELD');
      expect(orders).toHaveLength(1);
      expect((withdrawRes as PromiseRejectedResult).reason).toBeInstanceOf(
        InvalidResaleStateException
      );
    }
  });

  it('Worker lifecycle: start/stop unreffed interval and skip overlapping cycles', async () => {
    worker.start(10_000);
    worker.start(10_000); // idempotent guard
    const [cycle1, cycle2] = await Promise.all([worker.runCycle(), worker.runCycle()]);
    expect([cycle1.skipped, cycle2.skipped].sort()).toEqual([false, true]);
    worker.stop();
  });
});
