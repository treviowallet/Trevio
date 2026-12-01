import type { Transaction } from '@/features/wallet/api';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function daysAgo(days: number, hours: number, minutes: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}

function monthsAgo(months: number, day: number, hours: number, minutes: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() - months, day);
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}

const SOLANA_WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const BASE_WALLET = '0x8a12b4c9e7f0a1b2c3d4e5f60718293a4b5cd45f';
const SOLANA_WALLET_2 = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const ALEXANDRE = {
  key: 'alexandre.silva@email.com',
  institution: 'Banco Inter',
  document: '***.482.917-**',
};
const OWN_NUBANK = { institution: 'Nubank', document: '***.123.456-**' };
const CARD = { last4: '4821' };

/** Mock rail details (Pix, on-chain, card) per transaction. */
const EXTRAS: Record<string, Partial<Transaction>> = {
  t1: { pix: { ...ALEXANDRE, endToEndId: 'E332646682026112410425ee82964a04' }, feeBRL: '0.00' },
  t2: { pix: { ...OWN_NUBANK, endToEndId: 'E00416968202611241117a3f9c2d8e15' }, feeBRL: '0.00' },
  t3: {
    crypto: {
      network: 'solana',
      hash: '4sGjMW1sUnHzSxGspuhpqLDx6wiyjNtZAMdL4VZHirAn7yMhV9TbJ2nKpQxa3LuS5ZfPq8rCwXeD1mBvT6gHyN2k',
    },
  },
  t4: { card: CARD, feeBRL: '0.00' },
  t5: {
    pix: {
      key: '+55 11 98765-4321',
      institution: 'Itaú Unibanco',
      document: '***.735.204-**',
      endToEndId: 'E182366202026101409305bc71d03f19',
    },
    feeBRL: '0.00',
  },
  t6: { card: CARD, feeBRL: '0.00' },
  t7: { pix: { ...ALEXANDRE, endToEndId: 'E332646682026082111155ad41b7c2e8' }, feeBRL: '0.00' },
  t8: { pix: { ...OWN_NUBANK, endToEndId: 'E00416968202608121117c84e6a1f203' }, feeBRL: '0.00' },
  t9: {
    crypto: {
      network: 'base',
      hash: '0x3f9a7c2e41b8d6059e1f4a7b3c8d2e6f0a9b1c4d7e2f5a8b0c3d6e9f1a4b7c2d',
    },
  },
  t10: {
    crypto: {
      network: 'solana',
      hash: '2ZE7Rm4bWkXcVpL9sQyN8tHfJ3aDu6gKoBi1eC5rTzMxPv7nYwS4dQjLh2FkGtAs9UpRcVbX3mNe8WyHqJ6ZoT1',
      networkFee: '0.01',
    },
  },
};

/**
 * MOCK transaction history (newest first), shaped like the Figma
 * "Transações" frame: people, merchants and raw wallet addresses.
 */
export async function getTransactions(): Promise<Transaction[]> {
  await delay(450);
  const tx = (
    id: string,
    title: string,
    createdAt: string,
    direction: Transaction['direction'],
    kind: Transaction['kind'],
    amount: string,
    fiatAmount: string,
  ): Transaction => ({ id, title, createdAt, direction, kind, amount, token: 'USDT', fiatAmount, status: 'completed' });

  return [
    tx('t1', 'Alexandre Silva', daysAgo(0, 11, 15), 'out', 'transfer', '36.67', '184.36'),
    tx('t2', 'Lucas Andrade', daysAgo(0, 11, 17), 'in', 'deposit', '36.67', '184.36'),
    tx('t3', SOLANA_WALLET, daysAgo(1, 15, 45), 'in', 'transfer', '50.00', '255.00'),
    tx('t4', 'iFood Restaurantes', daysAgo(6, 20, 2), 'out', 'purchase', '18.40', '92.20'),
    tx('t5', 'Mariana Costa', monthsAgo(1, 14, 9, 30), 'in', 'transfer', '120.00', '612.00'),
    tx('t6', 'Uber', monthsAgo(1, 3, 22, 10), 'out', 'purchase', '9.85', '50.24'),
    tx('t7', 'Alexandre Silva', monthsAgo(3, 21, 11, 15), 'out', 'transfer', '36.67', '184.36'),
    tx('t8', 'Lucas Andrade', monthsAgo(3, 12, 11, 17), 'in', 'deposit', '36.67', '184.36'),
    tx('t9', BASE_WALLET, monthsAgo(3, 2, 15, 45), 'in', 'transfer', '50.00', '255.00'),
    tx('t10', SOLANA_WALLET_2, daysAgo(3, 9, 20), 'out', 'transfer', '20.00', '100.60'),
  ]
    .map((t) => ({ ...t, ...EXTRAS[t.id] }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
