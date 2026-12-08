export interface ServiceStatus {
  service: string;
  status: 'ok';
}

export function getServiceStatus(): ServiceStatus {
  return {
    service: 'marketplace-api',
    status: 'ok',
  };
}
