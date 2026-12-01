import type { AccountCurrency } from '@/features/accounts/currencies';

/**
 * MOCK wallet API. Same pattern as onboarding/api.ts: canned data with fake
 * latency; swap the bodies for real HTTP calls later, keep the signatures.
 */

export type TransactionDirection = 'in' | 'out';

/** Pix deposit (buying stablecoins), wallet transfer or card purchase. */
export type TransactionKind = 'deposit' | 'transfer' | 'purchase';

export type PixDetails = {
  /** The recipient's (or payer's) Pix key: e-mail, phone, CPF or random key.
   *  Absent for deposits, which are paid by QR code. */
  key?: string;
  /** BCB end-to-end identifier (32 chars, starts with "E"). */
  endToEndId: string;
  /** Counterparty's bank (for deposits: the bank the money came from). */
  institution?: string;
  /** Counterparty's CPF/CNPJ, already masked by the API ("***.123.456-**"). */
  document?: string;
};

export type CryptoNetwork = 'solana' | 'base' | 'tron' | 'ethereum' | 'polygon';

/** On-chain stablecoin transfer (to or from an external wallet). */
export type CryptoDetails = {
  network: CryptoNetwork;
  /** Transaction hash / signature on that network. */
  hash: string;
  /** Network fee in token units — only known (and shown) when we sent it. */
  networkFee?: string;
};

export type CardDetails = {
  /** Last 4 digits of the Trevio card used. */
  last4: string;
};

export type Transaction = {
  id: string;
  title: string;
  /** ISO timestamp */
  createdAt: string;
  direction: TransactionDirection;
  kind: TransactionKind;
  /** Decimal string in token units */
  amount: string;
  /** Token ticker, e.g. "USDT" */
  token: string;
  /** Decimal string in BRL */
  fiatAmount: string;
  status: 'completed' | 'pending';
  /** Present when the money moved via Pix. */
  pix?: PixDetails;
  /** Present for on-chain transfers. */
  crypto?: CryptoDetails;
  /** Present for card purchases. */
  card?: CardDetails;
  /** Trevio fee in BRL for the USDT ↔ real conversion ("0.00" = free). */
  feeBRL?: string;
};

export type WalletSummary = {
  /** Balance of each currency account, decimal string in that currency. */
  balances: Record<AccountCurrency, string>;
  /** 24h change in percent */
  change24h: number;
  recentTransactions: Transaction[];
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function todayAt(hours: number, minutes: number): string {
  const d = new Date();
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}

/** Figma "Página inicial": R$ 0.00 balance, +3.5%, two sample transactions. */
export async function getWalletSummary(): Promise<WalletSummary> {
  await delay(500);
  return {
    balances: { USD: '0.00', EUR: '0.00', BRL: '0.00' },
    change24h: 3.5,
    recentTransactions: [
      {
        id: 'tx_1',
        title: 'Lucas Andrade',
        createdAt: todayAt(11, 17),
        direction: 'in',
        kind: 'deposit',
        pix: {
          endToEndId: 'E00416968202611241117a3f9c2d8e15',
          institution: 'Nubank',
          document: '***.123.456-**',
        },
        feeBRL: '0.00',
        amount: '36.67',
        token: 'USDT',
        fiatAmount: '184.36',
        status: 'completed',
      },
      {
        id: 'tx_2',
        title: 'iFood Restaurantes',
        createdAt: todayAt(11, 15),
        direction: 'out',
        kind: 'purchase',
        card: { last4: '4821' },
        feeBRL: '0.00',
        amount: '36.67',
        token: 'USDT',
        fiatAmount: '184.36',
        status: 'completed',
      },
    ],
  };
}
