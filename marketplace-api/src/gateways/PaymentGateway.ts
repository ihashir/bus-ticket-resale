import crypto from 'node:crypto';
import { InvalidPriceException } from '../exceptions/MarketplaceExceptions';
import { PaymentStrategyFactory } from '../factories/PaymentStrategyFactory';
import { logger } from '../utils/logger';

/**
 * Supported mobile wallet payment providers.
 */
export type PaymentMethod = 'JAZZCASH' | 'EASYPAISA';

/**
 * Outcome status returned by a PaymentStrategy operation.
 */
export type PaymentResultStatus = 'PAID' | 'FAILED' | 'REVERSED';

/**
 * Result payload returned by PaymentGateway charge and reverse calls.
 */
export interface PaymentResult {
  orderId: string;
  method: PaymentMethod;
  amount: number;
  status: PaymentResultStatus;
  transactionRef: string;
  reason?: string;
}

/**
 * Strategy interface encapsulating interchangeable Pakistani mobile wallet payment providers.
 */
export interface PaymentStrategy {
  readonly method: PaymentMethod;
  charge(orderId: string, amount: number): Promise<PaymentResult>;
  reverse(orderId: string, amount: number): Promise<PaymentResult>;
}

function assertPositiveAmount(amount: number): void {
  // precondition: payment amount must be a positive finite integer
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new InvalidPriceException('Payment amount must be strictly positive');
  }
}

/**
 * Simulated JazzCash payment strategy that succeeds for valid positive amounts.
 */
export class JazzCashStrategy implements PaymentStrategy {
  public readonly method: PaymentMethod = 'JAZZCASH';

  /**
   * Charges the buyer via JazzCash and returns PAID status.
   */
  public async charge(orderId: string, amount: number): Promise<PaymentResult> {
    assertPositiveAmount(amount);
    const ref = `JC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    logger.info('JazzCash payment succeeded', { orderId, amount, transactionRef: ref });
    return {
      orderId,
      method: this.method,
      amount,
      status: 'PAID',
      transactionRef: ref,
    };
  }

  /**
   * Reverses a previously charged JazzCash payment.
   */
  public async reverse(orderId: string, amount: number): Promise<PaymentResult> {
    const ref = `JC-REV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    logger.info('JazzCash payment reversed', { orderId, amount, transactionRef: ref });
    return {
      orderId,
      method: this.method,
      amount,
      status: 'REVERSED',
      transactionRef: ref,
    };
  }
}

/**
 * Simulated EasyPaisa payment strategy that models payment decline on charge.
 */
export class EasyPaisaStrategy implements PaymentStrategy {
  public readonly method: PaymentMethod = 'EASYPAISA';

  /**
   * Simulates an EasyPaisa payment decline on charge.
   */
  public async charge(orderId: string, amount: number): Promise<PaymentResult> {
    assertPositiveAmount(amount);
    const ref = `EP-FAIL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    logger.warn('EasyPaisa simulated payment decline', { orderId, amount, transactionRef: ref });
    return {
      orderId,
      method: this.method,
      amount,
      status: 'FAILED',
      transactionRef: ref,
      reason: 'EasyPaisa wallet declined the transaction (simulated decline)',
    };
  }

  /**
   * Reverses an EasyPaisa charge when required.
   */
  public async reverse(orderId: string, amount: number): Promise<PaymentResult> {
    const ref = `EP-REV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    logger.info('EasyPaisa payment reversed', { orderId, amount, transactionRef: ref });
    return {
      orderId,
      method: this.method,
      amount,
      status: 'REVERSED',
      transactionRef: ref,
    };
  }
}

/**
 * PaymentGateway context delegating charge and reverse operations to a selected PaymentStrategy.
 */
export class PaymentGateway {
  /**
   * Charges an order using the strategy selected for the specified payment method.
   *
   * @param orderId - Marketplace ResaleOrder ID
   * @param amount - Total resale amount in PKR
   * @param method - Payment provider (JAZZCASH or EASYPAISA)
   */
  public async charge(
    orderId: string,
    amount: number,
    method: PaymentMethod
  ): Promise<PaymentResult> {
    // precondition: amount must be strictly positive before resolving payment strategy
    assertPositiveAmount(amount);
    const strategy = PaymentStrategyFactory.create(method);
    const result = await strategy.charge(orderId, amount);
    // postcondition: returned result carries matching orderId and method
    if (result.orderId !== orderId || result.method !== method) {
      throw new InvalidPriceException('Payment result mismatch postcondition failed');
    }
    return result;
  }

  /**
   * Reverses a prior payment charge for a failed operator transfer.
   *
   * @param orderId - Marketplace ResaleOrder ID
   * @param amount - Amount to refund in PKR
   * @param method - Payment provider originally charged
   */
  public async reverse(
    orderId: string,
    amount = 0,
    method: PaymentMethod = 'JAZZCASH'
  ): Promise<PaymentResult> {
    const strategy = PaymentStrategyFactory.create(method);
    return strategy.reverse(orderId, amount);
  }
}
