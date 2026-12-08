import { logger } from '../utils/logger';

/**
 * Observer contract for dispatching notifications to passengers on listing/order events.
 */
export interface INotificationService {
  /**
   * Sends a notification to a passenger.
   *
   * @param passengerId - Recipient passenger ID (e.g., P-001)
   * @param title - Short notification headline
   * @param message - Detailed notification body
   */
  notify(passengerId: string, title: string, message: string): Promise<void>;
}

/**
 * Minimal stub implementation of NotificationService using structured Winston logging.
 * Designed to be replaced/upgraded with DB-backed persistence and Observer listeners.
 */
export class NotificationService implements INotificationService {
  public async notify(passengerId: string, title: string, message: string): Promise<void> {
    logger.info('Notification dispatched (stub)', {
      passengerId,
      title,
      message,
    });
  }
}
