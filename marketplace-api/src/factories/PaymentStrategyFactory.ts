import { ValidationException } from '../exceptions/MarketplaceExceptions';
import {
  EasyPaisaStrategy,
  JazzCashStrategy,
  PaymentStrategy,
} from '../gateways/PaymentGateway';

/**
 * Factory selecting the PaymentStrategy implementation by payment method.
 */
export class PaymentStrategyFactory {
  /**
   * Creates the PaymentStrategy corresponding to the requested payment method.
   *
   * @param method - Payment method name (JAZZCASH or EASYPAISA)
   */
  public static create(method: string): PaymentStrategy {
    const normalized = method.trim().toUpperCase();
    if (normalized === 'JAZZCASH') {
      return new JazzCashStrategy();
    }
    if (normalized === 'EASYPAISA') {
      return new EasyPaisaStrategy();
    }
    throw new ValidationException(`Unsupported payment method: ${method}`);
  }
}
