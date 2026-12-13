import type { PaymentCancellation } from '@/types/database';
import { computeVisitRevenue, getErrorMessage, isSettledVisit, isTransferPayment } from '@/lib/utils';
import {
  drawerCashEntries,
  getVisitCashEvents,
  type CashDateVisit,
  type DrawerCashEntry,
  type VisitCashEvent,
} from '@/lib/cash-date';

// F-025: a cancelled payment stays on the day and method it was received and is reversed
// on tanggal_batal with the same method. Both events come from the cancellation row, so
// the reset visit row carries no cash and days before the cancellation keep their figures.

export const CANCELLABLE_PAYMENT_STATUSES = ['Lunas', 'Piutang'] as const;
export const CANCEL_REASON_MIN_LENGTH = 5;
export const CANCEL_REASON_MAX_LENGTH = 500;

export const NOT_OWNER_MESSAGE = 'Hanya pemilik klinik yang dapat membatalkan pembayaran.';
export const SESSION_MISSING_MESSAGE = 'Sesi login tidak ditemukan. Silakan masuk ulang.';
export const NOTHING_TO_CANCEL_MESSAGE = 'Kunjungan ini tidak memiliki pembayaran yang bisa dibatalkan.';
export const STALE_CANCELLATION_MESSAGE =
  'Data pembayaran kunjungan ini baru saja berubah. Muat ulang antrean lalu coba lagi.';

/**
 * Why Batal Antrean is refused for a visit that holds received money (REQ-025-03.4). The
 * owner is pointed to Batalkan Pembayaran; dokter_admin cannot use it, so is sent to the owner.
 * A paid visit sent back to Menunggu Kasir has no Batalkan Pembayaran button until it is
 * settled again (design section 15), so `canCancelPayment` false points the owner to the cashier.
 */
export function paidVisitCancelQueueMessage(isOwner: boolean, canCancelPayment = true): string {
  if (!isOwner) {
    return 'Kunjungan ini sudah menerima pembayaran, jadi tidak bisa dibatalkan. Selesaikan sisa tagihannya di kasir, atau minta pemilik klinik membatalkan pembayarannya.';
  }
  return canCancelPayment
    ? 'Kunjungan ini sudah menerima pembayaran. Batalkan pembayarannya dulu dengan tombol Batalkan Pembayaran, lalu batalkan antrean.'
    : 'Kunjungan ini sudah menerima pembayaran dan sedang menunggu kasir lagi. Selesaikan pembayarannya di kasir dulu, lalu batalkan pembayarannya dengan tombol Batalkan Pembayaran.';
}

/** Columns the cash rules read from a payment_cancellations row. */
export type PaymentCancellationCashRow = Pick<
  PaymentCancellation,
  | 'visit_id'
  | 'tanggal_batal'
  | 'jenis_pasien'
  | 'tanggal_bayar'
  | 'metode_bayar'
  | 'nominal_bayar'
  | 'tanggal_pelunasan'
  | 'metode_pelunasan'
  | 'nominal_pelunasan'
>;

export const PAYMENT_CANCELLATION_CASH_COLUMNS =
  'id, visit_id, tanggal_batal, jenis_pasien, tanggal_bayar, metode_bayar, nominal_bayar, tanggal_pelunasan, metode_pelunasan, nominal_pelunasan';

export interface CancellablePayment {
  /** All money received for the visit; the amount cancel_visit_payment expects. */
  total: number;
  events: VisitCashEvent[];
}

const normalizeMethod = (method: string | null | undefined): 'Tunai' | 'TF' =>
  isTransferPayment(method) ? 'TF' : 'Tunai';

/**
 * Money a cancellation of this visit would reverse, or null when there is none.
 * Mirrors public.cancel_visit_payment: only Lunas and Piutang, and only money received,
 * computed with the same getVisitCashEvents the reports use.
 */
