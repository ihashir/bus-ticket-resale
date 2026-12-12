import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { ListingController } from '../controllers/ListingController';
import { ValidationException } from '../exceptions/MarketplaceExceptions';
import {
  createDemoSessionMiddleware,
  DemoSessionRequest,
} from '../middleware/DemoSessionMiddleware';
import { wrapAsync, readParam } from '../utils/asyncHandler';

/**
 * Creates protected seller listing routes for UC1 (start, verify, publish, withdraw, expire).
 */
export function createListingRouter(
  prisma: PrismaClient,
  listingController: ListingController
): Router {
  const router = Router();
  const requireDemoSession = createDemoSessionMiddleware(prisma);

  router.post(
    '/listings/start',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const body = req.body as {
        referenceOrQr?: string;
        reference?: string;
        operatorId?: string;
      };
      const ref = body.referenceOrQr ?? body.reference ?? '';
      const result = await listingController.startListing(ref, body.operatorId);
      res.status(201).json(result);
    })
  );

  router.post(
    '/listings/verify-owner',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const body = req.body as {
        challengeId?: string;
        code?: string;
        operatorId?: string;
      };
      const result = await listingController.verifyOwner(
        body.challengeId ?? '',
        body.code ?? '',
        body.operatorId
      );
      res.json(result);
    })
  );

  router.post(
    '/listings',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const sessionReq = req as DemoSessionRequest;
      const body = req.body as {
        ticketId?: string;
        resalePrice?: number;
        operatorId?: string;
      };
      if (typeof body.resalePrice !== 'number') {
        throw new ValidationException('resalePrice must be a number');
      }
      const listing = await listingController.publish(
        body.ticketId ?? '',
        sessionReq.sessionUserId!,
        body.resalePrice,
        body.operatorId
      );
      res.status(201).json({ listing });
    })
  );

  router.get(
    '/listings/mine',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const sessionReq = req as DemoSessionRequest;
      const listings = await listingController.listForSeller(sessionReq.sessionUserId!);
      res.json({ listings });
    })
  );

  router.post(
    '/listings/:id/withdraw',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const sessionReq = req as DemoSessionRequest;
      const listing = await listingController.withdraw(
        readParam(req.params.id),
        sessionReq.sessionUserId!
      );
      res.json({ listing });
    })
  );

  router.post(
    '/listings/:id/expire',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const listing = await listingController.expire(readParam(req.params.id));
      res.json({ listing });
    })
  );

  return router;
}
