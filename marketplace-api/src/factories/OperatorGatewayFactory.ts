import { HttpFetch } from '../gateways/SimulatedOperatorGateway';
import { OperatorGateway } from '../gateways/OperatorGateway';

/**
 * Factory creating the appropriate OperatorGateway adapter by operatorId.
 */
export class OperatorGatewayFactory {
  public static create(
    _operatorId: string,
    _baseUrl?: string,
    _httpFetch?: HttpFetch
  ): OperatorGateway {
    throw new Error('Not implemented');
  }
}
