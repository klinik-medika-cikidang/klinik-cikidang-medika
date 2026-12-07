import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { visitCashInRange } from './cash-date';
import { cancellationsCashInRange } from './payment-cancellation';
import {
  buildCashReceiptRows,
  buildFullClinicWorkbook,
  buildVisitsWorkbook,
  CASH_RECEIPT_SHEET_NAME,
  cashReceiptSheetData,
  FULL_WORKBOOK_SHEET_NAMES,
  type CashReceiptCancellationSource,
  REVENUE_RECAP_HEADERS,
  REVENUE_RECAP_SHEET_NAME,
  type CashFlowExportRow,
  type CashReceiptSource,
} from './excel';

const base = {
  jenis_pasien: 'Umum',
  pendapatan_lain: 0,
  jenis_pembayaran: 'Tunai',
};

const visits: CashReceiptSource[] = [
  // Examined in October, paid in November: belongs to November money only.
  { ...base, no_rm: 'RM-1', nama_pasien: 'A', tanggal_periksa: '2026-10-31', tanggal_bayar: '2026-11-01', biaya_periksa: 150000, status_pembayaran: 'Lunas' },
  // Open Piutang: only the received part counts.
  { ...base, no_rm: 'RM-2', nama_pasien: 'B', tanggal_periksa: '2026-10-15', tanggal_bayar: '2026-10-15', biaya_periksa: 200000, status_pembayaran: 'Piutang', piutang_nominal: 150000 },
  // First part in October by cash, payoff in October by transfer.
  { ...base, no_rm: 'RM-3', nama_pasien: 'C', tanggal_periksa: '2026-10-02', tanggal_bayar: '2026-10-02', biaya_periksa: 300000, status_pembayaran: 'Lunas', tanggal_pelunasan: '2026-10-20', nominal_pelunasan: 100000, metode_pelunasan: 'TF' },
  // Examined in September, paid off in October.
  { ...base, no_rm: 'RM-4', nama_pasien: 'D', tanggal_periksa: '2026-09-28', tanggal_bayar: '2026-09-28', biaya_periksa: 120000, status_pembayaran: 'Lunas', tanggal_pelunasan: '2026-10-03', nominal_pelunasan: 70000, metode_pelunasan: 'Transfer' },
  // Not settled: no money.
  { ...base, no_rm: 'RM-5', nama_pasien: 'E', tanggal_periksa: '2026-10-10', biaya_periksa: 90000, status_pembayaran: 'Belum Bayar' },
];

