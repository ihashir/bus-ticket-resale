import { NextFunction, Request, Response, Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { OperatorSimulatorService } from '../services/OperatorSimulatorService';
import { resetAndSeedOperatorDatabase } from '../../prisma/seedData';
import { OperatorBaseException } from '../exceptions/OperatorExceptions';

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
 * Builds Express REST routes for the simulated bus operator API.
 */
export function createOperatorRouter(prisma: PrismaClient): Router {
  const router = Router();
  const service = new OperatorSimulatorService(prisma);

  router.get(
    '/bookings',
    wrapAsync(async (_req, res) => {
      const bookings = await service.listSampleBookings();
      res.json({ bookings });
    })
  );

  router.get(
    '/tickets/by-ref/:bookingRef',
    wrapAsync(async (req, res) => {
      const bookingRef = getParam(req.params.bookingRef);
      const operatorId =
        typeof req.query.operatorId === 'string' ? req.query.operatorId : undefined;
      const ticket = await service.getTicketByReference(bookingRef, operatorId);
      res.json({ ticket });
    })
  );

  router.get(
    '/tickets/:ticketId',
    wrapAsync(async (req, res) => {
      const ticket = await service.getTicket(getParam(req.params.ticketId));
      res.json({ ticket });
    })
  );

  router.post(
    '/otp/request',
    wrapAsync(async (req, res) => {
      const { reference, operatorId } = req.body as {
        reference?: string;
        operatorId?: string;
      };
      if (!reference || reference.trim().length === 0) {
        throw new OperatorBaseException('Booking reference is required', 400, 'ValidationError');
      }
      const result = await service.requestOTP(reference, operatorId);
      res.status(201).json(result);
    })
  );

  router.post(
    '/otp/verify',
    wrapAsync(async (req, res) => {
      const { challengeId, code } = req.body as { challengeId?: string; code?: string };
      if (!challengeId || !code) {
        throw new OperatorBaseException(
          'challengeId and code are required',
          400,
          'ValidationError'
        );
      }
      const result = await service.verifyOTP(challengeId, code);
      res.json(result);
    })
  );

  router.post(
    '/tickets/:ticketId/lock',
    wrapAsync(async (req, res) => {
      const result = await service.lockTicket(getParam(req.params.ticketId));
      res.json(result);
    })
  );

  router.post(
    '/locks/:lockId/release',
    wrapAsync(async (req, res) => {
      const result = await service.releaseLock(getParam(req.params.lockId));
      res.json(result);
    })
  );

  router.post(
    '/transfers',
    wrapAsync(async (req, res) => {
      const { lockId, buyerDetails, orderId } = req.body as {
        lockId?: string;
        buyerDetails?: { name?: string; mobile?: string; cnic?: string };
        orderId?: string;
      };
      if (
        !lockId ||
        !orderId ||
        !buyerDetails?.name ||
        !buyerDetails?.mobile ||
        !buyerDetails?.cnic
      ) {
        throw new OperatorBaseException(
          'lockId, orderId, and buyerDetails (name, mobile, cnic) are required',
          400,
          'ValidationError'
        );
      }
      const result = await service.transfer(
        lockId,
        {
          name: buyerDetails.name,
          mobile: buyerDetails.mobile,
          cnic: buyerDetails.cnic,
        },
        orderId
      );
      res.json(result);
    })
  );

  router.get(
    '/transfers/:orderId',
    wrapAsync(async (req, res) => {
      const result = await service.getTransfer(getParam(req.params.orderId));
      res.json(result);
    })
  );

  router.post(
    '/admin/reset',
    wrapAsync(async (_req, res) => {
      await resetAndSeedOperatorDatabase(prisma);
      res.json({ reset: true });
    })
  );

  return router;
}
