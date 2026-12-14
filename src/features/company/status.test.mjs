import assert from 'node:assert/strict';
import test from 'node:test';

import { expenseStatusLabel, isTerminalExpenseStatus } from './status.ts';

test('labels every declared expense status', () => {
  const expected = {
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
  for (const [status, label] of Object.entries(expected)) {
    assert.equal(expenseStatusLabel(status), label, status);
  }
});

test('shows unexpected statuses instead of guessing success', () => {
  assert.equal(expenseStatusLabel('SOMETHING_NEW'), 'Estado desconhecido');
  assert.equal(isTerminalExpenseStatus('SOMETHING_NEW'), false);
});

test('only final decisions stop tracking', () => {
  for (const status of ['CONFIRMED', 'DECLINED', 'CANCELLED', 'FAILED']) {
    assert.equal(isTerminalExpenseStatus(status), true, status);
  }
  for (const status of ['REQUESTED', 'APPROVED', 'SUBMITTING', 'SUBMITTED', 'PENDING']) {
    assert.equal(isTerminalExpenseStatus(status), false, status);
  }
});
