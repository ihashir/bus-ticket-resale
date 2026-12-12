import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { PurchaseController, PurchaseResult } from '../controllers/PurchaseController';
import { ValidationException } from '../exceptions/MarketplaceExceptions';
import { PaymentMethod } from '../gateways/PaymentGateway';
import {
  createDemoSessionMiddleware,
  DemoSessionRequest,
} from '../middleware/DemoSessionMiddleware';
import { wrapAsync, readParam } from '../utils/asyncHandler';

function resolveCompletionHttpStatus(result: PurchaseResult): number {
  if (result.status === 'PENDING') {
    return 202;
  }
  if (result.status === 'FAILED') {
    return result.payment?.status === 'FAILED' ? 402 : 422;
  }
  return 200;
}

/**
 * Creates protected buyer purchase routes for UC2 (search, checkout, complete, recover, ticket).
 */
export function createPurchaseRouter(
  prisma: PrismaClient,
  purchaseController: PurchaseController
): Router {
  const router = Router();
  const requireDemoSession = createDemoSessionMiddleware(prisma);

  router.get(
    '/listings/search',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const listings = await purchaseController.search({
        origin: typeof req.query.origin === 'string' ? req.query.origin : undefined,
        destination: typeof req.query.destination === 'string' ? req.query.destination : undefined,
        date: typeof req.query.date === 'string' ? req.query.date : undefined,
      });
      res.json({ listings });
    })
  );

  router.post(
    '/orders/checkout',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const sessionReq = req as DemoSessionRequest;
      const body = req.body as {
        listingId?: string;
        travelerDetails?: { name?: string; mobile?: string; cnic?: string };
        paymentMethod?: PaymentMethod;
      };
      if (!body.listingId || !body.paymentMethod || !body.travelerDetails) {
        throw new ValidationException(
          'listingId, travelerDetails, and paymentMethod are required'
        );
      }
      const result = await purchaseController.checkout(
        body.listingId,
        sessionReq.sessionUserId!,
        {
          name: body.travelerDetails.name ?? '',
          mobile: body.travelerDetails.mobile ?? '',
          cnic: body.travelerDetails.cnic ?? '',
        },
        body.paymentMethod
      );
      res.status(201).json(result);
    })
  );

  router.post(
    '/orders/:id/complete',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const result = await purchaseController.complete(readParam(req.params.id));
      res.status(resolveCompletionHttpStatus(result)).json(result);
    })
  );

  router.post(
    '/orders/:id/recover',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const result = await purchaseController.recover(readParam(req.params.id));
      res.status(resolveCompletionHttpStatus(result)).json(result);
    })
  );

  router.get(
    '/orders/mine',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const sessionReq = req as DemoSessionRequest;
      const orders = await purchaseController.listOrdersForBuyer(sessionReq.sessionUserId!);
      res.json({ orders });
    })
  );

  router.get(
    '/orders/:id/ticket',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const sessionReq = req as DemoSessionRequest;
      const ticket = await purchaseController.getTicket(
        readParam(req.params.id),
        sessionReq.sessionUserId!
      );
      res.json(ticket);
    })
  );

  return router;
}
