import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Express } from 'express';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createMarketplaceApp } from '../src/app';
import { ListingController } from '../src/controllers/ListingController';
import { NotificationService } from '../src/controllers/NotificationService';
import { PurchaseController } from '../src/controllers/PurchaseController';
import { createPrismaClient } from '../src/db/prisma';
import {
  CutoffPassedException,
  InvalidPriceException,
  ListingUnavailableException,
  OperatorTransferException,
  ValidationException,
} from '../src/exceptions/MarketplaceExceptions';
import {
  BuyerTransferDetails,
  OperatorGateway,
  OperatorTicketInfo,
  OtpChallengeResponse,
  TransferResult,
} from '../src/gateways/OperatorGateway';
import { resetAndSeedMarketplaceDatabase } from '../prisma/seedData';

const TEST_DB_PATH = path.resolve(__dirname, '../prisma/test-controllers.db');
const TEST_DB_URL = `file:${TEST_DB_PATH}`;

class MockOperatorGateway extends OperatorGateway {
  public tickets = new Map<string, OperatorTicketInfo>();
  public transferMode: 'CONFIRMED' | 'REJECT' | 'TIMEOUT_ONCE' = 'CONFIRMED';
  public recoverMode: 'CONFIRMED' | 'REJECT' | 'TIMEOUT' = 'CONFIRMED';
  public releaseMode: 'OK' | 'TIMEOUT' = 'OK';
  public otpCode = '654321';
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
    const found = [...this.tickets.values()].find(
      (t) => t.bookingRef === reference || t.ticketId === reference
    );
    const ticket = found ?? this.seedTicket();
    return {
      challengeId: `OTP-${ticket.bookingRef}`,
      ticketId: ticket.ticketId,
      bookingRef: ticket.bookingRef,
      registeredMobile: ticket.registeredMobile,
      maskedMobile: '0300-***2233',
      simulatedSmsOtp: this.otpCode,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    };
  }

  public async verifyOTP(
    challengeId: string,
    code: string
  ): Promise<{ verified: boolean; ticket: OperatorTicketInfo }> {
    if (code !== this.otpCode) {
      throw new ValidationException('Invalid OTP code');
    }
    const ref = challengeId.replace(/^OTP-/, '');
    const ticket = [...this.tickets.values()].find((t) => t.bookingRef === ref);
    if (!ticket) {
      throw new ValidationException('Challenge not found');
    }
    return { verified: true, ticket };
  }

  public async getTicket(ticketId: string): Promise<OperatorTicketInfo> {
    const ticket = this.tickets.get(ticketId);
    if (!ticket) {
      throw new ValidationException(`Unknown ticket ${ticketId}`);
    }
    return ticket;
  }

  public async lockTicket(
    ticketId: string
  ): Promise<{ lockId: string; ticketId: string; status: string }> {
    const ticket = await this.getTicket(ticketId);
    if (Date.now() >= new Date(ticket.cutoffAt).getTime()) {
      throw new CutoffPassedException('Departure cutoff has passed');
    }
    if (!ticket.isResaleEligible || ticket.status !== 'CONFIRMED') {
      throw new ListingUnavailableException('Ticket cannot be locked');
    }
    const lockId = `LOCK-${ticket.bookingRef}`;
    ticket.status = 'LOCKED';
    ticket.lockId = lockId;
    return { lockId, ticketId, status: 'LOCKED' };
  }

  public async releaseLock(
    lockId: string
  ): Promise<{ released: boolean; ticketId: string; status: string }> {
    this.releaseCalls.push(lockId);
    if (this.releaseMode === 'TIMEOUT') {
      throw new OperatorTransferException('Operator timeout releasing lock', 504);
    }
    const ticket = [...this.tickets.values()].find((t) => t.lockId === lockId);
    if (ticket) {
      ticket.status = 'CONFIRMED';
      ticket.lockId = null;
    }
    return { released: true, ticketId: ticket?.ticketId ?? 'TKT-UNKNOWN', status: 'CONFIRMED' };
  }

  public async transfer(
    lockId: string,
    buyerDetails: BuyerTransferDetails,
    orderId: string
  ): Promise<TransferResult> {
    if (this.transferMode === 'REJECT') {
      throw new OperatorTransferException('Operator rejected passenger transfer', 422);
    }
    const orig = [...this.tickets.values()].find((t) => t.lockId === lockId);
    if (!orig) {
      throw new ListingUnavailableException('Active lock not found');
    }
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
      throw new OperatorTransferException('Still timed out', 504);
    }
    if (this.recoverMode === 'REJECT') {
      throw new OperatorTransferException('Transfer rejected by operator', 422);
    }
    const replacement = this.tickets.get(`TKT-REP-${orderId}`);
    if (!replacement) {
      throw new OperatorTransferException('Transfer not found', 422);
    }
    return { status: 'CONFIRMED', replacementTicket: replacement };
  }
}

