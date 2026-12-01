/**
 * MOCK send API (recipient lookup + recent recipients). Same pattern as the
 * other mocks: canned data with a little latency; swap the bodies for real
 * calls later and keep the signatures.
 */
import type { ImageSource } from 'expo-image';

import type { Transaction } from '@/features/wallet/api';
import { NETWORKS } from '@/lib/crypto/networks';
import { formatCounterparty } from '@/lib/format/counterparty';

import { isWalletKey, networkForKey, type KeyType } from './keys';

export type Recipient = {
  /** The key as typed / formatted for display ("(11) 90000-0000", "0x8a12…"). */
  key: string;
  keyType: KeyType;
  name: string;
  /** Masked CPF/CNPJ, when the bank shares it. */
  document?: string;
  /** Bank (Pix) or network (wallet). */
  institution: string;
  institutionLogo?: ImageSource;
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const WISE = require('@/assets/images/banks/wise.png');

/** Looks up who a Pix key / wallet belongs to (DICT for Pix, nothing for wallets). */
export async function resolveRecipient(key: string, keyType: KeyType): Promise<Recipient> {
  await delay(450);
  if (isWalletKey(keyType)) {
    const network = NETWORKS[networkForKey(keyType)!];
    return {
      key,
      keyType,
      name: formatCounterparty(key),
      institution: `Rede ${network.label}`,
    };
  }
  return {
    key,
    keyType,
    name: 'Lucas Andrade',
    document: '•••.•••.123-45',
    institution: 'Wise',
    institutionLogo: WISE,
  };
}

/** People you sent to before. */
export async function getRecentRecipients(): Promise<Recipient[]> {
  await delay(300);
  return [
    {
      key: '(11) 90000-0000',
      keyType: 'phone',
      name: 'Lucas Andrade',
      document: '•••.•••.123-45',
      institution: 'Wise',
      institutionLogo: WISE,
    },
    {
      key: 'alexandre.silva@email.com',
      keyType: 'email',
      name: 'Alexandre Silva',
      document: '•••.•••.917-82',
      institution: 'Banco Inter',
    },
  ];
}

const randomFrom = (alphabet: string, length: number) =>
  Array.from({ length }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export type SendTransferInput = {
  recipient: Recipient;
  /** Amount leaving the account, decimal string in `token` units. */
  amount: string;
  token: 'USDT' | 'EURC' | 'BRL';
  /** BRL equivalent (the recipient's amount for Pix). */
  fiatAmount: string;
  feeBRL: string;
};

/**
 * MOCK: settles a transfer after a short wait and returns it as a transaction
 * (Pix: end-to-end ID; wallet: tx hash on its network).
 */
export async function sendTransfer(input: SendTransferInput): Promise<Transaction> {
  await delay(2200);
  const { recipient } = input;
  const network = networkForKey(recipient.keyType);
  return {
    id: `out_${Date.now()}`,
    title: isWalletKey(recipient.keyType) ? recipient.key : recipient.name,
    createdAt: new Date().toISOString(),
    direction: 'out',
    kind: 'transfer',
    amount: input.amount,
    token: input.token,
    fiatAmount: input.fiatAmount,
    status: 'completed',
    feeBRL: input.feeBRL,
    ...(network
      ? {
          crypto: {
            network,
            hash:
              network === 'solana'
                ? randomFrom(BASE58, 88)
                : network === 'tron'
                  ? randomFrom('0123456789abcdef', 64)
                  : `0x${randomFrom('0123456789abcdef', 64)}`,
            networkFee: '0.01',
          },
        }
      : {
          pix: {
            key: recipient.key,
            endToEndId: `E${randomFrom('0123456789', 22)}${randomFrom('abcdef0123456789', 9)}`,
            institution: recipient.institution,
            document: recipient.document,
          },
        }),
  };
}
