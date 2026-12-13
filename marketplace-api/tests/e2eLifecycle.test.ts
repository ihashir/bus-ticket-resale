import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { Server } from 'node:http';
import { AddressInfo } from 'node:net';
import path from 'node:path';
import express, { Express } from 'express';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { Mutex } from 'async-mutex';
import { createMarketplaceApp } from '../src/app';
import { ExpiryReconciliationWorker } from '../src/controllers/ExpiryReconciliationWorker';
import { ListingController } from '../src/controllers/ListingController';
import { NotificationService } from '../src/controllers/NotificationService';
import { PurchaseController } from '../src/controllers/PurchaseController';
import { createPrismaClient } from '../src/db/prisma';
import { OperatorGatewayFactory } from '../src/factories/OperatorGatewayFactory';
import { BuyerTransferDetails, OperatorTicketInfo } from '../src/gateways/OperatorGateway';
import { resetAndSeedMarketplaceDatabase } from '../prisma/seedData';

const TEST_DB_PATH = path.resolve(__dirname, '../prisma/test-e2e-lifecycle.db');
const TEST_DB_URL = `file:${TEST_DB_PATH}`;

interface StubState {
  tickets: Map<string, OperatorTicketInfo>;
  transfers: Map<string, OperatorTicketInfo>;
  timeoutOnceTicketIds: Set<string>;
}

function makeSeedTicket(
  ticketId: string,
  bookingRef: string,
  origin: string,
  destination: string,
  seatNo: string,
  paidAmount: number
): OperatorTicketInfo {
  const departureAt = new Date(Date.now() + 6 * 3600_000);
  const cutoffAt = new Date(departureAt.getTime() - 15 * 60_000);
  return {
    ticketId,
    bookingRef,
    operatorId: 'OP-DW',
    operatorName: 'Daewoo Express',
    cutoffMinutes: 15,
    tripId: `TRP-${bookingRef}`,
    origin,
    destination,
    departureAt: departureAt.toISOString(),
    cutoffAt: cutoffAt.toISOString(),
    passengerName: 'Ali Hassan',
    registeredMobile: '0300-1112233',
    cnic: '61101-1111111-1',
    seatNo,
    paidAmount,
    boardingToken: `QR-ORIG-${bookingRef}`,
    status: 'CONFIRMED',
    lockId: null,
    isResaleEligible: true,
    isResellable: true,
  };
}

