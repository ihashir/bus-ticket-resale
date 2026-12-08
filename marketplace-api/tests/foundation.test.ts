import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import express, { Express } from 'express';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createMarketplaceApp, marketplaceErrorHandler } from '../src/app';
import { NotificationService } from '../src/controllers/NotificationService';
import { createPrismaClient } from '../src/db/prisma';
import { Passenger } from '../src/entities/Passenger';
import {
  CutoffPassedException,
  InvalidPriceException,
  InvalidResaleStateException,
  ListingUnavailableException,
  NotFoundException,
  OperatorTransferException,
  ValidationException,
} from '../src/exceptions/MarketplaceExceptions';
import { DEMO_PASSENGERS, resetAndSeedMarketplaceDatabase } from '../prisma/seedData';

const TEST_DB_PATH = path.resolve(__dirname, '../prisma/test-marketplace.db');
const TEST_DB_URL = `file:${TEST_DB_PATH}`;

let prisma: PrismaClient;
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
  app = createMarketplaceApp(prisma);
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

describe('Marketplace Foundation API', () => {
  it('returns health status and all 3 seeded demo passengers', async () => {
    const healthRes = await request(app).get('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toEqual({ service: 'marketplace-api', status: 'ok' });

    const usersRes = await request(app).get('/api/demo-users');
    expect(usersRes.status).toBe(200);
    expect(usersRes.body.users).toEqual(DEMO_PASSENGERS);
  });

  it('allows valid x-user-id headers on protected routes', async () => {
    for (const demoUser of DEMO_PASSENGERS) {
      const res = await request(app)
        .get('/api/session/me')
        .set('x-user-id', demoUser.passengerId);

      expect(res.status).toBe(200);
      expect(res.body.sessionUserId).toBe(demoUser.passengerId);
      expect(res.body.user).toEqual(demoUser);
    }
  });

  it('rejects missing, blank, or unknown x-user-id headers with 401 Unauthorized', async () => {
    const missingRes = await request(app).get('/api/session/me');
    expect(missingRes.status).toBe(401);
    expect(missingRes.body.error).toBe('UnauthorizedException');

    const blankRes = await request(app).get('/api/session/me').set('x-user-id', '   ');
    expect(blankRes.status).toBe(401);
    expect(blankRes.body.error).toBe('UnauthorizedException');

    const unknownRes = await request(app).get('/api/session/me').set('x-user-id', 'P-999');
    expect(unknownRes.status).toBe(401);
    expect(unknownRes.body.error).toBe('UnauthorizedException');
  });

  it('maps custom domain exceptions and unexpected errors to proper HTTP responses', async () => {
    const testApp = express();
    testApp.get('/err/unavailable', () => {
      throw new ListingUnavailableException('Already held');
    });
    testApp.get('/err/cutoff', () => {
      throw new CutoffPassedException('Cutoff passed');
    });
    testApp.get('/err/state', () => {
      throw new InvalidResaleStateException('Invalid transition');
    });
    testApp.get('/err/operator', () => {
      throw new OperatorTransferException('Operator timeout', 504);
    });
    testApp.get('/err/price', () => {
      throw new InvalidPriceException('Below 50% floor');
    });
    testApp.get('/err/validation', () => {
      throw new ValidationException('Invalid CNIC');
    });
    testApp.get('/err/not-found', () => {
      throw new NotFoundException('Listing missing');
    });
    testApp.get('/err/boom', () => {
      throw new Error('Database connection lost');
    });
    testApp.use(marketplaceErrorHandler);

    const cases = [
      ['/err/unavailable', 409, 'ListingUnavailableException'],
      ['/err/cutoff', 409, 'CutoffPassedException'],
      ['/err/state', 409, 'InvalidResaleStateException'],
      ['/err/operator', 504, 'OperatorTransferException'],
      ['/err/price', 400, 'InvalidPriceException'],
      ['/err/validation', 400, 'ValidationException'],
      ['/err/not-found', 404, 'NotFoundException'],
      ['/err/boom', 500, 'InternalServerError'],
    ] as const;

    for (const [route, expectedStatus, expectedCode] of cases) {
      const res = await request(testApp).get(route);
      expect(res.status).toBe(expectedStatus);
      expect(res.body.error).toBe(expectedCode);
    }
  });

  it('supports Passenger entity and NotificationService stub', async () => {
    const passenger = new Passenger('P-001', 'Ali Hassan', '0300-1112233', '61101-1111111-1');
    expect(passenger.getMobile()).toBe('0300-1112233');

    const notificationService = new NotificationService();
    await expect(
      notificationService.notify('P-001', 'Test Alert', 'Listing published')
    ).resolves.toBeUndefined();
  });
});
