import type { ImageSource } from 'expo-image';

/** One account per currency; the Home balance shows the selected one. */
export type AccountCurrency = 'USD' | 'EUR' | 'BRL';

export type AccountInfo = {
  id: AccountCurrency;
  /** "dólar" — used in "Conta em dólar". */
  name: string;
  flag: ImageSource;
};

/** Tap order of the currency pill on the Home. */
export const ACCOUNTS: AccountInfo[] = [
  { id: 'USD', name: 'dólar', flag: require('@/assets/images/home/flag-us.png') },
  { id: 'EUR', name: 'euro', flag: require('@/assets/images/flags/eu.png') },
  { id: 'BRL', name: 'real', flag: require('@/assets/images/flags/br.jpg') },
];

export function getAccount(id: AccountCurrency): AccountInfo {
  return ACCOUNTS.find((a) => a.id === id) ?? ACCOUNTS[0]!;
}

export function nextAccount(id: AccountCurrency): AccountInfo {
  const index = ACCOUNTS.findIndex((a) => a.id === id);
  return ACCOUNTS[(index + 1) % ACCOUNTS.length]!;
}
