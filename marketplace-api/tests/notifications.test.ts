import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Express } from 'express';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createMarketplaceApp } from '../src/app';
import {
  ListingEvent,
  ListingObserver,
  NotificationService,
} from '../src/controllers/NotificationService';
import { createPrismaClient } from '../src/db/prisma';
import { resetAndSeedMarketplaceDatabase } from '../prisma/seedData';

const TEST_DB_PATH = path.resolve(__dirname, '../prisma/test-notifications.db');
const TEST_DB_URL = `file:${TEST_DB_PATH}`;

let prisma: PrismaClient;
let app: Express;
let notificationService: NotificationService;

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
  app = createMarketplaceApp(prisma);
  notificationService = new NotificationService(prisma);
}, 20000);

beforeEach(async () => {
  await resetAndSeedMarketplaceDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
  if (fs.existsSync(TEST_DB_PATH)) {
    fs.unlinkSync(TEST_DB_PATH);
  }
});

describe('Observer NotificationService & API', () => {
  it('emitListingEvent_soldWithBuyer_persistsNotificationsAndInvokesObservers', async () => {
    const receivedEvents: ListingEvent[] = [];
    const customObserver: ListingObserver = {
      onListingEvent: async (event) => {
        receivedEvents.push(event);
      },
    };
    notificationService.subscribe(customObserver);

    await notificationService.emitListingEvent({
      type: 'SOLD',
      listingId: 'LST-1001',
      sellerId: 'P-001',
      buyerId: 'P-002',
      routeLabel: 'ISB -> LHR',
      sellerAmount: 1600,
    });

    notificationService.unsubscribe(customObserver);

    expect(receivedEvents).toHaveLength(1);
    expect(receivedEvents[0].type).toBe('SOLD');

    const sellerNotifications = await notificationService.listForPassenger('P-001');
    const buyerNotifications = await notificationService.listForPassenger('P-002');
    expect(sellerNotifications).toHaveLength(1);
    expect(sellerNotifications[0].title).toBe('Ticket Sold');
    expect(sellerNotifications[0].message).toContain('1600');
    expect(buyerNotifications).toHaveLength(1);
    expect(buyerNotifications[0].title).toBe('Purchase Confirmed');
  });

  it('emitListingEvent_expiredAndWithdrawn_persistsSellerAlerts', async () => {
    await notificationService.emitListingEvent({
      type: 'EXPIRED',
      listingId: 'LST-3003',
      sellerId: 'P-001',
      routeLabel: 'ISB -> PEW',
    });
    await notificationService.emitListingEvent({
      type: 'WITHDRAWN',
      listingId: 'LST-2002',
      sellerId: 'P-001',
      routeLabel: 'RWP -> MUX',
    });

    const sellerNotifications = await notificationService.listForPassenger('P-001');
    expect(sellerNotifications).toHaveLength(2);
    const titles = sellerNotifications.map((item) => item.title);
    expect(titles).toContain('Listing Expired');
    expect(titles).toContain('Listing Withdrawn');
  });

  it('getNotifications_authenticatedUser_returnsOnlyOwnNotificationsNewestFirst', async () => {
    await prisma.notification.create({
      data: {
        notificationId: 'NTF-OLD',
        passengerId: 'P-001',
        title: 'First Alert',
        message: 'Older message',
        createdAt: new Date('2026-12-09T10:00:00.000Z'),
      },
    });
    await prisma.notification.create({
      data: {
        notificationId: 'NTF-NEW',
        passengerId: 'P-001',
        title: 'Second Alert',
        message: 'Newer message',
        createdAt: new Date('2026-12-09T10:05:00.000Z'),
      },
    });
    await prisma.notification.create({
      data: {
        notificationId: 'NTF-OTHER',
        passengerId: 'P-002',
        title: 'Other User Alert',
        message: 'Belongs to P-002',
        createdAt: new Date('2026-12-09T10:10:00.000Z'),
      },
    });

    const res = await request(app).get('/api/notifications').set('x-user-id', 'P-001');
    expect(res.status).toBe(200);
    expect(res.body.notifications).toHaveLength(2);
    expect(res.body.notifications[0].notificationId).toBe('NTF-NEW');
    expect(res.body.notifications[1].notificationId).toBe('NTF-OLD');

    const unauthRes = await request(app).get('/api/notifications');
    expect(unauthRes.status).toBe(401);
  });

  it('markAsRead_ownVsOtherUserNotification_succeedsForOwnerAndRejectsOthers', async () => {
    await prisma.notification.create({
      data: {
        notificationId: 'NTF-P1',
        passengerId: 'P-001',
        title: 'Seller Alert',
        message: 'Only P-001 owns this',
      },
    });

    // Another passenger cannot mark P-001's notification as read
    const forbiddenRes = await request(app)
      .patch('/api/notifications/NTF-P1/read')
      .set('x-user-id', 'P-002');
    expect(forbiddenRes.status).toBe(401);
    expect(forbiddenRes.body.error).toBe('UnauthorizedException');

    // Missing notification returns 404
    const missingRes = await request(app)
      .patch('/api/notifications/NTF-MISSING/read')
      .set('x-user-id', 'P-001');
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error).toBe('NotFoundException');

    // Owner succeeds
    const okRes = await request(app)
      .patch('/api/notifications/NTF-P1/read')
      .set('x-user-id', 'P-001');
    expect(okRes.status).toBe(200);
    expect(okRes.body.notification.isRead).toBe(true);
  });
});
