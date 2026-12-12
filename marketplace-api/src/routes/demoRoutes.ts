import { Response, Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { ExpiryReconciliationWorker } from '../controllers/ExpiryReconciliationWorker';
import {
  createDemoSessionMiddleware,
  DemoSessionRequest,
} from '../middleware/DemoSessionMiddleware';
import { wrapAsync } from '../utils/asyncHandler';

/**
 * Creates the foundation REST routes for demo account discovery, session validation,
 * and on-demand reconciliation triggers.
 */
export function createDemoRouter(
  prisma: PrismaClient,
  expiryWorker?: ExpiryReconciliationWorker
): Router {
  const router = Router();
  const requireDemoSession = createDemoSessionMiddleware(prisma);

  router.get(
    '/demo-users',
    wrapAsync(async (_req, res) => {
      const users = await prisma.passenger.findMany({
        orderBy: { passengerId: 'asc' },
      });
      res.json({ users });
    })
  );

  router.get('/session/me', requireDemoSession, (req: DemoSessionRequest, res: Response) => {
    res.json({
      sessionUserId: req.sessionUserId,
      user: req.sessionUser,
    });
  });

  if (expiryWorker) {
    router.post(
      '/demo/reconcile',
      wrapAsync(async (_req, res) => {
        const summary = await expiryWorker.runCycle();
        res.json(summary);
      })
    );
  }

  return router;
}