describe('buildCashReceiptRows', () => {
  it('lists every cash event received inside the range by payment date', () => {
    const rows = buildCashReceiptRows(visits, '2026-10-01', '2026-10-31');
    expect(rows).toEqual([
      { tanggal_bayar: '2026-10-02', tanggal_periksa: '2026-10-02', no_rm: 'RM-3', nama_pasien: 'C', jenis_pasien: 'Umum', metode: 'Tunai', nominal: 200000 },
      { tanggal_bayar: '2026-10-03', tanggal_periksa: '2026-09-28', no_rm: 'RM-4', nama_pasien: 'D', jenis_pasien: 'Umum', metode: 'TF', nominal: 70000 },
      { tanggal_bayar: '2026-10-15', tanggal_periksa: '2026-10-15', no_rm: 'RM-2', nama_pasien: 'B', jenis_pasien: 'Umum', metode: 'Tunai', nominal: 50000 },
      { tanggal_bayar: '2026-10-20', tanggal_periksa: '2026-10-02', no_rm: 'RM-3', nama_pasien: 'C', jenis_pasien: 'Umum', metode: 'TF', nominal: 100000 },
    ]);
  });

  it('totals exactly the Laporan cash billing for the same range', () => {
    for (const [start, end] of [
      ['2026-10-01', '2026-10-31'],
      ['2026-11-01', '2026-11-30'],
      [null, null],
      ['2026-10-01', null],
    ] as const) {
      const kpi = visits.reduce((sum, v) => sum + visitCashInRange(v, start, end), 0);
      const rows = buildCashReceiptRows(visits, start, end);
      expect(rows.reduce((sum, r) => sum + r.nominal, 0)).toBe(kpi);
    }
  });

  // F-025: paid Rp 80.000 cash on 30 Oct, cancelled on 2 Nov.
  const cancelled: CashReceiptCancellationSource = {
    visit_id: 'v-6',
    tanggal_batal: '2026-11-02',
    jenis_pasien: 'UMUM',
    tanggal_bayar: '2026-10-30',
    metode_bayar: 'Tunai',
    nominal_bayar: 80000,
    tanggal_pelunasan: null,
    metode_pelunasan: null,
    nominal_pelunasan: null,
    tanggal_periksa: '2026-10-30',
    no_rm: 'RM-6',
    nama_pasien: 'F',
  };

  it('keeps a cancelled payment on its payment day and reverses it on the cancellation day', () => {
    const october = buildCashReceiptRows([], '2026-10-01', '2026-10-31', [cancelled]);
    expect(october).toEqual([
      {
        tanggal_bayar: '2026-10-30',
        tanggal_periksa: '2026-10-30',
        no_rm: 'RM-6',
        nama_pasien: 'F',
        jenis_pasien: 'UMUM',
        metode: 'Tunai',
        nominal: 80000,
        keterangan: 'Dibatalkan 2026-11-02',
      },
    ]);
    const november = buildCashReceiptRows([], '2026-11-01', '2026-11-30', [cancelled]);
    expect(november.map((r) => [r.tanggal_bayar, r.nominal, r.keterangan])).toEqual([
      ['2026-11-02', -80000, 'Pembatalan pembayaran'],
    ]);
  });

  it('still totals the Laporan cash billing with cancellations', () => {
    for (const [start, end] of [
      ['2026-10-01', '2026-10-31'],
      ['2026-11-01', '2026-11-30'],
      [null, null],
    ] as const) {
      const kpi =
        visits.reduce((sum, v) => sum + visitCashInRange(v, start, end), 0) +
        cancellationsCashInRange([cancelled], start, end);
      const rows = buildCashReceiptRows(visits, start, end, [cancelled]);
      expect(rows.reduce((sum, r) => sum + r.nominal, 0)).toBe(kpi);
    }
  });
});

describe('cashReceiptSheetData', () => {
  it('ends with a total row equal to the sum of the nominal column', () => {
    const rows = buildCashReceiptRows(visits, '2026-10-01', '2026-10-31');
    const data = cashReceiptSheetData(rows, { start: '2026-10-01', end: '2026-10-31' });
    const header = data.find((r) => r[0] === 'Tanggal Bayar');
    expect(header).toEqual([
      'Tanggal Bayar',
      'Tanggal Periksa',
      'No RM',
      'Nama Pasien',
      'Jenis Pasien',
      'Metode',
      'Nominal (Rp)',
      'Keterangan',
    ]);
    expect(data[data.length - 1]).toEqual(['Total Penerimaan', '', '', '', '', '', 420000]);
  });

  it('keeps a zero total row when nothing was received', () => {
    const data = cashReceiptSheetData([]);
    expect(data[data.length - 1]).toEqual(['Total Penerimaan', '', '', '', '', '', 0]);
  });
});

describe('workbook sheets', () => {
  it('full workbook writes exactly the sheets the button announces', () => {
    const wb = buildFullClinicWorkbook({ visits: [], receipts: [], flows: [], morbidity: [] });
    expect(wb.SheetNames).toEqual([...FULL_WORKBOOK_SHEET_NAMES]);
    expect(FULL_WORKBOOK_SHEET_NAMES).toHaveLength(6);
  });

  it('visit tab workbook carries the bills sheet and the cash receipt sheet', () => {
    const wb = buildVisitsWorkbook([], [], undefined);
    expect(wb.SheetNames).toEqual(['Rekap Kunjungan', 'Penerimaan Kasir']);
  });
});

