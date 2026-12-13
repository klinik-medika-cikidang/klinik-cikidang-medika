import { getVisitCashEvents, type CashDateVisit } from './cash-date';
import {
  cancellationCashEvents,
  drawerCashEntriesWithCancellations,
  type PaymentCancellationCashRow,
} from './payment-cancellation';
import { isCashHandoverToOwnerOrBank, isTransferPayment, listRecapMonths } from './utils';

// F-026: one monthly revenue definition for Laporan, the Excel workbook, and the Dashboard
// chart. Money follows the day it was received (F-021) and kapitasi follows its cash_flows
// date, the same basis as the Dashboard Kas Masuk.

export interface IncomeFlowLike {
  tanggal?: string | null;
  jenis?: string | null;
  kategori?: string | null;
  nominal?: number | string | null;
}

/** Money received from one visit on one day, tagged with the visit's patient type. */
export interface PatientRevenueEvent {
  date: string;
  amount: number;
  jenis_pasien?: string | null;
  method?: string | null;
}

export interface MonthlyRevenueRecap {
  year: number;
  month: number;
  /** Money received from visits whose patient type is not BPJS. */
  umum: number;
  bpjsKapitasi: number;
  /** Extra charges paid at the cashier by BPJS patients. */
  bpjsTambahan: number;
  /** bpjsKapitasi + bpjsTambahan. */
  bpjs: number;
  /** umum + bpjs. Other income is not patient or BPJS revenue and stays out. */
  total: number;
  /** Other incoming cash flows, kept apart so the Dashboard bars still add up to Kas Masuk. */
  lainnya: number;
}

export type RevenueRecapTotals = Omit<MonthlyRevenueRecap, 'year' | 'month'>;

type DateRange = { start?: string | null; end?: string | null };

/** Same rule as the Dashboard "Kapitasi BPJS" card: incoming, kapitasi category, not a handover. */
export function isKapitasiFlow(flow: IncomeFlowLike): boolean {
  if (isCashHandoverToOwnerOrBank(flow)) return false;
  return flow.jenis === 'Masuk' && (flow.kategori || '').includes('Kapitasi');
}

/** Incoming cash that is neither kapitasi nor a cash handover. */
export function isOtherIncomeFlow(flow: IncomeFlowLike): boolean {
  if (isCashHandoverToOwnerOrBank(flow)) return false;
  return flow.jenis === 'Masuk' && !isKapitasiFlow(flow);
}

const isBpjs = (jenisPasien?: string | null) => jenisPasien === 'BPJS';

const inRange = (date: string, range?: DateRange) =>
  (!range?.start || date >= range.start) && (!range?.end || date <= range.end);

/**
 * Every amount of money the visits brought in, per day received (F-021 cash events). A
 * cancelled payment (F-025) adds its original receipt on the payment day and a negative
 * event on tanggal_batal, both under the patient type copied from the visit, so the month
 * of the cancellation loses the money on the same Umum or BPJS side it was counted on.
 */
export function patientRevenueEvents(
  visits: CashDateVisit[],
  cancellations: PaymentCancellationCashRow[] = []
): PatientRevenueEvent[] {
  const events: PatientRevenueEvent[] = [];
  for (const v of visits) {
    for (const e of getVisitCashEvents(v)) {
      events.push({ date: e.date, amount: e.amount, jenis_pasien: v.jenis_pasien ?? null, method: e.method });
    }
  }
  for (const c of cancellations) {
    for (const e of cancellationCashEvents(c)) {
      events.push({ date: e.date, amount: e.amount, jenis_pasien: c.jenis_pasien ?? null, method: e.method });
    }
  }
  return events;
}

/**
 * Rows of the Excel "Penerimaan Kasir" sheet as revenue events. Laporan builds both its
 * recap table and the workbook from these rows, so the two cannot disagree.
 */
export function receiptRowsToRevenueEvents(
  rows: { tanggal_bayar: string; nominal: number; jenis_pasien: string; metode: string }[]
): PatientRevenueEvent[] {
  return rows.map((r) => ({ date: r.tanggal_bayar, amount: r.nominal, jenis_pasien: r.jenis_pasien, method: r.metode }));
}

function emptyTotals(): RevenueRecapTotals {
  return { umum: 0, bpjsKapitasi: 0, bpjsTambahan: 0, bpjs: 0, total: 0, lainnya: 0 };
}

/**
 * One row per calendar month, including months with no data inside the range. Money dated
 * outside the range is ignored. Without a usable range the months span the first to the
 * last month that has data (same month listing as the F-020 expense recap).
 */
