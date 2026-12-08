import { NextFunction, Request, Response, Router } from 'express';
import { PrismaClient } from '@prisma/client';
import {
  createDemoSessionMiddleware,
  DemoSessionRequest,
} from '../middleware/DemoSessionMiddleware';

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function wrapAsync(fn: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

/**
 * Creates the foundation REST routes for demo account discovery and session validation.
 */
export function createDemoRouter(prisma: PrismaClient): Router {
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

  return router;
}
