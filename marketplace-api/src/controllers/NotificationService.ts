import crypto from 'node:crypto';
import { Notification as PrismaNotification, PrismaClient } from '@prisma/client';
import { NotFoundException, UnauthorizedException } from '../exceptions/MarketplaceExceptions';
import { logger } from '../utils/logger';

/**
 * Listing lifecycle events broadcast to subscribed observers.
 */
export type ListingEventType = 'SOLD' | 'EXPIRED' | 'WITHDRAWN';

/**
 * Event payload emitted when a listing reaches a terminal notification-worthy state.
 */
export interface ListingEvent {
  type: ListingEventType;
  listingId: string;
  sellerId: string;
  buyerId?: string;
  routeLabel: string;
  sellerAmount?: number;
}

/**
 * Observer interface for listeners reacting to Listing state transitions.
 */
export interface ListingObserver {
  /**
   * Handles a listing lifecycle event emitted by the marketplace subject.
   */
  onListingEvent(event: ListingEvent): Promise<void>;
}

/**
 * Notification service boundary used by controllers to alert passengers.
 */
export interface INotificationService {
  /**
   * Sends and persists a notification for a passenger.
   *
   * @param passengerId - Recipient passenger ID (e.g., P-001)
   * @param title - Short notification headline
   * @param message - Detailed notification body
   */
  notify(passengerId: string, title: string, message: string): Promise<void>;
}

/**
 * DB-backed NotificationService implementing the Observer pattern.
 * Acts both as a Subject for ListingObservers and as the default persistence observer.
 */
export class NotificationService implements INotificationService, ListingObserver {
  private readonly prisma?: PrismaClient;
  private readonly observers: Set<ListingObserver> = new Set();

  /**
   * @param prisma - Optional PrismaClient for persisting notifications to marketplace.db
   */
  constructor(prisma?: PrismaClient) {
    this.prisma = prisma;
    this.observers.add(this);
  }

  /**
   * Subscribes a ListingObserver to listing lifecycle events.
   */
  public subscribe(observer: ListingObserver): void {
    this.observers.add(observer);
  }

  /**
   * Unsubscribes a previously registered ListingObserver.
   */
  public unsubscribe(observer: ListingObserver): void {
    this.observers.delete(observer);
  }

  /**
   * Broadcasts a ListingEvent to all subscribed observers.
   */
  public async emitListingEvent(event: ListingEvent): Promise<void> {
    for (const observer of this.observers) {
      await observer.onListingEvent(event);
    }
  }

  /**
   * Handles a listing state transition by persisting notifications for affected passengers.
   */
  public async onListingEvent(event: ListingEvent): Promise<void> {
    if (event.type === 'SOLD') {
      const payoutText =
        event.sellerAmount !== undefined ? ` Payout Rs ${event.sellerAmount} credited.` : '';
      await this.notify(
        event.sellerId,
        'Ticket Sold',
        `Your listing ${event.routeLabel} (${event.listingId}) was sold.${payoutText}`
      );
      if (event.buyerId) {
        await this.notify(
          event.buyerId,
          'Purchase Confirmed',
          `Your replacement ticket for ${event.routeLabel} (${event.listingId}) is ready.`
        );
      }
      return;
    }

    if (event.type === 'EXPIRED') {
      await this.notify(
        event.sellerId,
        'Listing Expired',
        `Your listing ${event.routeLabel} (${event.listingId}) expired before cutoff; operator lock released.`
      );
      return;
    }

    await this.notify(
      event.sellerId,
      'Listing Withdrawn',
      `Your listing ${event.routeLabel} (${event.listingId}) was withdrawn and operator lock released.`
    );
  }

  /**
   * Creates a persistent Notification row in marketplace.db (when Prisma is configured)
   * and records a structured Winston INFO log.
   */
  public async notify(passengerId: string, title: string, message: string): Promise<void> {
    const cleanPassengerId = passengerId.trim();
    const cleanTitle = title.trim();
    const cleanMessage = message.trim();

    if (this.prisma) {
      const notificationId = `NTF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      await this.prisma.notification.create({
        data: {
          notificationId,
          passengerId: cleanPassengerId,
          title: cleanTitle,
          message: cleanMessage,
          isRead: false,
        },
      });
    }

    logger.info('Notification dispatched', {
      passengerId: cleanPassengerId,
      title: cleanTitle,
      persisted: Boolean(this.prisma),
    });
  }

  /**
   * Lists notifications for a passenger ordered newest-first.
   *
   * @param passengerId - Authenticated passenger ID
   */
  public async listForPassenger(passengerId: string): Promise<PrismaNotification[]> {
    if (!this.prisma) {
      return [];
    }
    return this.prisma.notification.findMany({
      where: { passengerId },
      orderBy: [{ createdAt: 'desc' }, { notificationId: 'desc' }],
    });
  }

  /**
   * Marks a passenger's notification as read after verifying ownership.
   *
   * @param notificationId - Notification primary key
   * @param passengerId - Authenticated passenger ID
   */
  public async markAsRead(
    notificationId: string,
    passengerId: string
  ): Promise<PrismaNotification> {
    if (!this.prisma) {
      throw new NotFoundException(`Notification ${notificationId} not found`);
    }

    const existing = await this.prisma.notification.findUnique({
      where: { notificationId },
    });
    if (!existing) {
      throw new NotFoundException(`Notification ${notificationId} not found`);
    }
    if (existing.passengerId !== passengerId) {
      logger.warn('Blocked cross-user notification access', {
        notificationId,
        requesterId: passengerId,
        ownerId: existing.passengerId,
      });
      throw new UnauthorizedException('You do not have permission to modify this notification');
    }

    return this.prisma.notification.update({
      where: { notificationId },
      data: { isRead: true },
    });
  }
}
