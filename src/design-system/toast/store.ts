import { create } from 'zustand';

export type ToastVariant = 'success' | 'error';

export type ToastItem = {
  id: number;
  message: string;
  variant: ToastVariant;
  /** ms before it hides itself */
  duration: number;
};

type ToastState = {
  current: ToastItem | null;
  show: (message: string, variant: ToastVariant, duration?: number) => void;
  hide: (id?: number) => void;
};

const DEFAULT_DURATION = 2200;
let nextId = 1;

/**
 * One toast at a time: a new one replaces the current one (feedback is about
 * the latest action, so stacking would only add noise).
 */
export const useToastStore = create<ToastState>()((set, get) => ({
  current: null,
  show: (message, variant, duration = DEFAULT_DURATION) =>
    set({ current: { id: nextId++, message, variant, duration } }),
  hide: (id) => {
    const current = get().current;
    if (!current || (id !== undefined && current.id !== id)) return;
    set({ current: null });
  },
}));

/** Imperative API — call from anywhere (handlers, mutations, non-React code). */
export const toast = {
  success: (message: string, duration?: number) =>
    useToastStore.getState().show(message, 'success', duration),
  error: (message: string, duration?: number) =>
    useToastStore.getState().show(message, 'error', duration),
  hide: () => useToastStore.getState().hide(),
};
