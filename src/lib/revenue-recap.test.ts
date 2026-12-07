import { describe, expect, it } from 'vitest';
import {
  composeCashReceipts,
  groupRevenueByMonth,
  isKapitasiFlow,
  isOtherIncomeFlow,
  patientRevenueEvents,
  receiptRowsToRevenueEvents,
  recapMonthKey,
  summarizePatientReceipts,
  summarizeRevenueRecap,
} from './revenue-recap';
import { drawerCashEntries } from './cash-date';
import { buildCashReceiptRows } from './excel';

const umumLunas = {
  id: 'u1',
  tanggal_periksa: '2026-10-05',
  jenis_pasien: 'UMUM',
  biaya_periksa: 150000,
  pendapatan_lain: 50000,
  status_pembayaran: 'Lunas',
  jenis_pembayaran: 'Tunai',
};

// Examined on the last day of October, paid on the first day of November.
const umumLateTransfer = {
  id: 'u2',
  tanggal_periksa: '2026-10-31',
  tanggal_bayar: '2026-11-01',
  jenis_pasien: 'UMUM',
  biaya_periksa: 100000,
  pendapatan_lain: 0,
  status_pembayaran: 'Lunas',
  jenis_pembayaran: 'TF',
};

const bpjsWithExtra = {
  id: 'b1',
  tanggal_periksa: '2026-11-30',
  jenis_pasien: 'BPJS',
  biaya_periksa: 0,
  pendapatan_lain: 25000,
  status_pembayaran: 'Lunas',
  jenis_pembayaran: 'Tunai',
};

const openPiutang = {
  id: 'u3',
  tanggal_periksa: '2026-11-10',
  jenis_pasien: 'UMUM',
  biaya_periksa: 200000,
  pendapatan_lain: 0,
  status_pembayaran: 'Piutang',
  piutang_nominal: 80000,
  jenis_pembayaran: 'Tunai',
};

const cancelled = { ...umumLunas, id: 'x1', status_pembayaran: 'Batal' };
const unpaid = { ...umumLunas, id: 'x2', status_pembayaran: 'Belum Bayar' };

const visits = [umumLunas, umumLateTransfer, bpjsWithExtra, openPiutang, cancelled, unpaid];

const flows = [
  { tanggal: '2026-10-31', jenis: 'Masuk', kategori: 'Kapitasi BPJS', nominal: 3000000 },
  { tanggal: '2026-11-01', jenis: 'Masuk', kategori: 'Kapitasi BPJS', nominal: 3100000 },
  { tanggal: '2026-11-15', jenis: 'Masuk', kategori: 'Pemasukan Lain', nominal: 40000 },
  { tanggal: '2026-11-16', jenis: 'Masuk', kategori: 'Setor Tunai', nominal: 500000 },
  { tanggal: '2026-11-17', jenis: 'Keluar', kategori: 'Pengeluaran Obat / Operasional', nominal: 70000 },
];

describe('isKapitasiFlow and isOtherIncomeFlow', () => {
  it('classifies incoming flows the way the Dashboard does', () => {
    expect(isKapitasiFlow(flows[0])).toBe(true);
    expect(isOtherIncomeFlow(flows[0])).toBe(false);
    expect(isKapitasiFlow(flows[2])).toBe(false);
    expect(isOtherIncomeFlow(flows[2])).toBe(true);
  });

  it('never counts a cash handover or an expense as income', () => {
    for (const flow of [flows[3], flows[4]]) {
      expect(isKapitasiFlow(flow)).toBe(false);
      expect(isOtherIncomeFlow(flow)).toBe(false);
    }
  });
});

describe('patientRevenueEvents', () => {
  it('lists money received per cash date and skips cancelled and unpaid visits', () => {
    expect(patientRevenueEvents(visits)).toEqual([
      { date: '2026-10-05', amount: 200000, jenis_pasien: 'UMUM', method: 'Tunai' },
      { date: '2026-11-01', amount: 100000, jenis_pasien: 'UMUM', method: 'TF' },
      { date: '2026-11-30', amount: 25000, jenis_pasien: 'BPJS', method: 'Tunai' },
      { date: '2026-11-10', amount: 120000, jenis_pasien: 'UMUM', method: 'Tunai' },
    ]);
  });
});

