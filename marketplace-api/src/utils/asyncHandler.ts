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

/**
 * Normalizes an Express route parameter into a plain string.
 */
export function readParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}
