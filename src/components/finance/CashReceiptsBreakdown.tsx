import React from 'react';
import { cn, formatRupiah } from '@/lib/utils';
import type { CashReceiptsBreakdown as CashReceiptsBreakdownData } from '@/lib/revenue-recap';

interface CashReceiptsBreakdownProps {
  breakdown: Omit<CashReceiptsBreakdownData, 'total'>;
  className?: string;
}

// F-026: where "Total Penerimaan Kas" came from. Only "Tunai pasien" reaches the drawer;
// transfers and kapitasi land in the bank. Same row layout as ExpenseScopeBreakdown.
export function CashReceiptsBreakdown({ breakdown, className }: CashReceiptsBreakdownProps) {
  const rows = [
    { label: 'Tunai pasien', value: breakdown.tunai, dot: 'bg-teal-600' },
    { label: 'Transfer pasien', value: breakdown.transfer, dot: 'bg-indigo-500' },
    { label: 'Kapitasi BPJS', value: breakdown.kapitasi, dot: 'bg-emerald-600' },
    { label: 'Pemasukan lain', value: breakdown.lainnya, dot: 'bg-slate-400' },
  ];
  return (
    <dl className={cn('space-y-0.5 text-[11px]', className)}>
      {rows.map((row) => (
        <div key={row.label} className="flex flex-wrap items-center justify-between gap-x-2">
          <dt className="flex items-center gap-1.5 min-w-0 text-slate-600 font-medium">
            <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', row.dot)} aria-hidden="true" />
            {row.label}
          </dt>
          <dd className="ml-auto font-mono tabular-nums font-semibold text-slate-800">{formatRupiah(row.value)}</dd>
        </div>
      ))}
    </dl>
  );
}
