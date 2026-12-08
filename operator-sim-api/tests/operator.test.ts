import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { Express } from 'express';
import { PrismaClient } from '@prisma/client';
import { createOperatorApp } from '../src/app';
import { createPrismaClient } from '../src/db/prisma';
import { resetAndSeedOperatorDatabase } from '../prisma/seedData';

const TEST_DB_PATH = path.resolve(__dirname, '../prisma/test-operator.db');
const TEST_DB_URL = `file:${TEST_DB_PATH}`;

let prisma: PrismaClient;
let app: Express;

beforeAll(async () => {
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }
  const prismaEntry = require.resolve('prisma/build/index.js');
  execFileSync(process.execPath, [prismaEntry, 'db', 'push', '--skip-generate', '--accept-data-loss'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
    stdio: 'pipe',
  });

  prisma = createPrismaClient(TEST_DB_URL);
  await prisma.$connect();
  app = createOperatorApp(prisma);
}, 20000);

beforeEach(async () => {
  await resetAndSeedOperatorDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }
});

describe('Operator Simulator API', () => {
  it('returns health status and all 6 seeded demo bookings', async () => {
    const healthRes = await request(app).get('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toEqual({ service: 'operator-sim-api', status: 'ok' });

    const bookingsRes = await request(app).get('/api/bookings');
    expect(bookingsRes.status).toBe(200);
    const refs = bookingsRes.body.bookings.map((b: { bookingRef: string }) => b.bookingRef);
    expect(refs).toEqual(['DW-1001', 'DW-4004', 'DW-6006', 'FM-2002', 'FM-5005', 'SW-3003']);
  });

  it('retrieves ticket by bookingRef and returns 404 for unknown reference', async () => {
    const okRes = await request(app).get('/api/tickets/by-ref/DW-1001');
    expect(okRes.status).toBe(200);
    expect(okRes.body.ticket.origin).toBe('ISB');
    expect(okRes.body.ticket.destination).toBe('LHR');
    expect(okRes.body.ticket.isResellable).toBe(true);

    const missingRes = await request(app).get('/api/tickets/by-ref/UNKNOWN-999');
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error).toBe('NotFoundException');
  });

  it('verifies valid OTP and rejects invalid, exhausted, and expired OTPs', async () => {
    const otpReq = await request(app).post('/api/otp/request').send({ reference: 'DW-1001' });
    expect(otpReq.status).toBe(201);
    const { challengeId, simulatedSmsOtp } = otpReq.body as {
      challengeId: string;
      simulatedSmsOtp: string;
    };

    // Wrong OTP decrements remaining attempts
    const bad1 = await request(app)
      .post('/api/otp/verify')
      .send({ challengeId, code: '000000' });
    expect(bad1.status).toBe(401);
    expect(bad1.body.error).toBe('InvalidOtpException');

    // Correct OTP succeeds
    const good = await request(app)
      .post('/api/otp/verify')
      .send({ challengeId, code: simulatedSmsOtp });
    expect(good.status).toBe(200);
    expect(good.body.verified).toBe(true);
    expect(good.body.ticket.bookingRef).toBe('DW-1001');

    // Reusing verified challenge fails
    const reuse = await request(app)
      .post('/api/otp/verify')
      .send({ challengeId, code: simulatedSmsOtp });
    expect(reuse.status).toBe(400);

    // Exhausting 3 attempts blocks further verification
    const otpReq2 = await request(app).post('/api/otp/request').send({ reference: 'FM-2002' });
    const c2 = otpReq2.body.challengeId as string;
    await request(app).post('/api/otp/verify').send({ challengeId: c2, code: '111111' });
    await request(app).post('/api/otp/verify').send({ challengeId: c2, code: '222222' });
    await request(app).post('/api/otp/verify').send({ challengeId: c2, code: '333333' });
    const lockedOut = await request(app)
      .post('/api/otp/verify')
      .send({ challengeId: c2, code: otpReq2.body.simulatedSmsOtp });
    expect(lockedOut.status).toBe(429);

    // Expired OTP returns 410
    const otpReq3 = await request(app).post('/api/otp/request').send({ reference: 'FM-2002' });
    const c3 = otpReq3.body.challengeId as string;
    await prisma.oTPChallenge.update({
      where: { challengeId: c3 },
      data: { expiresAt: new Date(Date.now() - 10_000) },
    });
    const expired = await request(app)
      .post('/api/otp/verify')
      .send({ challengeId: c3, code: otpReq3.body.simulatedSmsOtp });
    expect(expired.status).toBe(410);
  });

  it('Scenario 1 (DW-1001): locks ticket, executes atomic transfer, and issues non-resellable replacement', async () => {
    const lockRes = await request(app).post('/api/tickets/TKT-DW-1001/lock');
    expect(lockRes.status).toBe(200);
    const { lockId } = lockRes.body as { lockId: string };
    expect(lockId).toMatch(/^LOCK-/);

    const transferRes = await request(app)
      .post('/api/transfers')
      .send({
        lockId,
        orderId: 'ORD-1001',
        buyerDetails: {
          name: 'Bilal Ahmed',
          mobile: '0321-4445566',
          cnic: '61101-2222222-2',
        },
      });
    expect(transferRes.status).toBe(200);
    expect(transferRes.body.status).toBe('CONFIRMED');

    const replacement = transferRes.body.replacementTicket;
    expect(replacement.passengerName).toBe('Bilal Ahmed');
    expect(replacement.registeredMobile).toBe('0321-4445566');
    expect(replacement.cnic).toBe('61101-2222222-2');
    expect(replacement.seatNo).toBe('12A');
    expect(replacement.isResaleEligible).toBe(false);
    expect(replacement.boardingToken).not.toBe('QR-ORIG-DW-1001');

    // Original ticket is now TRANSFERRED
    const origRes = await request(app).get('/api/tickets/TKT-DW-1001');
    expect(origRes.body.ticket.status).toBe('TRANSFERRED');
    expect(origRes.body.ticket.lockId).toBeNull();

    // Replacement ticket cannot be re-listed
    const relistLock = await request(app).post(`/api/tickets/${replacement.ticketId}/lock`);
    expect(relistLock.status).toBe(409);
    expect(relistLock.body.error).toBe('ListingUnavailableException');
  });

  it('Scenario 2 (FM-2002): releases lock cleanly and allows re-locking', async () => {
    const lock1 = await request(app).post('/api/tickets/TKT-FM-2002/lock');
    expect(lock1.status).toBe(200);
    const lockId1 = lock1.body.lockId as string;

    const releaseRes = await request(app).post(`/api/locks/${lockId1}/release`);
    expect(releaseRes.status).toBe(200);
    expect(releaseRes.body).toEqual({
      released: true,
      ticketId: 'TKT-FM-2002',
      status: 'CONFIRMED',
    });

    // Re-locking after release succeeds
    const lock2 = await request(app).post('/api/tickets/TKT-FM-2002/lock');
    expect(lock2.status).toBe(200);
    expect(lock2.body.lockId).not.toBe(lockId1);
  });

  it('Scenario 3 (SW-3003): enforces 15-minute departure cutoff', async () => {
    const ticketRes = await request(app).get('/api/tickets/TKT-SW-3003');
    expect(ticketRes.status).toBe(200);
    expect(ticketRes.body.ticket.isResellable).toBe(false);

    const lockRes = await request(app).post('/api/tickets/TKT-SW-3003/lock');
    expect(lockRes.status).toBe(409);
    expect(lockRes.body.error).toBe('CutoffPassedException');
  });

  it('Scenario 4 (DW-4004): rejects locking non-resellable ticket', async () => {
    const lockRes = await request(app).post('/api/tickets/TKT-DW-4004/lock');
    expect(lockRes.status).toBe(409);
    expect(lockRes.body.error).toBe('ListingUnavailableException');
  });

  it('Scenario 5 (FM-5005): REJECT_TRANSFER rejects swap and allows lock release', async () => {
    const lockRes = await request(app).post('/api/tickets/TKT-FM-5005/lock');
    expect(lockRes.status).toBe(200);
    const { lockId } = lockRes.body as { lockId: string };

    const transferRes = await request(app)
      .post('/api/transfers')
      .send({
        lockId,
        orderId: 'ORD-5005',
        buyerDetails: {
          name: 'Ayesha Khan',
          mobile: '0333-7778899',
          cnic: '61101-3333333-3',
        },
      });
    expect(transferRes.status).toBe(422);
    expect(transferRes.body.error).toBe('OperatorTransferException');

    // Ticket remains LOCKED until marketplace releases lock
    const releaseRes = await request(app).post(`/api/locks/${lockId}/release`);
    expect(releaseRes.status).toBe(200);
    expect(releaseRes.body.status).toBe('CONFIRMED');
  });

  it('Scenario 6 (DW-6006): TIMEOUT_ONCE returns 504 after swap and recovers idempotently', async () => {
    const lockRes = await request(app).post('/api/tickets/TKT-DW-6006/lock');
    expect(lockRes.status).toBe(200);
    const { lockId } = lockRes.body as { lockId: string };

    const firstTransfer = await request(app)
      .post('/api/transfers')
      .send({
        lockId,
        orderId: 'ORD-6006',
        buyerDetails: {
          name: 'Bilal Ahmed',
          mobile: '0321-4445566',
          cnic: '61101-2222222-2',
        },
      });
    expect(firstTransfer.status).toBe(504);
    expect(firstTransfer.body.error).toBe('OperatorTransferException');

    // Recover via GET /api/transfers/:orderId
    const recoverRes = await request(app).get('/api/transfers/ORD-6006');
    expect(recoverRes.status).toBe(200);
    expect(recoverRes.body.status).toBe('CONFIRMED');
    expect(recoverRes.body.replacementTicket.passengerName).toBe('Bilal Ahmed');

    // Retrying POST /api/transfers with same orderId is idempotent
    const retryRes = await request(app)
      .post('/api/transfers')
      .send({
        lockId,
        orderId: 'ORD-6006',
        buyerDetails: {
          name: 'Bilal Ahmed',
          mobile: '0321-4445566',
          cnic: '61101-2222222-2',
        },
      });
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.idempotent).toBe(true);
    expect(retryRes.body.replacementTicket.ticketId).toBe(
      recoverRes.body.replacementTicket.ticketId
    );
  });

  it('prevents double-locking under concurrent lock requests via mutex + transaction', async () => {
    const [resA, resB] = await Promise.all([
      request(app).post('/api/tickets/TKT-DW-1001/lock'),
      request(app).post('/api/tickets/TKT-DW-1001/lock'),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
  });
});
