import type { ImageSource } from 'expo-image';

export type DepositAssetId = 'USDT' | 'EURC';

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
    label: 'USDT (Dólar americano)',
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
];

export function getDepositAsset(id: string | undefined): DepositAsset {
  return DEPOSIT_ASSETS.find((a) => a.id === id) ?? DEPOSIT_ASSETS[0]!;
}