function createOperatorStubApp(state: StubState): Express {
  const stub = express();
  stub.use(express.json());

  stub.post('/api/otp/request', (req, res) => {
    const body = req.body as { reference?: string };
    const found = [...state.tickets.values()].find(
      (t) => t.bookingRef === body.reference || t.ticketId === body.reference
    );
    if (!found) {
      res.status(404).json({ error: 'NotFoundException', message: 'Booking not found' });
      return;
    }
    res.status(201).json({
      challengeId: `OTP-${found.bookingRef}`,
      ticketId: found.ticketId,
      bookingRef: found.bookingRef,
      registeredMobile: found.registeredMobile,
      maskedMobile: '0300-***2233',
      simulatedSmsOtp: '654321',
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    });
  });

  stub.post('/api/otp/verify', (req, res) => {
    const body = req.body as { challengeId?: string; code?: string };
    if (body.code !== '654321') {
      res.status(401).json({ error: 'ValidationException', message: 'Invalid OTP code' });
      return;
    }
    const ref = (body.challengeId ?? '').replace(/^OTP-/, '');
    const ticket = [...state.tickets.values()].find((t) => t.bookingRef === ref);
    if (!ticket) {
      res.status(404).json({ error: 'NotFoundException', message: 'Challenge not found' });
      return;
    }
    res.json({ verified: true, ticket });
  });

  stub.get('/api/tickets/:ticketId', (req, res) => {
    const ticket = state.tickets.get(req.params.ticketId);
    if (!ticket) {
      res.status(404).json({ error: 'NotFoundException', message: 'Ticket not found' });
      return;
    }
    res.json({ ticket });
  });

  stub.post('/api/tickets/:ticketId/lock', (req, res) => {
    const ticket = state.tickets.get(req.params.ticketId);
    if (!ticket || ticket.status !== 'CONFIRMED') {
      res.status(409).json({
        error: 'ListingUnavailableException',
        message: 'Ticket is not available for locking',
      });
      return;
    }
    const lockId = `LOCK-${ticket.bookingRef}`;
    ticket.status = 'LOCKED';
    ticket.lockId = lockId;
    res.json({ lockId, ticketId: ticket.ticketId, status: 'LOCKED' });
  });

  stub.post('/api/locks/:lockId/release', (req, res) => {
    const ticket = [...state.tickets.values()].find((t) => t.lockId === req.params.lockId);
    if (ticket) {
      ticket.status = 'CONFIRMED';
      ticket.lockId = null;
    }
    res.json({
      released: true,
      ticketId: ticket?.ticketId ?? 'TKT-UNKNOWN',
      status: 'CONFIRMED',
    });
  });

  stub.post('/api/transfers', (req, res) => {
    const body = req.body as {
      lockId: string;
      buyerDetails: BuyerTransferDetails;
      orderId: string;
    };
    const orig = [...state.tickets.values()].find((t) => t.lockId === body.lockId);
    if (!orig) {
      res.status(409).json({ error: 'ListingUnavailableException', message: 'Lock not found' });
      return;
    }

    orig.status = 'TRANSFERRED';
    orig.lockId = null;

    const replacement: OperatorTicketInfo = {
      ...orig,
      ticketId: `TKT-REP-${body.orderId}`,
      bookingRef: `${orig.bookingRef}-R1`,
      passengerName: body.buyerDetails.name,
      registeredMobile: body.buyerDetails.mobile,
      cnic: body.buyerDetails.cnic,
      boardingToken: `QR-NEW-${body.orderId}`,
      status: 'CONFIRMED',
      lockId: null,
      isResaleEligible: false,
      isResellable: false,
    };
    state.tickets.set(replacement.ticketId, replacement);
    state.transfers.set(body.orderId, replacement);

    if (state.timeoutOnceTicketIds.has(orig.ticketId)) {
      state.timeoutOnceTicketIds.delete(orig.ticketId);
      res.status(504).json({
        error: 'OperatorTransferException',
        message: 'Simulated 504 timeout after seat swap',
      });
      return;
    }

    res.json({ status: 'CONFIRMED', replacementTicket: replacement });
  });

  stub.get('/api/transfers/:orderId', (req, res) => {
    const replacement = state.transfers.get(req.params.orderId);
    if (!replacement) {
      res.status(422).json({
        error: 'OperatorTransferException',
        message: 'Transfer not found',
      });
      return;
    }
    res.json({ status: 'CONFIRMED', replacementTicket: replacement });
  });

  return stub;
}

