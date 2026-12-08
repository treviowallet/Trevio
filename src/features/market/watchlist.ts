import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/** Enough to draw a row/header without waiting for the API. */
export type CoinRef = {
  id: string;
  name: string;
  symbol: string;
  image: string | null;
};

export type AlertDirection = 'above' | 'below';

export type PriceAlert = {
  id: string;
  coin: CoinRef;
  /** USD price that fires the alert */
  target: number;
  /** Fires when the price goes above / falls below the target. */
  direction: AlertDirection;
  createdAt: number;
};

type WatchlistState = {
  /** Favorite coins, most recent first. */
  favorites: CoinRef[];
  alerts: PriceAlert[];
  toggleFavorite: (coin: CoinRef) => boolean;
  addAlert: (coin: CoinRef, target: number, currentPrice: number) => PriceAlert;
  removeAlert: (id: string) => void;
};

/** The direction follows from where the target sits relative to today's price. */
export function directionFor(target: number, currentPrice: number): AlertDirection {
  return target >= currentPrice ? 'above' : 'below';
}

export function isAlertHit(alert: PriceAlert, price: number): boolean {
  return alert.direction === 'above' ? price >= alert.target : price <= alert.target;
}

/**
 * Favorites and price alerts, kept on the device (AsyncStorage) so they
 * survive restarts. Nothing here leaves the phone.
 */
export const useWatchlist = create<WatchlistState>()(
  persist(
    (set, get) => ({
      favorites: [],
      alerts: [],
      toggleFavorite: (coin) => {
        const exists = get().favorites.some((f) => f.id === coin.id);
        set({
          favorites: exists
            ? get().favorites.filter((f) => f.id !== coin.id)
            : [coin, ...get().favorites],
        });
        return !exists;
      },
      addAlert: (coin, target, currentPrice) => {
        const alert: PriceAlert = {
          id: `${coin.id}-${Date.now()}`,
          coin,
          target,
          direction: directionFor(target, currentPrice),
          createdAt: Date.now(),
        };
        set({ alerts: [...get().alerts, alert] });
        return alert;
      },
      removeAlert: (id) => set({ alerts: get().alerts.filter((a) => a.id !== id) }),
    }),
    {
      name: 'trevio.market.watchlist',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ favorites, alerts }) => ({ favorites, alerts }),
    },
  ),
);

export function useIsFavorite(id: string): boolean {
  return useWatchlist((s) => s.favorites.some((f) => f.id === id));
}
