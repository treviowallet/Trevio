import type { CryptoNetwork } from '@/features/wallet/api';

type NetworkInfo = {
  label: string;
  explorerName: string;
  /** Block explorer page for a transaction hash. */
  explorerUrl: (hash: string) => string;
};

export const NETWORKS: Record<CryptoNetwork, NetworkInfo> = {
  solana: {
    label: 'Solana',
    explorerName: 'Solscan',
    explorerUrl: (hash) => `https://solscan.io/tx/${hash}`,
  },
  base: {
    label: 'Base',
    explorerName: 'BaseScan',
    explorerUrl: (hash) => `https://basescan.org/tx/${hash}`,
  },
  tron: {
    label: 'Tron',
    explorerName: 'Tronscan',
    explorerUrl: (hash) => `https://tronscan.org/#/transaction/${hash}`,
  },
  ethereum: {
    label: 'Ethereum',
    explorerName: 'Etherscan',
    explorerUrl: (hash) => `https://etherscan.io/tx/${hash}`,
  },
  polygon: {
    label: 'Polygon',
    explorerName: 'PolygonScan',
    explorerUrl: (hash) => `https://polygonscan.com/tx/${hash}`,
  },
};

/** "4sGjMW1sUn...6gHyN2k" — long hashes, shortened for display. */
export function shortHash(hash: string): string {
  return hash.length > 20 ? `${hash.slice(0, 10)}...${hash.slice(-8)}` : hash;
}