describe('Rekap Pendapatan sheet', () => {
  const range = { start: '2026-10-01', end: '2026-11-30' };
  const bpjsVisit: CashReceiptSource = {
    ...base,
    jenis_pasien: 'BPJS',
    no_rm: 'RM-6',
    nama_pasien: 'F',
    tanggal_periksa: '2026-11-05',
    biaya_periksa: 50000,
    pendapatan_lain: 25000,
    status_pembayaran: 'Lunas',
  };
  const flows: CashFlowExportRow[] = [
    { tanggal: '2026-10-31', jenis: 'Masuk', kategori: 'Kapitasi BPJS', nominal: 3000000, keterangan: '-' },
    { tanggal: '2026-11-02', jenis: 'Masuk', kategori: 'Setor Tunai', nominal: 900000, keterangan: '-' },
    { tanggal: '2026-11-03', jenis: 'Masuk', kategori: 'Pemasukan Lain', nominal: 10000, keterangan: '-' },
  ];

  const sheetRows = () => {
    const receipts = buildCashReceiptRows([...visits, bpjsVisit], range.start, range.end);
    const wb = buildFullClinicWorkbook({ visits: [], receipts, flows, morbidity: [], dateRange: range });
    return XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets[REVENUE_RECAP_SHEET_NAME], { header: 1 });
  };

  it('lists Umum and BPJS (kapitasi plus extra charges) per month by payment date', () => {
    const rows = sheetRows();
    const headerIdx = rows.findIndex((r) => r[0] === 'Tahun');
    expect(rows[headerIdx]).toEqual([...REVENUE_RECAP_HEADERS]);
    expect(rows.slice(headerIdx + 1)).toEqual([
      [2026, 'Oktober', 420000, 3000000, 0, 3000000, 3420000],
      [2026, 'November', 150000, 0, 25000, 25000, 175000],
      ['Total Periode', '', 570000, 3000000, 25000, 3025000, 3595000],
    ]);
  });

  it('subtracts a cancelled payment in the month it was cancelled and keeps the Keterangan column', () => {
    // F-025: paid Rp 80.000 cash on 30 Oct, cancelled on 2 Nov.
    const cancellation: CashReceiptCancellationSource = {
      visit_id: 'v-7',
      tanggal_batal: '2026-11-02',
      jenis_pasien: 'UMUM',
      tanggal_bayar: '2026-10-30',
      metode_bayar: 'Tunai',
      nominal_bayar: 80000,
      tanggal_pelunasan: null,
      metode_pelunasan: null,
      nominal_pelunasan: null,
      tanggal_periksa: '2026-10-30',
      no_rm: 'RM-7',
      nama_pasien: 'G',
    };
    const receipts = buildCashReceiptRows([...visits, bpjsVisit], range.start, range.end, [cancellation]);
    const wb = buildFullClinicWorkbook({ visits: [], receipts, flows, morbidity: [], dateRange: range });

    const recap = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets[REVENUE_RECAP_SHEET_NAME], { header: 1 });
    const headerIdx = recap.findIndex((r) => r[0] === 'Tahun');
    expect(recap.slice(headerIdx + 1)).toEqual([
      [2026, 'Oktober', 500000, 3000000, 0, 3000000, 3500000],
      [2026, 'November', 70000, 0, 25000, 25000, 95000],
      ['Total Periode', '', 570000, 3000000, 25000, 3025000, 3595000],
    ]);

    const kasir = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets[CASH_RECEIPT_SHEET_NAME], { header: 1 });
    expect(kasir.find((r) => r[0] === 'Tanggal Bayar')?.[7]).toBe('Keterangan');
    expect(kasir.find((r) => r[7] === 'Pembatalan pembayaran')?.slice(0, 7)).toEqual([
      '2026-11-02',
      '2026-10-30',
      'RM-7',
      'G',
      'UMUM',
      'Tunai',
      -80000,
    ]);
  });

  it('keeps zero rows for months without money', () => {
    const wb = buildFullClinicWorkbook({
      visits: [],
      receipts: [],
      flows: [],
      morbidity: [],
      dateRange: { start: '2026-09-01', end: '2026-09-30' },
    });
    const rows = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets[REVENUE_RECAP_SHEET_NAME], { header: 1 });
    expect(rows[rows.length - 2]).toEqual([2026, 'September', 0, 0, 0, 0, 0]);
    expect(rows[rows.length - 1]).toEqual(['Total Periode', '', 0, 0, 0, 0, 0]);
  });
});