describe('E2E HTTP Lifecycle (Routes -> Controllers -> SQLite -> SimulatedOperatorGateway)', () => {
  let prisma: PrismaClient;
  let stubServer: Server;
  let stubBaseUrl: string;
  let stubState: StubState;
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

    stubState = {
      tickets: new Map(),
      transfers: new Map(),
      timeoutOnceTicketIds: new Set(),
    };
    const stubApp = createOperatorStubApp(stubState);
    await new Promise<void>((resolve) => {
      stubServer = stubApp.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = stubServer.address() as AddressInfo;
    stubBaseUrl = ['http', `://127.0.0.1:${addr.port}`].join('');
  }, 20000);

  beforeEach(async () => {
    await resetAndSeedMarketplaceDatabase(prisma);
    stubState.tickets.clear();
    stubState.transfers.clear();
    stubState.timeoutOnceTicketIds.clear();

    stubState.tickets.set(
      'TKT-DW-1001',
      makeSeedTicket('TKT-DW-1001', 'DW-1001', 'ISB', 'LHR', '12A', 2000)
    );
    stubState.tickets.set(
      'TKT-DW-6006',
      makeSeedTicket('TKT-DW-6006', 'DW-6006', 'ISB', 'FSD', '15B', 1800)
    );
    stubState.timeoutOnceTicketIds.add('TKT-DW-6006');

    const gatewayResolver = (operatorId: string) =>
      OperatorGatewayFactory.create(operatorId, stubBaseUrl);
    const sharedMutex = new Mutex();
    const notificationService = new NotificationService(prisma);
    const listingController = new ListingController(
      prisma,
      notificationService,
      gatewayResolver,
      sharedMutex
    );
    const purchaseController = new PurchaseController(
      prisma,
      notificationService,
      gatewayResolver,
      undefined,
      sharedMutex
    );
    const expiryWorker = new ExpiryReconciliationWorker(
      prisma,
      notificationService,
      listingController,
      purchaseController,
      gatewayResolver,
      sharedMutex
    );

    app = createMarketplaceApp(prisma, {
      notificationService,
      listingController,
      purchaseController,
      expiryWorker,
      sharedMutex,
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      stubServer.close(() => resolve());
    });
    await prisma.$disconnect();
    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }
  });

  it('UC1 — List & Withdraw Ticket via real HTTP gateway calls', async () => {
    // 1. Start listing verification
    const startRes = await request(app)
      .post('/api/listings/start')
      .set('x-user-id', 'P-001')
      .send({ referenceOrQr: 'DW-1001', operatorId: 'OP-DW' });
    expect(startRes.status).toBe(201);
    expect(startRes.body.simulatedSmsOtp).toBe('654321');

    // 2. Verify OTP and inspect pricing quote
    const verifyRes = await request(app)
      .post('/api/listings/verify-owner')
      .set('x-user-id', 'P-001')
      .send({ challengeId: startRes.body.challengeId, code: '654321', operatorId: 'OP-DW' });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verified).toBe(true);

    // 3. Publish listing with Rs 50 lowered price (1800 -> 1750)
    const publishRes = await request(app)
      .post('/api/listings')
      .set('x-user-id', 'P-001')
      .send({ ticketId: 'TKT-DW-1001', resalePrice: 1750, operatorId: 'OP-DW' });
    expect(publishRes.status).toBe(201);
    expect(publishRes.body.listing.status).toBe('ACTIVE');

    // 4. Withdraw listing and check seller notification
    const listingId = publishRes.body.listing.listingId as string;
    const withdrawRes = await request(app)
      .post(`/api/listings/${listingId}/withdraw`)
      .set('x-user-id', 'P-001');
    expect(withdrawRes.status).toBe(200);
    expect(withdrawRes.body.listing.status).toBe('WITHDRAWN');

    const alertsRes = await request(app).get('/api/notifications').set('x-user-id', 'P-001');
    expect(alertsRes.status).toBe(200);
    expect(alertsRes.body.notifications.length).toBeGreaterThanOrEqual(1);
    expect(alertsRes.body.notifications[0].title).toContain('Withdrawn');
  });

  it('UC2 — Search, Checkout & Complete (JazzCash) with boarding pass and notifications', async () => {
    // 1. Publish DW-1001 as seller P-001
    const publishRes = await request(app)
      .post('/api/listings')
      .set('x-user-id', 'P-001')
      .send({ ticketId: 'TKT-DW-1001', resalePrice: 1750, operatorId: 'OP-DW' });
    expect(publishRes.status).toBe(201);
    const listingId = publishRes.body.listing.listingId as string;

    // 2. Buyer P-002 searches active ISB -> LHR listings
    const searchRes = await request(app)
      .get('/api/listings/search?origin=ISB&destination=LHR')
      .set('x-user-id', 'P-002');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.listings).toHaveLength(1);
    expect(searchRes.body.listings[0].listingId).toBe(listingId);

    // 3. Buyer reserves seat (HELD) and creates JazzCash order
    const checkoutRes = await request(app)
      .post('/api/orders/checkout')
      .set('x-user-id', 'P-002')
      .send({
        listingId,
        travelerDetails: {
          name: 'Bilal Ahmed',
          mobile: '0321-4445566',
          cnic: '61101-2222222-2',
        },
        paymentMethod: 'JAZZCASH',
      });
    expect(checkoutRes.status).toBe(201);
    expect(checkoutRes.body.listing.status).toBe('HELD');
    const orderId = checkoutRes.body.order.orderId as string;

    // 4. Buyer completes payment and operator transfer -> SOLD
    const completeRes = await request(app)
      .post(`/api/orders/${orderId}/complete`)
      .set('x-user-id', 'P-002');
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.status).toBe('CONFIRMED');
    expect(completeRes.body.listing.status).toBe('SOLD');

    // 5. Buyer fetches replacement boarding pass
    const ticketRes = await request(app)
      .get(`/api/orders/${orderId}/ticket`)
      .set('x-user-id', 'P-002');
    expect(ticketRes.status).toBe(200);
    expect(ticketRes.body.replacementTicketId).toBe(`TKT-REP-${orderId}`);
    expect(ticketRes.body.replacementBoardingToken).toBe(`QR-NEW-${orderId}`);

    // 6. Verify both seller and buyer notifications exist
    const sellerAlerts = await request(app).get('/api/notifications').set('x-user-id', 'P-001');
    const buyerAlerts = await request(app).get('/api/notifications').set('x-user-id', 'P-002');
    expect(sellerAlerts.body.notifications.length).toBeGreaterThanOrEqual(1);
    expect(buyerAlerts.body.notifications.length).toBeGreaterThanOrEqual(1);
  });

  it('Input Validation & Business Guards reject invalid price, bad CNIC, and self-purchase', async () => {
    // 1. Reject resale price below 50% floor (400)
    const badPriceRes = await request(app)
      .post('/api/listings')
      .set('x-user-id', 'P-001')
      .send({ ticketId: 'TKT-DW-1001', resalePrice: 500, operatorId: 'OP-DW' });
    expect(badPriceRes.status).toBe(400);

    // 2. Publish a valid listing as P-001
    const publishRes = await request(app)
      .post('/api/listings')
      .set('x-user-id', 'P-001')
      .send({ ticketId: 'TKT-DW-1001', resalePrice: 1800, operatorId: 'OP-DW' });
    expect(publishRes.status).toBe(201);
    const listingId = publishRes.body.listing.listingId as string;

    // 3. Reject invalid CNIC format during checkout (400)
    const badCnicRes = await request(app)
      .post('/api/orders/checkout')
      .set('x-user-id', 'P-002')
      .send({
        listingId,
        travelerDetails: {
          name: 'Bilal Ahmed',
          mobile: '0321-4445566',
          cnic: '12345',
        },
        paymentMethod: 'JAZZCASH',
      });
    expect(badCnicRes.status).toBe(400);

    // 4. Reject seller buying their own listing (409)
    const selfBuyRes = await request(app)
      .post('/api/orders/checkout')
      .set('x-user-id', 'P-001')
      .send({
        listingId,
        travelerDetails: {
          name: 'Ali Hassan',
          mobile: '0300-1112233',
          cnic: '61101-1111111-1',
        },
        paymentMethod: 'JAZZCASH',
      });
    expect(selfBuyRes.status).toBe(409);
  });

  it('Payment Decline releases hold to ACTIVE & 504 timeout recovers via /api/demo/reconcile', async () => {
    // 1. Publish DW-6006 (configured to time out on first transfer)
    const publishRes = await request(app)
      .post('/api/listings')
      .set('x-user-id', 'P-001')
      .send({ ticketId: 'TKT-DW-6006', resalePrice: 1620, operatorId: 'OP-DW' });
    expect(publishRes.status).toBe(201);
    const listingId = publishRes.body.listing.listingId as string;

    // 2. EasyPaisa decline releases hold back to ACTIVE
    const declineCheckout = await request(app)
      .post('/api/orders/checkout')
      .set('x-user-id', 'P-002')
      .send({
        listingId,
        travelerDetails: {
          name: 'Bilal Ahmed',
          mobile: '0321-4445566',
          cnic: '61101-2222222-2',
        },
        paymentMethod: 'EASYPAISA',
      });
    expect(declineCheckout.status).toBe(201);

    const declineComplete = await request(app)
      .post(`/api/orders/${declineCheckout.body.order.orderId}/complete`)
      .set('x-user-id', 'P-002');
    expect(declineComplete.status).toBe(402);
    expect(declineComplete.body.listing.status).toBe('ACTIVE');

    // 3. JazzCash checkout hits simulated 504 timeout -> TRANSFER_PENDING
    const pendingCheckout = await request(app)
      .post('/api/orders/checkout')
      .set('x-user-id', 'P-003')
      .send({
        listingId,
        travelerDetails: {
          name: 'Ayesha Khan',
          mobile: '0333-7778899',
          cnic: '61101-3333333-3',
        },
        paymentMethod: 'JAZZCASH',
      });
    expect(pendingCheckout.status).toBe(201);
    const pendingOrderId = pendingCheckout.body.order.orderId as string;

    const timeoutComplete = await request(app)
      .post(`/api/orders/${pendingOrderId}/complete`)
      .set('x-user-id', 'P-003');
    expect(timeoutComplete.status).toBe(202);
    expect(timeoutComplete.body.status).toBe('PENDING');
    expect(timeoutComplete.body.listing.status).toBe('TRANSFER_PENDING');

    // 4. Trigger worker reconciliation endpoint to settle TRANSFER_PENDING -> SOLD
    const reconcileRes = await request(app).post('/api/demo/reconcile');
    expect(reconcileRes.status).toBe(200);
    expect(reconcileRes.body.reconciledTransfers).toBe(1);

    const ticketRes = await request(app)
      .get(`/api/orders/${pendingOrderId}/ticket`)
      .set('x-user-id', 'P-003');
    expect(ticketRes.status).toBe(200);
    expect(ticketRes.body.replacementTicketId).toBe(`TKT-REP-${pendingOrderId}`);
  });
});
