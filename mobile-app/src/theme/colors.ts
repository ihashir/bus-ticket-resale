export const COLORS = {
  navy: '#0F172A',
  navySoft: '#1E293B',
  canvas: '#F8FAFC',
  surface: '#FFFFFF',
  border: '#E2E8F0',
  emerald: '#059669',
  emeraldSoft: '#ECFDF5',
  amber: '#D97706',
  amberSoft: '#FFFBEB',
  red: '#DC2626',
  redSoft: '#FEF2F2',
  slateText: '#334155',
  mutedText: '#64748B',
  white: '#FFFFFF',
};

export function formatCountdown(seconds: number): string {
  if (seconds <= 0) {
    return 'Expired';
  }
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${hrs}h ${mins}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function formatDepartureTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function operatorDisplayName(operatorId: string): string {
  if (operatorId === 'OP-DW') {
    return 'Daewoo Express';
  }
  if (operatorId === 'OP-FM') {
    return 'Faisal Movers';
  }
  if (operatorId === 'OP-SW') {
    return 'Skyways';
  }
  return operatorId;
}
