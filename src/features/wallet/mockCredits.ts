/**
 * MOCK money arrivals, until the backend pushes real events. Used by the
 * Pix settlement mock and by the development-only "long-press the balance"
 * shortcut on the Home.
 */
import type { Transaction } from './api';

const SENDERS = [
  { name: 'Mariana Costa', institution: 'Itaú Unibanco', document: '***.735.204-**' },
  { name: 'Alexandre Silva', institution: 'Banco Inter', document: '***.482.917-**' },
  { name: 'João Pedro Silva', institution: 'Nubank', document: '***.277.568-**' },
];

const randomId = () => Math.random().toString(36).slice(2, 10);
const endToEnd = () =>
  `E${Date.now()}${randomId()}${randomId()}`.slice(0, 32).padEnd(32, '0');

/** An incoming Pix from someone, credited as USDT. */
export function mockIncomingTransfer(): Transaction {
  const sender = SENDERS[Math.floor(Math.random() * SENDERS.length)]!;
  const cents = 1000 + Math.floor(Math.random() * 120000); // 10,00 … 1.210,00
  const amount = `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
  const fiatCents = Math.round(cents * 5.03);
  return {
    id: `in_${randomId()}`,
    title: sender.name,
    createdAt: new Date().toISOString(),
    direction: 'in',
    kind: 'transfer',
    amount,
    token: 'USDT',
    fiatAmount: `${Math.floor(fiatCents / 100)}.${String(fiatCents % 100).padStart(2, '0')}`,
    status: 'completed',
    pix: { endToEndId: endToEnd(), institution: sender.institution, document: sender.document },
    feeBRL: '0.00',
  };
}
