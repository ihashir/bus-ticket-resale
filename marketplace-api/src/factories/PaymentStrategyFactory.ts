import { PaymentStrategy } from '../gateways/PaymentGateway';

/**
 * Factory selecting the PaymentStrategy implementation by payment method.
 */
export class PaymentStrategyFactory {
  public static create(_method: string): PaymentStrategy {
    throw new Error('Not implemented');
  }
}
