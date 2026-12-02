import type { ImageSource } from 'expo-image';

export type DepositAssetId = 'USDT' | 'EURC' | 'BRL';

export type DepositAsset = {
  id: DepositAssetId;
  /** Row label on "O que você quer comprar?" */
  label: string;
  /** Chip label next to the received amount */
  ticker: string;
  /** Fiat the stablecoin tracks, for "Cotação do {fiatName}" */
  fiatName: string;
  /** Currency sign shown before the received amount */
  sign: string;
  flag: ImageSource;
};

export const BRL_FLAG: ImageSource = require('@/assets/images/flags/br.jpg');

export const DEPOSIT_ASSETS: DepositAsset[] = [
  {
    id: 'USDT',
    label: 'Dólar americano',
    ticker: 'USDT',
    fiatName: 'dólar',
    sign: '$',
    flag: require('@/assets/images/flags/us.jpg'),
  },
  {
    id: 'EURC',
    label: 'Euro',
    ticker: 'EURC',
    fiatName: 'euro',
    sign: '€',
    flag: require('@/assets/images/flags/eu.png'),
  },
  {
    // Pix in reais straight into the BRL account: 1:1, no conversion.
    id: 'BRL',
    label: 'Real brasileiro',
    ticker: 'BRL',
    fiatName: 'real',
    sign: 'R$',
    flag: BRL_FLAG,
  },
];

/** Reais bought with reais: nothing to convert, no quote to show. */
export function isSameCurrency(id: DepositAssetId): boolean {
  return id === 'BRL';
}

export function getDepositAsset(id: string | undefined): DepositAsset {
  return DEPOSIT_ASSETS.find((a) => a.id === id) ?? DEPOSIT_ASSETS[0]!;
}