describe('groupRevenueByMonth', () => {
  it('splits Umum and BPJS per month, with BPJS as kapitasi plus extra charges', () => {
    const rows = groupRevenueByMonth(patientRevenueEvents(visits), flows, {
      start: '2026-10-01',
      end: '2026-11-30',
    });
    expect(rows).toEqual([
      {
        year: 2026,
        month: 10,
        umum: 200000,
        bpjsKapitasi: 3000000,
        bpjsTambahan: 0,
        bpjs: 3000000,
        total: 3200000,
        lainnya: 0,
      },
      {
        year: 2026,
        month: 11,
        umum: 220000,
        bpjsKapitasi: 3100000,
        bpjsTambahan: 25000,
        bpjs: 3125000,
        total: 3345000,
        lainnya: 40000,
      },
    ]);
  });

  it('puts money on the month of its date string at month boundaries', () => {
    const rows = groupRevenueByMonth(
      [
        { date: '2026-10-31', amount: 10, jenis_pasien: 'UMUM' },
        { date: '2026-11-01', amount: 20, jenis_pasien: 'UMUM' },
        { date: '2026-12-31', amount: 30, jenis_pasien: 'BPJS' },
        { date: '2027-01-01', amount: 40, jenis_pasien: 'BPJS' },
      ],
      []
    );
    expect(rows.map((r) => [r.year, r.month, r.umum, r.bpjsTambahan])).toEqual([
      [2026, 10, 10, 0],
      [2026, 11, 20, 0],
      [2026, 12, 0, 30],
      [2027, 1, 0, 40],
    ]);
  });

  it('keeps a month without any data as a zero row', () => {
    const rows = groupRevenueByMonth([], [], { start: '2026-09-01', end: '2026-09-30' });
    expect(rows).toEqual([
      { year: 2026, month: 9, umum: 0, bpjsKapitasi: 0, bpjsTambahan: 0, bpjs: 0, total: 0, lainnya: 0 },
    ]);
  });

  it('fills a gap month between months with data', () => {
    const rows = groupRevenueByMonth(
      [
        { date: '2026-08-15', amount: 5, jenis_pasien: 'UMUM' },
        { date: '2026-10-15', amount: 7, jenis_pasien: 'UMUM' },
      ],
      []
    );
    expect(rows.map((r) => [r.month, r.total])).toEqual([
      [8, 5],
      [9, 0],
      [10, 7],
    ]);
  });

  it('ignores money dated outside the range', () => {
    const rows = groupRevenueByMonth(patientRevenueEvents(visits), flows, {
      start: '2026-11-01',
      end: '2026-11-30',
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ month: 11, umum: 220000, bpjsKapitasi: 3100000 });
  });

  it('returns no rows when there is neither data nor a usable range', () => {
    expect(groupRevenueByMonth([], [])).toEqual([]);
    expect(groupRevenueByMonth([], [], { start: '0002-01-01', end: '2026-01-31' })).toEqual([]);
  });

  it('treats a missing patient type as Umum, like the Dashboard', () => {
    const rows = groupRevenueByMonth([{ date: '2026-11-02', amount: 9, jenis_pasien: null }], []);
    expect(rows[0]).toMatchObject({ umum: 9, bpjsTambahan: 0 });
  });
});

describe('summarizeRevenueRecap', () => {
  it('adds every column across months', () => {
    const rows = groupRevenueByMonth(patientRevenueEvents(visits), flows, {
      start: '2026-10-01',
      end: '2026-11-30',
    });
    expect(summarizeRevenueRecap(rows)).toEqual({
      umum: 420000,
      bpjsKapitasi: 6100000,
      bpjsTambahan: 25000,
      bpjs: 6125000,
      total: 6545000,
      lainnya: 40000,
    });
  });

  it('is all zero for no rows', () => {
    expect(summarizeRevenueRecap([]).total).toBe(0);
  });
});

describe('receiptRowsToRevenueEvents', () => {
  it('gives the Excel sheet the same months as the Laporan table', () => {
    const range = { start: '2026-10-01', end: '2026-11-30' };
    const receipts = buildCashReceiptRows(
      visits.map((v) => ({ ...v, no_rm: '-', nama_pasien: '-' })),
      range.start,
      range.end
    );
    const fromReceipts = groupRevenueByMonth(receiptRowsToRevenueEvents(receipts), flows, range);
    const fromVisits = groupRevenueByMonth(patientRevenueEvents(visits), flows, range);
    expect(fromReceipts).toEqual(fromVisits);
  });
});

describe('summarizePatientReceipts', () => {
  it('keeps tunai equal to the drawer cash and adds transfers apart', () => {
    const start = '2026-11-01';
    const end = '2026-11-30';
    const result = summarizePatientReceipts(visits, start, end);
    const drawer = drawerCashEntries(visits, start, end).reduce((sum, e) => sum + e.amount, 0);
    expect(result).toEqual({ tunai: 145000, transfer: 100000 });
    expect(result.tunai).toBe(drawer);
  });
});

describe('composeCashReceipts', () => {
  it('matches Dashboard Kas Masuk: patient cash and transfer, kapitasi, and other income', () => {
    const monthFlows = flows.filter((f) => f.tanggal.startsWith('2026-11'));
    const breakdown = composeCashReceipts({ tunai: 145000, transfer: 100000 }, monthFlows);
    expect(breakdown).toEqual({
      tunai: 145000,
      transfer: 100000,
      kapitasi: 3100000,
      lainnya: 40000,
      total: 3385000,
    });
    expect(breakdown.tunai + breakdown.transfer + breakdown.kapitasi + breakdown.lainnya).toBe(breakdown.total);
  });

  it('equals the monthly recap total plus other income for the same month', () => {
    const start = '2026-11-01';
    const end = '2026-11-30';
    const monthFlows = flows.filter((f) => f.tanggal >= start && f.tanggal <= end);
    const card = composeCashReceipts(summarizePatientReceipts(visits, start, end), monthFlows);
    const [recap] = groupRevenueByMonth(patientRevenueEvents(visits), monthFlows, { start, end });
    expect(card.total).toBe(recap.total + recap.lainnya);
  });

  it('is zero when nothing came in', () => {
    expect(composeCashReceipts({ tunai: 0, transfer: 0 }, []).total).toBe(0);
  });
});

describe('recapMonthKey', () => {
  it('pads the month like a stored date prefix', () => {
    expect(recapMonthKey({ year: 2026, month: 3 })).toBe('2026-03');
    expect(recapMonthKey({ year: 2026, month: 11 })).toBe('2026-11');
  });
});
