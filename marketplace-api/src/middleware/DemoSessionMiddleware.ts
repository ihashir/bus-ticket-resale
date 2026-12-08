import { NextFunction, Request, RequestHandler, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { Passenger } from '../entities/Passenger';
import { UnauthorizedException } from '../exceptions/MarketplaceExceptions';
import { logger } from '../utils/logger';

/**
 * Express Request augmented with the authenticated demo Passenger session.
 */
export interface DemoSessionRequest extends Request {
  sessionUserId?: string;
  sessionUser?: Passenger;
}

/**
 * Creates Express middleware that validates the x-user-id header against marketplace.db.
 * Returns 401 Unauthorized when the header is missing or does not match a seeded passenger.
 */
export function createDemoSessionMiddleware(prisma: PrismaClient): RequestHandler {
  return (req: DemoSessionRequest, _res: Response, next: NextFunction): void => {
    const rawHeader = req.header('x-user-id');
    const userId = rawHeader ? rawHeader.trim() : '';

    if (!userId) {
      logger.warn('Rejected request missing x-user-id header', { path: req.path });
      next(new UnauthorizedException('Missing x-user-id session header'));
      return;
    }

    prisma.passenger
      .findUnique({ where: { passengerId: userId } })
      .then((record) => {
        if (!record) {
          logger.warn('Rejected request with unknown x-user-id', { userId, path: req.path });
          next(new UnauthorizedException(`Unknown demo passenger: ${userId}`));
          return;
        }
        req.sessionUserId = record.passengerId;
        req.sessionUser = new Passenger(
          record.passengerId,
          record.name,
          record.mobile,
          record.cnic
        );
        next();
      })
      .catch(next);
  };
}
