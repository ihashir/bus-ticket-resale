import { ValidationException } from '../exceptions/MarketplaceExceptions';
import { OperatorGateway } from '../gateways/OperatorGateway';
import { HttpFetch, SimulatedOperatorGateway } from '../gateways/SimulatedOperatorGateway';

const SUPPORTED_OPERATORS = new Set(['OP-DW', 'OP-FM', 'OP-SW']);

/**
 * Factory creating the appropriate OperatorGateway adapter by operatorId.
 */
export class OperatorGatewayFactory {
  /**
   * Instantiates an OperatorGateway adapter for a supported Pakistani bus operator.
   *
   * @param operatorId - Operator identifier (OP-DW, OP-FM, OP-SW)
   * @param baseUrl - Optional operator simulator base URL override
   * @param httpFetch - Optional fetch implementation for tests
   */
  public static create(
    operatorId: string,
    baseUrl?: string,
    httpFetch?: HttpFetch
  ): OperatorGateway {
    const normalized = operatorId.trim().toUpperCase();
    if (!SUPPORTED_OPERATORS.has(normalized)) {
      throw new ValidationException(`Unsupported bus operator: ${operatorId}`);
    }
    return new SimulatedOperatorGateway(baseUrl, httpFetch);
  }
}
