import type { Transaction } from '@/features/wallet/api';

export type TransactionSection = {
  key: string;
  /** null for the current month (shown without a header, as in Figma). */
  title: string | null;
  data: Transaction[];
};

const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long' });
const monthYear = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Groups newest-first transactions by month. The current month has no header;
 * older months are titled ("Agosto"), with the year when it isn't this year.
 */
export function groupByMonth(items: Transaction[], now = new Date()): TransactionSection[] {
  const sections: TransactionSection[] = [];
  for (const tx of items) {
    const d = new Date(tx.createdAt);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    let section = sections[sections.length - 1];
    if (!section || section.key !== key) {
      const isCurrent = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
      const sameYear = d.getFullYear() === now.getFullYear();
      section = {
        key,
        title: isCurrent ? null : capitalize((sameYear ? monthName : monthYear).format(d)),
        data: [],
      };
      sections.push(section);
    }
    section.data.push(tx);
  }
  return sections;
}

/** Accent/case-insensitive match on the counterparty name. */
export function matchesQuery(tx: Transaction, query: string): boolean {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  const q = norm(query.trim());
  return q === '' || norm(tx.title).includes(q);
}

export type TransactionFilter = 'all' | Transaction['kind'];

/** Chips under the search, in display order. */
export const TRANSACTION_FILTERS = [
  { value: 'all', label: 'Todas' },
  { value: 'deposit', label: 'Depósitos' },
  { value: 'transfer', label: 'Transferências' },
  { value: 'purchase', label: 'Compras' },
] as const satisfies readonly { value: TransactionFilter; label: string }[];

export function matchesFilter(tx: Transaction, filter: TransactionFilter): boolean {
  return filter === 'all' || tx.kind === filter;
}
