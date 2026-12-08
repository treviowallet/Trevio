import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { toast } from '@/design-system';

import { getMarkets } from './api/market';
import { formatPrice } from './format';
import { marketKeys } from './queries';
import { isAlertHit, useWatchlist } from './watchlist';

const CHECK_MS = 60_000;
const ALERT_TOAST_MS = 4000;

/**
 * Checks price alerts once a minute while the app is in the foreground, from
 * anywhere in the signed-in app. A hit shows a toast with a haptic and the
 * alert is removed (one-shot). Alerts with the app closed would need push
 * notifications from a backend.
 */
export function usePriceAlertWatcher() {
  const alerts = useWatchlist((s) => s.alerts);
  const removeAlert = useWatchlist((s) => s.removeAlert);
  const ids = [...new Set(alerts.map((a) => a.coin.id))];

  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);

  const prices = useQuery({
    queryKey: [...marketKeys.coins(ids), 'alerts'],
    queryFn: ({ signal }) => getMarkets({ ids, perPage: ids.length }, signal),
    enabled: ids.length > 0 && active,
    staleTime: CHECK_MS / 2,
    refetchInterval: active ? CHECK_MS : false,
  });

  useEffect(() => {
    if (!prices.data) return;
    const byId = new Map(prices.data.map((c) => [c.id, c.price]));
    const hit = useWatchlist
      .getState()
      .alerts.find((a) => {
        const price = byId.get(a.coin.id);
        return price != null && isAlertHit(a, price);
      });
    if (!hit) return;
    // One at a time: the next check (or this effect re-running) picks up the rest.
    removeAlert(hit.id);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast.success(
      `${hit.coin.symbol} ${hit.direction === 'above' ? 'subiu para' : 'caiu para'} ${formatPrice(byId.get(hit.coin.id)!, true)}`,
      ALERT_TOAST_MS,
    );
  }, [prices.data, alerts, removeAlert]);
}
