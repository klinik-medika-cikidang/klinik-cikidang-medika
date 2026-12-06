import type { createClient } from '@/lib/supabase/client';
import {
  cancellationOrFilter,
  PAYMENT_CANCELLATION_CASH_COLUMNS,
  type PaymentCancellationCashRow,
} from '@/lib/payment-cancellation';

type SupabaseBrowserClient = ReturnType<typeof createClient>;

const PAGE_SIZE = 1000;

/**
 * Payment cancellations with any cash event inside [start, end], or all of them when the
 * range is null. Paged and ordered by id so a long range is never cut at the PostgREST row
 * limit. Throws the Supabase error: a cash figure without its cancellations would be wrong.
 */
export async function loadPaymentCancellations<T extends PaymentCancellationCashRow = PaymentCancellationCashRow>(
  supabase: SupabaseBrowserClient,
  range: { start: string; end: string } | null,
  columns: string = PAYMENT_CANCELLATION_CASH_COLUMNS
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; ; page++) {
    let query = supabase
      .from('payment_cancellations')
      .select(columns)
      .order('id', { ascending: true })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (range) query = query.or(cancellationOrFilter(range.start, range.end));
    const { data, error } = await query;
    if (error) throw error;
    const chunk = (data as unknown as T[] | null) ?? [];
    rows.push(...chunk);
    if (chunk.length < PAGE_SIZE) return rows;
  }
}
