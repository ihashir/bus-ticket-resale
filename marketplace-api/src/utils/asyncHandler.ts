import { NextFunction, Request, Response } from 'express';

/**
 * Express async route handler signature returning a Promise.
 */
export type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

/**
 * Wraps an async Express route handler and forwards rejected promises to next(err).
 */
export function wrapAsync(fn: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}
