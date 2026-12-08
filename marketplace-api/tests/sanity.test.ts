import { getServiceStatus } from '../src/index';

describe('marketplace-api sanity check', () => {
  it('returns ok service status', () => {
    expect(getServiceStatus()).toEqual({
      service: 'marketplace-api',
      status: 'ok',
    });
  });
});
