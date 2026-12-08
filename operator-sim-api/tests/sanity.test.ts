import { getServiceStatus } from '../src/index';

describe('operator-sim-api sanity check', () => {
  it('returns ok service status', () => {
    expect(getServiceStatus()).toEqual({
      service: 'operator-sim-api',
      status: 'ok',
    });
  });
});
