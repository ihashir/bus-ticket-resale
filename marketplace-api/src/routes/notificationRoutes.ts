import { NextFunction, Request, Response, Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { NotificationService } from '../controllers/NotificationService';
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

function getParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

/**
 * Creates protected notification REST routes for signed-in demo passengers.
 */
export function createNotificationRouter(
  prisma: PrismaClient,
  notificationService: NotificationService = new NotificationService(prisma)
): Router {
  const router = Router();
  const requireDemoSession = createDemoSessionMiddleware(prisma);

  router.get(
    '/notifications',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const sessionReq = req as DemoSessionRequest;
      const notifications = await notificationService.listForPassenger(sessionReq.sessionUserId!);
      res.json({ notifications });
    })
  );

  router.patch(
    '/notifications/:id/read',
    requireDemoSession,
    wrapAsync(async (req, res) => {
      const sessionReq = req as DemoSessionRequest;
      const notificationId = getParam(req.params.id);
      const notification = await notificationService.markAsRead(
        notificationId,
        sessionReq.sessionUserId!
      );
      res.json({ notification });
    })
  );

  return router;
}