export function getCancellablePayment(v: CashDateVisit): CancellablePayment | null {
  const status = (v.status_pembayaran || '').trim();
  if (!(CANCELLABLE_PAYMENT_STATUSES as readonly string[]).includes(status)) return null;
  const events = getVisitCashEvents(v).map((e) => ({ ...e, method: normalizeMethod(e.method) }));
  const total = events.reduce((sum, e) => sum + e.amount, 0);
  if (total <= 0) return null;
  return { total, events };
}

/**
 * The cash columns cancel_visit_payment writes for this visit on `tanggalBatal`. Used by
 * tests to keep the TypeScript and SQL rules in step; the database computes its own copy.
 */
export function buildCancellationFromVisit(
  v: CashDateVisit & { id: string },
  tanggalBatal: string
): PaymentCancellationCashRow | null {
  if (!getCancellablePayment(v)) return null;
  // Same steps as the SQL function, line by line.
  const total = computeVisitRevenue(v);
  const outstanding = v.status_pembayaran === 'Piutang' ? Number(v.piutang_nominal) || 0 : 0;
  const received = Math.max(0, total - outstanding);
  const later = v.tanggal_pelunasan ? Math.min(Math.max(Number(v.nominal_pelunasan) || 0, 0), received) : 0;
  return {
    visit_id: v.id,
    tanggal_batal: tanggalBatal,
    jenis_pasien: (v.jenis_pasien as PaymentCancellation['jenis_pasien']) ?? null,
    tanggal_bayar: v.tanggal_bayar || v.tanggal_periksa,
    metode_bayar: normalizeMethod(v.jenis_pembayaran),
    nominal_bayar: received - later,
    tanggal_pelunasan: later > 0 ? v.tanggal_pelunasan ?? null : null,
    metode_pelunasan: later > 0 ? normalizeMethod(v.metode_pelunasan || v.jenis_pembayaran) : null,
    nominal_pelunasan: later > 0 ? later : null,
  };
}

export interface CancellationCashEvent extends VisitCashEvent {
  /** 'original' is the money as received; 'reversal' takes it out on tanggal_batal. */
  kind: 'original' | 'reversal';
}

/** Signed cash events of one cancellation: the original receipts, then their reversals. */
export function cancellationCashEvents(c: PaymentCancellationCashRow): CancellationCashEvent[] {
  const parts: { date: string; amount: number; method: 'Tunai' | 'TF' }[] = [];
  const first = Number(c.nominal_bayar) || 0;
  if (first > 0) parts.push({ date: c.tanggal_bayar, amount: first, method: normalizeMethod(c.metode_bayar) });
  const payoff = Number(c.nominal_pelunasan) || 0;
  if (payoff > 0 && c.tanggal_pelunasan) {
    parts.push({ date: c.tanggal_pelunasan, amount: payoff, method: normalizeMethod(c.metode_pelunasan) });
  }
  return [
    ...parts.map((p) => ({ ...p, kind: 'original' as const })),
    ...parts.map((p) => ({ date: c.tanggal_batal, amount: -p.amount, method: p.method, kind: 'reversal' as const })),
  ];
}

const inRange = (date: string, start?: string | null, end?: string | null) =>
  (!start || date >= start) && (!end || date <= end);

/** Net effect of the cancellations on cash received inside [start, end]; empty bounds mean unbounded. */
export function cancellationsCashInRange(
  rows: PaymentCancellationCashRow[],
  start?: string | null,
  end?: string | null
): number {
  let total = 0;
  for (const row of rows) {
    for (const e of cancellationCashEvents(row)) if (inRange(e.date, start, end)) total += e.amount;
  }
  return total;
}

/**
 * Drawer cash per visit per day inside [start, end] (F-021 drawerCashEntries) with the
 * cancellations applied. A same-day cancellation nets to zero and its entry is dropped;
 * a later one leaves a negative entry on the cancellation day.
 */
