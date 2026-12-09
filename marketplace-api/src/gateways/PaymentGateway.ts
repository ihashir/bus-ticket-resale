export type PaymentMethod = 'JAZZCASH' | 'EASYPAISA';
export type PaymentResultStatus = 'PAID' | 'FAILED' | 'REVERSED';

export interface PaymentResult {
  orderId: string;
  method: PaymentMethod;
  amount: number;
  status: PaymentResultStatus;
  transactionRef: string;
  reason?: string;
}

/**
 * Strategy interface for payment providers (JazzCash, EasyPaisa).
 */
export interface PaymentStrategy {
  readonly method: PaymentMethod;
  charge(orderId: string, amount: number): Promise<PaymentResult>;
  reverse(orderId: string, amount: number): Promise<PaymentResult>;
}

/**
 * Simulated JazzCash payment strategy (approves valid charges).
 */
export class JazzCashStrategy implements PaymentStrategy {
  public readonly method: PaymentMethod = 'JAZZCASH';

  public async charge(_orderId: string, _amount: number): Promise<PaymentResult> {
    throw new Error('Not implemented');
  }

  public async reverse(_orderId: string, _amount: number): Promise<PaymentResult> {
    throw new Error('Not implemented');
  }
}

/**
 * Simulated EasyPaisa payment strategy (simulates payment decline on charge).
 */
export class EasyPaisaStrategy implements PaymentStrategy {
  public readonly method: PaymentMethod = 'EASYPAISA';

  public async charge(_orderId: string, _amount: number): Promise<PaymentResult> {
    throw new Error('Not implemented');
  }

  public async reverse(_orderId: string, _amount: number): Promise<PaymentResult> {
    throw new Error('Not implemented');
  }
}

/**
 * PaymentGateway context delegating charge and reverse operations to a PaymentStrategy.
 */
export class PaymentGateway {
  public async charge(
    _orderId: string,
    _amount: number,
    _method: PaymentMethod
  ): Promise<PaymentResult> {
    throw new Error('Not implemented');
  }

  public async reverse(
    _orderId: string,
    _amount = 0,
    _method: PaymentMethod = 'JAZZCASH'
  ): Promise<PaymentResult> {
    throw new Error('Not implemented');
  }
}