export function groupRevenueByMonth(
  events: PatientRevenueEvent[],
  flows: IncomeFlowLike[],
  range?: DateRange
): MonthlyRevenueRecap[] {
  const buckets = new Map<string, RevenueRecapTotals>();
  const bucketFor = (date: string) => {
    const key = date.slice(0, 7);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = emptyTotals();
      buckets.set(key, bucket);
    }
    return bucket;
  };

  for (const e of events) {
    if (!e.date || !inRange(e.date, range)) continue;
    const amount = Number(e.amount) || 0;
    const bucket = bucketFor(e.date);
    if (isBpjs(e.jenis_pasien)) bucket.bpjsTambahan += amount;
    else bucket.umum += amount;
  }

  for (const f of flows) {
    if (!f.tanggal || !inRange(f.tanggal, range)) continue;
    const nominal = Number(f.nominal) || 0;
    if (isKapitasiFlow(f)) bucketFor(f.tanggal).bpjsKapitasi += nominal;
    else if (isOtherIncomeFlow(f)) bucketFor(f.tanggal).lainnya += nominal;
  }

  return listRecapMonths(buckets.keys(), range).map(({ year, month, key }) => {
    const b = buckets.get(key) || emptyTotals();
    const bpjs = b.bpjsKapitasi + b.bpjsTambahan;
    return {
      year,
      month,
      umum: b.umum,
      bpjsKapitasi: b.bpjsKapitasi,
      bpjsTambahan: b.bpjsTambahan,
      bpjs,
      total: b.umum + bpjs,
      lainnya: b.lainnya,
    };
  });
}

export function summarizeRevenueRecap(rows: MonthlyRevenueRecap[]): RevenueRecapTotals {
  return rows.reduce<RevenueRecapTotals>(
    (acc, r) => ({
      umum: acc.umum + r.umum,
      bpjsKapitasi: acc.bpjsKapitasi + r.bpjsKapitasi,
      bpjsTambahan: acc.bpjsTambahan + r.bpjsTambahan,
      bpjs: acc.bpjs + r.bpjs,
      total: acc.total + r.total,
      lainnya: acc.lainnya + r.lainnya,
    }),
    emptyTotals()
  );
}

export interface PatientReceipts {
  /** Cash that entered the drawer; equal to "Tunai Masuk Laci" by construction. */
  tunai: number;
  /** Patient transfers, which go to the bank and never reach the drawer. */
  transfer: number;
}

/**
 * Patient money received inside [start, end], split by where it landed, net of the
 * cancellations (F-025): a Tunai reversal lowers tunai, a Transfer reversal lowers transfer.
 * Pass the same cancellation rows as the drawer entries so tunai stays equal to them.
 */
export function summarizePatientReceipts(
  visits: (CashDateVisit & { id: string })[],
  start: string,
  end: string,
  cancellations: PaymentCancellationCashRow[] = []
): PatientReceipts {
  const tunai = drawerCashEntriesWithCancellations(visits, cancellations, start, end).reduce(
    (sum, e) => sum + e.amount,
    0
  );
  let transfer = 0;
  const addTransfer = (e: { date: string; amount: number; method?: string | null }) => {
    if (isTransferPayment(e.method) && e.date >= start && e.date <= end) transfer += e.amount;
  };
  for (const v of visits) getVisitCashEvents(v).forEach(addTransfer);
  for (const c of cancellations) cancellationCashEvents(c).forEach(addTransfer);
  return { tunai, transfer };
}

export interface CashReceiptsBreakdown extends PatientReceipts {
  kapitasi: number;
  lainnya: number;
  /** Equal to the Dashboard "Kas Masuk" for the same month. */
  total: number;
}

/**
 * Buku Kas "Total Penerimaan Kas" (F-026, amending F-019 REQ-019-03.4 for display only):
 * patient cash and transfers plus kapitasi and other income, the same total as the
 * Dashboard Kas Masuk. `flows` must already be limited to the month shown.
 */
export function composeCashReceipts(patient: PatientReceipts, flows: IncomeFlowLike[]): CashReceiptsBreakdown {
  let kapitasi = 0;
  let lainnya = 0;
  for (const f of flows) {
    const nominal = Number(f.nominal) || 0;
    if (isKapitasiFlow(f)) kapitasi += nominal;
    else if (isOtherIncomeFlow(f)) lainnya += nominal;
  }
  return {
    tunai: patient.tunai,
    transfer: patient.transfer,
    kapitasi,
    lainnya,
    total: patient.tunai + patient.transfer + kapitasi + lainnya,
  };
}

/** `YYYY-MM` key of a recap row, the format the Dashboard uses for its month buckets. */
export function recapMonthKey(row: { year: number; month: number }): string {
  return `${row.year}-${String(row.month).padStart(2, '0')}`;
}
