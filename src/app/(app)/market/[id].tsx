import { useLocalSearchParams } from 'expo-router';

import { CoinDetailView } from '@/features/market/components/CoinDetailView';

/** Coin detail, opened from the Mercado list, search or "Em alta". */
export default function CoinDetailScreen() {
  const { id, name, symbol, image } = useLocalSearchParams<{
    id: string;
    name?: string;
    symbol?: string;
    image?: string;
  }>();

  return <CoinDetailView id={id} initial={{ name, symbol, image }} />;
}