export function drawerCashEntriesWithCancellations(
  visits: (CashDateVisit & { id: string })[],
  cancellations: PaymentCancellationCashRow[],
  start: string,
  end: string
): DrawerCashEntry[] {
  const merged = new Map<string, DrawerCashEntry>();
  const add = (visitId: string, date: string, amount: number) => {
    const key = `${visitId}|${date}`;
    const existing = merged.get(key);
    if (existing) existing.amount += amount;
    else merged.set(key, { visitId, date, amount });
  };
  for (const e of drawerCashEntries(visits, start, end)) add(e.visitId, e.date, e.amount);
  for (const c of cancellations) {
    for (const e of cancellationCashEvents(c)) {
      if (isTransferPayment(e.method)) continue;
      if (e.date >= start && e.date <= end) add(c.visit_id, e.date, e.amount);
    }
  }
  return [...merged.values()].filter((e) => e.amount !== 0);
}

/** Visits whose net drawer cash in `entries` is above zero; a fully reversed visit is not counted. */
export function countDrawerVisits(entries: DrawerCashEntry[]): number {
  const net = new Map<string, number>();
  for (const e of entries) net.set(e.visitId, (net.get(e.visitId) ?? 0) + e.amount);
  return [...net.values()].filter((amount) => amount > 0).length;
}

export interface PeriodCashEvent extends VisitCashEvent {
  jenisPasien: string | null;
}

/**
 * Every cash event of the loaded visits and cancellations, unfiltered by date, for the
 * Dashboard. Queue-cancelled visits carry no money of their own; a cancellation row keeps
 * its events even after the visit is cancelled, because the money did move.
 */
export function periodCashEvents(
  visits: (CashDateVisit & { jenis_pasien?: string | null })[],
  cancellations: PaymentCancellationCashRow[]
): PeriodCashEvent[] {
  const events: PeriodCashEvent[] = [];
  for (const v of visits) {
    if (v.status_pembayaran === 'Batal') continue;
    for (const e of getVisitCashEvents(v)) events.push({ ...e, jenisPasien: v.jenis_pasien ?? null });
  }
  for (const c of cancellations) {
    for (const e of cancellationCashEvents(c)) {
      events.push({ date: e.date, amount: e.amount, method: e.method, jenisPasien: c.jenis_pasien ?? null });
    }
  }
  return events;
}

/** PostgREST `or` filter for cancellations with any cash event inside the range. */
export function cancellationOrFilter(start: string, end: string): string {
  const range = (column: string) => `and(${column}.gte.${start},${column}.lte.${end})`;
  return [range('tanggal_batal'), range('tanggal_bayar'), range('tanggal_pelunasan')].join(',');
}

export function validateCancellationReason(raw: string): string | null {
  const length = raw.trim().length;
  if (length < CANCEL_REASON_MIN_LENGTH) return 'Alasan pembatalan wajib diisi, minimal 5 karakter.';
  if (length > CANCEL_REASON_MAX_LENGTH) return 'Alasan pembatalan maksimal 500 karakter.';
  return null;
}

/** Indonesian message for a failed cancel_visit_payment call, chosen by error code. */
export function describePaymentCancellationError(err: unknown): string {
  const code = err && typeof err === 'object' ? (err as { code?: unknown }).code : undefined;
  switch (code) {
    case '42501':
      return NOT_OWNER_MESSAGE;
    case '28000':
      return SESSION_MISSING_MESSAGE;
    case 'KC001':
      return NOTHING_TO_CANCEL_MESSAGE;
    case 'KC002':
      return STALE_CANCELLATION_MESSAGE;
    case 'P0002':
      return 'Kunjungan tidak ditemukan.';
    // PostgREST cannot find the function: the F-025 migration is not applied yet.
    case 'PGRST202':
      return 'Fitur pembatalan pembayaran belum aktif di database. Hubungi pengembang.';
    default:
      return getErrorMessage(err, 'Gagal membatalkan pembayaran. Coba lagi.');
  }
}

/**
 * Status line printed on the kuitansi. A visit whose payment was cancelled is back to an
 * unsettled status, so it must never print as LUNAS (REQ-025-05.2).
 */
export function receiptStatusLabel(v: { status_pembayaran?: string | null }, isFreeVisit: boolean): string {
  if (!isSettledVisit(v)) return 'STATUS: BELUM LUNAS';
  return isFreeVisit ? 'STATUS: LUNAS (BEBAS BIAYA / DISKON 100%)' : 'STATUS: LUNAS';
}
