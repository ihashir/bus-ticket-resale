export interface ServiceStatus {
  service: string;
  status: 'ok';
}

export function getServiceStatus(): ServiceStatus {
  return {
    service: 'operator-sim-api',
    status: 'ok',
  };
}