let prisma: PrismaClient;
let mockGateway: MockOperatorGateway;
let notificationService: NotificationService;
let listingController: ListingController;
let purchaseController: PurchaseController;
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
  mockGateway = new MockOperatorGateway();
  mockGateway.seedTicket();
  notificationService = new NotificationService(prisma);
  const resolver = () => mockGateway;
  listingController = new ListingController(prisma, notificationService, resolver);
  purchaseController = new PurchaseController(prisma, notificationService, resolver);
  app = createMarketplaceApp(prisma, {
    notificationService,
    listingController,
    purchaseController,
  });
});

afterAll(async () => {
  await prisma.$disconnect();
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }
});

describe('ListingController & PurchaseController (UC1 & UC2)', () => {
  it('UC1 happy path: startListing (plain & QR), verifyOwner quote, and publish ACTIVE listing', async () => {
    const startQr = await request(app)
      .post('/api/listings/start')
      .set('x-user-id', 'P-001')
      .send({ referenceOrQr: JSON.stringify({ bookingRef: 'DW-1001', operatorId: 'OP-DW' }) });
    expect(startQr.status).toBe(201);
    expect(startQr.body.challengeId).toBe('OTP-DW-1001');

    const verifyRes = await request(app)
      .post('/api/listings/verify-owner')
      .set('x-user-id', 'P-001')
      .send({ challengeId: 'OTP-DW-1001', code: '654321' });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.quote).toMatchObject({
      originalPrice: 2000,
      defaultResalePrice: 1800,
      minResalePrice: 1000,
      platformFee: 200,
      sellerAmount: 1600,
      stepSize: 50,
    });

    const pubRes = await request(app)
      .post('/api/listings')
      .set('x-user-id', 'P-001')
      .send({ ticketId: 'TKT-DW-1001', resalePrice: 1750 });
    expect(pubRes.status).toBe(201);
    expect(pubRes.body.listing.status).toBe('ACTIVE');
    expect(pubRes.body.listing.resalePrice).toBe(1750);
    expect(pubRes.body.listing.sellerAmount).toBe(1550);
    expect(pubRes.body.listing.remainingSeconds).toBeGreaterThan(0);

    const mineRes = await request(app).get('/api/listings/mine').set('x-user-id', 'P-001');
    expect(mineRes.status).toBe(200);
    expect(mineRes.body.listings).toHaveLength(1);
  });

  it('UC1 errors: rejects invalid OTP, past cutoff, non-resellable ticket, and invalid prices', async () => {
    const badOtp = await request(app)
      .post('/api/listings/verify-owner')
      .set('x-user-id', 'P-001')
      .send({ challengeId: 'OTP-DW-1001', code: '000000' });
    expect(badOtp.status).toBe(400);

    // Past cutoff ticket (SW-3003)
    const pastCutoff = new Date(Date.now() - 60_000).toISOString();
    mockGateway.seedTicket({
      ticketId: 'TKT-SW-3003',
      bookingRef: 'SW-3003',
      operatorId: 'OP-SW',
      cutoffAt: pastCutoff,
      isResellable: false,
    });
    const cutoffRes = await request(app)
      .post('/api/listings')
      .set('x-user-id', 'P-001')
      .send({ ticketId: 'TKT-SW-3003', resalePrice: 1800, operatorId: 'OP-SW' });
    expect(cutoffRes.status).toBe(409);
    expect(cutoffRes.body.error).toBe('CutoffPassedException');

    // Non-resellable replacement ticket (DW-4004)
    mockGateway.seedTicket({
      ticketId: 'TKT-DW-4004',
      bookingRef: 'DW-4004',
      isResaleEligible: false,
      isResellable: false,
    });
    const ineligibleRes = await request(app)
      .post('/api/listings')
      .set('x-user-id', 'P-001')
      .send({ ticketId: 'TKT-DW-4004', resalePrice: 1800 });
    expect(ineligibleRes.status).toBe(409);
    expect(ineligibleRes.body.error).toBe('ListingUnavailableException');

    // Price validation errors (below 50% floor, non-50 step)
    await expect(listingController.publish('TKT-DW-1001', 'P-001', 950)).rejects.toThrow(
      InvalidPriceException
    );
    await expect(listingController.publish('TKT-DW-1001', 'P-001', 1725)).rejects.toThrow(
      InvalidPriceException
    );
  });

  it('UC1 withdraw & expire: releases lock, notifies seller, and blocks checkout on 504 withdraw timeout', async () => {
    const listing = await listingController.publish('TKT-DW-1001', 'P-001', 1800);

    // Non-seller cannot withdraw
    const wrongUser = await request(app)
      .post(`/api/listings/${listing.listingId}/withdraw`)
      .set('x-user-id', 'P-002');
    expect(wrongUser.status).toBe(409);

    // Seller withdraws cleanly
    const withdrawRes = await request(app)
      .post(`/api/listings/${listing.listingId}/withdraw`)
      .set('x-user-id', 'P-001');
    expect(withdrawRes.status).toBe(200);
    expect(withdrawRes.body.listing.status).toBe('WITHDRAWN');
    expect(mockGateway.releaseCalls).toContain('LOCK-DW-1001');

    // Seller can re-list same ticket after withdrawal
    const relisted = await listingController.publish('TKT-DW-1001', 'P-001', 1700);
    expect(relisted.status).toBe('ACTIVE');

    // Timeout during withdraw keeps withdrawing = true and blocks buyer checkout
    mockGateway.releaseMode = 'TIMEOUT';
    await expect(listingController.withdraw(relisted.listingId, 'P-001')).rejects.toThrow(
      OperatorTransferException
    );
    const blockedBuy = await request(app)
      .post('/api/orders/checkout')
      .set('x-user-id', 'P-002')
      .send({
        listingId: relisted.listingId,
        paymentMethod: 'JAZZCASH',
        travelerDetails: { name: 'Bilal Ahmed', mobile: '0321-4445566', cnic: '61101-2222222-2' },
      });
    expect(blockedBuy.status).toBe(409);

    // Expiring a past-cutoff listing releases lock and notifies seller
    mockGateway.releaseMode = 'OK';
    await prisma.listing.update({
      where: { listingId: relisted.listingId },
      data: { withdrawing: false },
    });
    const expired = await listingController.expire(
      relisted.listingId,
      new Date(new Date(relisted.expiresAt).getTime() + 1000)
    );
    expect(expired.status).toBe('EXPIRED');
    const alerts = await notificationService.listForPassenger('P-001');
    expect(alerts.some((n) => n.title === 'Listing Expired')).toBe(true);
  });

  it('UC2 happy path: search, atomic checkout, JazzCash payment, SOLD notifications, and replacement ticket', async () => {
    const listing = await listingController.publish('TKT-DW-1001', 'P-001', 1800);

    const searchRes = await request(app)
      .get('/api/listings/search?origin=ISB&destination=LHR')
      .set('x-user-id', 'P-002');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.listings).toHaveLength(1);
    expect(searchRes.body.listings[0].remainingSeconds).toBeGreaterThan(0);

    // Concurrent double-buy: only 1 succeeds, 1 gets 409 conflict
    const payload = {
      listingId: listing.listingId,
      paymentMethod: 'JAZZCASH',
      travelerDetails: {
        name: 'Bilal Ahmed',
        mobile: '0321-4445566',
        cnic: '61101-2222222-2',
      },
    };
    const [buy1, buy2] = await Promise.all([
      request(app).post('/api/orders/checkout').set('x-user-id', 'P-002').send(payload),
      request(app).post('/api/orders/checkout').set('x-user-id', 'P-003').send(payload),
    ]);
    const statuses = [buy1.status, buy2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const okCheckout = buy1.status === 201 ? buy1 : buy2;
    const winnerId = okCheckout.body.order.buyerId as string;
    const orderId = okCheckout.body.order.orderId as string;

    const completeRes = await request(app)
      .post(`/api/orders/${orderId}/complete`)
      .set('x-user-id', winnerId);
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.status).toBe('CONFIRMED');
    expect(completeRes.body.listing.status).toBe('SOLD');
    expect(completeRes.body.listing.payoutCredited).toBe(true);
    expect(completeRes.body.order.replacementBoardingToken).toBe(`QR-NEW-${orderId}`);

    // Replacement ticket endpoint returns pass for buyer, rejects non-buyer
    const ticketRes = await request(app)
      .get(`/api/orders/${orderId}/ticket`)
      .set('x-user-id', winnerId);
    expect(ticketRes.status).toBe(200);
    expect(ticketRes.body.replacementBoardingToken).toBe(`QR-NEW-${orderId}`);

    const otherUserId = winnerId === 'P-002' ? 'P-003' : 'P-002';
    const forbiddenTicket = await request(app)
      .get(`/api/orders/${orderId}/ticket`)
      .set('x-user-id', otherUserId);
    expect(forbiddenTicket.status).toBe(401);

    const sellerNotifs = await notificationService.listForPassenger('P-001');
    const buyerNotifs = await notificationService.listForPassenger(winnerId);
    expect(sellerNotifs.some((n) => n.title === 'Ticket Sold')).toBe(true);
    expect(buyerNotifs.some((n) => n.title === 'Purchase Confirmed')).toBe(true);
  });

  it('UC2 payment decline (EasyPaisa): marks order FAILED and releases listing back to ACTIVE', async () => {
    const listing = await listingController.publish('TKT-DW-1001', 'P-001', 1800);
    const checkoutRes = await request(app)
      .post('/api/orders/checkout')
      .set('x-user-id', 'P-002')
      .send({
        listingId: listing.listingId,
        paymentMethod: 'EASYPAISA',
        travelerDetails: {
          name: 'Bilal Ahmed',
          mobile: '0321-4445566',
          cnic: '61101-2222222-2',
        },
      });
    expect(checkoutRes.status).toBe(201);
    const orderId = checkoutRes.body.order.orderId as string;

    const completeRes = await request(app)
      .post(`/api/orders/${orderId}/complete`)
      .set('x-user-id', 'P-002');
    expect(completeRes.status).toBe(402);
    expect(completeRes.body.status).toBe('FAILED');
    expect(completeRes.body.payment.status).toBe('FAILED');
    expect(completeRes.body.listing.status).toBe('ACTIVE');
  });

  it('UC2 transfer rejection: reverses JazzCash payment, fails order, and releases listing', async () => {
    const listing = await listingController.publish('TKT-DW-1001', 'P-001', 1800);
    mockGateway.transferMode = 'REJECT';

    const checkout = await purchaseController.checkout(
      listing.listingId,
      'P-002',
      { name: 'Bilal Ahmed', mobile: '0321-4445566', cnic: '61101-2222222-2' },
      'JAZZCASH'
    );

    const completeRes = await request(app)
      .post(`/api/orders/${checkout.order.orderId}/complete`)
      .set('x-user-id', 'P-002');
    expect(completeRes.status).toBe(422);
    expect(completeRes.body.status).toBe('FAILED');
    expect(completeRes.body.payment.status).toBe('REVERSED');
    expect(completeRes.body.listing.status).toBe('ACTIVE');
  });

  it('UC2 504 timeout & recover(orderId): withholds payout in TRANSFER_PENDING then reconciles to SOLD', async () => {
    const listing = await listingController.publish('TKT-DW-1001', 'P-001', 1800);
    mockGateway.transferMode = 'TIMEOUT_ONCE';

    const checkout = await purchaseController.checkout(
      listing.listingId,
      'P-002',
      { name: 'Bilal Ahmed', mobile: '0321-4445566', cnic: '61101-2222222-2' },
      'JAZZCASH'
    );
    const orderId = checkout.order.orderId;

    const pendingRes = await request(app)
      .post(`/api/orders/${orderId}/complete`)
      .set('x-user-id', 'P-002');
    expect(pendingRes.status).toBe(202);
    expect(pendingRes.body.status).toBe('PENDING');
    expect(pendingRes.body.listing.status).toBe('TRANSFER_PENDING');
    expect(pendingRes.body.listing.payoutCredited).toBe(false);

    // Recover reconciles with operator getTransfer(orderId) -> CONFIRMED & SOLD
    const recoverRes = await request(app)
      .post(`/api/orders/${orderId}/recover`)
      .set('x-user-id', 'P-002');
    expect(recoverRes.status).toBe(200);
    expect(recoverRes.body.status).toBe('CONFIRMED');
    expect(recoverRes.body.listing.status).toBe('SOLD');
    expect(recoverRes.body.listing.payoutCredited).toBe(true);

    const myOrdersRes = await request(app).get('/api/orders/mine').set('x-user-id', 'P-002');
    expect(myOrdersRes.status).toBe(200);
    expect(myOrdersRes.body.orders).toHaveLength(1);
    expect(myOrdersRes.body.orders[0].status).toBe('CONFIRMED');
  });
});
