const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dayMonth = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });

function isSameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  );
}

/** "Hoje, 11:17" · "Ontem, 09:02" · "12 de nov., 18:40" */
export function formatRelativeDateTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  const prefix = isSameDay(date, now)
    ? 'Hoje'
    : isSameDay(date, yesterday)
      ? 'Ontem'
      : dayMonth.format(date);

  return `${prefix}, ${time.format(date)}`;
}

const mediumDate = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });

/** "24 de nov. de 2026 às 10:42" — fits on the right side of a detail row. */
export function formatMediumDateTime(iso: string): string {
  const date = new Date(iso);
  return `${mediumDate.format(date)} às ${time.format(date)}`;
}
