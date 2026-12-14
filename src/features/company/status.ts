import type { ExpenseStatus } from './api';

/** A decision is terminal when the backend will not change it again. */
export const expenseTerminalStatuses: ExpenseStatus[] = [
  'CONFIRMED',
  'DECLINED',
  'CANCELLED',
  'FAILED',
];

const labels: Record<string, string> = {
  REQUESTED: 'Solicitada',
  APPROVED: 'Aprovada',
  SUBMITTING: 'Enviando',
  SUBMITTED: 'Enviada',
  CONFIRMED: 'Confirmada',
  DECLINED: 'Recusada',
  CANCELLED: 'Cancelada',
  FAILED: 'Falhou',
  PENDING: 'Pendente',
  UNKNOWN: 'Desconhecido',
};

/**
 * The API may add statuses before the app is updated, so an unknown value is
 * shown as such instead of being treated as success or silently hidden.
 */
export function expenseStatusLabel(status: string) {
  return labels[status] ?? 'Estado desconhecido';
}

export function isTerminalExpenseStatus(status: string) {
  return expenseTerminalStatuses.includes(status as ExpenseStatus);
}
