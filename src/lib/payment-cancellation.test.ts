import { describe, expect, it } from 'vitest';
import { drawerCashEntries, getVisitCashEvents, type CashDateVisit } from './cash-date';
import {
  buildCancellationFromVisit,
  cancellationCashEvents,
  cancellationOrFilter,
  cancellationsCashInRange,
  countDrawerVisits,
  describePaymentCancellationError,
  drawerCashEntriesWithCancellations,
  getCancellablePayment,
  paidVisitCancelQueueMessage,
  periodCashEvents,
  receiptStatusLabel,
  validateCancellationReason,
  type PaymentCancellationCashRow,
} from './payment-cancellation';

const umum = {
  tanggal_periksa: '2026-12-01',
  jenis_pasien: 'UMUM',
  biaya_periksa: 35000,
  pendapatan_lain: 15000,
};

const lunasTunai: CashDateVisit & { id: string } = {
  ...umum,
  id: 'v1',
  status_pembayaran: 'Lunas',
  jenis_pembayaran: 'Tunai',
  tanggal_bayar: '2026-12-01',
};

// What the visit row looks like after cancel_visit_payment reset it.
const afterReset = (v: CashDateVisit & { id: string }) => ({
  ...v,
  status_pembayaran: 'Menunggu Kasir',
  jenis_pembayaran: null,
  piutang_nominal: 0,
  tanggal_bayar: null,
  tanggal_pelunasan: null,
  nominal_pelunasan: null,
  metode_pelunasan: null,
});

const sum = (events: { amount: number }[]) => events.reduce((s, e) => s + e.amount, 0);

describe('getCancellablePayment', () => {
  it('returns every amount received with its date and method', () => {
    expect(getCancellablePayment(lunasTunai)).toEqual({
      total: 50000,
      events: [{ date: '2026-12-01', amount: 50000, method: 'Tunai' }],
    });
  });

  it('splits a Piutang paid off later by date and method', () => {
    const v = {
      ...umum,
      status_pembayaran: 'Lunas',
      jenis_pembayaran: 'Tunai',
      tanggal_bayar: '2026-12-01',
      tanggal_pelunasan: '2026-12-03',
      nominal_pelunasan: 20000,
      metode_pelunasan: 'TF',
    };
    expect(getCancellablePayment(v)).toEqual({
      total: 50000,
      events: [
        { date: '2026-12-01', amount: 30000, method: 'Tunai' },
        { date: '2026-12-03', amount: 20000, method: 'TF' },
      ],
    });
  });

  it('counts only the received part of an open Piutang', () => {
    const v = { ...umum, status_pembayaran: 'Piutang', jenis_pembayaran: 'TF', tanggal_bayar: '2026-12-01', piutang_nominal: 10000 };
    expect(getCancellablePayment(v)?.total).toBe(40000);
  });

  it('reads a legacy row without payment method as cash on the examination day', () => {
    const v = { ...umum, status_pembayaran: 'Lunas' };
    expect(getCancellablePayment(v)?.events).toEqual([{ date: '2026-12-01', amount: 50000, method: 'Tunai' }]);
  });

  it('refuses visits that hold no received money', () => {
    expect(getCancellablePayment({ ...umum, status_pembayaran: 'Menunggu Kasir' })).toBeNull();
    expect(getCancellablePayment({ ...umum, status_pembayaran: 'Batal' })).toBeNull();
    expect(getCancellablePayment({ ...umum, status_pembayaran: 'Belum Bayar' })).toBeNull();
    expect(getCancellablePayment({ ...umum, jenis_pasien: 'BPJS', pendapatan_lain: 0, status_pembayaran: 'Ditanggung BPJS' })).toBeNull();
    expect(getCancellablePayment({ ...umum, biaya_periksa: 0, pendapatan_lain: 0, status_pembayaran: 'Lunas' })).toBeNull();
    expect(
      getCancellablePayment({ ...umum, status_pembayaran: 'Piutang', tanggal_bayar: '2026-12-01', piutang_nominal: 50000 })
    ).toBeNull();
    // A legacy row with an empty status counts as settled for revenue but is not offered here,
    // because cancel_visit_payment accepts only Lunas and Piutang.
    expect(getCancellablePayment({ ...umum, status_pembayaran: null })).toBeNull();
  });

  it('includes extra charges of a BPJS patient, as the cashier does', () => {
    const v = { ...umum, jenis_pasien: 'BPJS', status_pembayaran: 'Lunas', jenis_pembayaran: 'Tunai' };
    expect(getCancellablePayment(v)?.total).toBe(15000);
  });
});

describe('buildCancellationFromVisit', () => {
  it('stores the same amounts the RPC computes', () => {
    const v = {
      ...umum,
      status_pembayaran: 'Lunas',
      jenis_pembayaran: 'Tunai',
      tanggal_bayar: '2026-12-01',
      tanggal_pelunasan: '2026-12-03',
      nominal_pelunasan: 20000,
      metode_pelunasan: 'TF',
    };
    expect(buildCancellationFromVisit({ ...v, id: 'v2' }, '2026-12-05')).toEqual({
      visit_id: 'v2',
      tanggal_batal: '2026-12-05',
      jenis_pasien: 'UMUM',
      tanggal_bayar: '2026-12-01',
      metode_bayar: 'Tunai',
      nominal_bayar: 30000,
      tanggal_pelunasan: '2026-12-03',
      metode_pelunasan: 'TF',
      nominal_pelunasan: 20000,
    });
  });

  it('returns null when there is nothing to cancel', () => {
    expect(buildCancellationFromVisit({ ...umum, id: 'x', status_pembayaran: 'Menunggu Kasir' }, '2026-12-05')).toBeNull();
  });
});

describe('cancellationCashEvents', () => {
  const row: PaymentCancellationCashRow = {
    visit_id: 'v1',
    tanggal_batal: '2026-12-04',
    jenis_pasien: 'UMUM',
    tanggal_bayar: '2026-12-01',
    metode_bayar: 'Tunai',
    nominal_bayar: 30000,
    tanggal_pelunasan: '2026-12-03',
    metode_pelunasan: 'TF',
    nominal_pelunasan: 20000,
  };

  it('keeps the original receipts and reverses them on the cancellation date', () => {
    expect(cancellationCashEvents(row)).toEqual([
      { date: '2026-12-01', amount: 30000, method: 'Tunai', kind: 'original' },
      { date: '2026-12-03', amount: 20000, method: 'TF', kind: 'original' },
      { date: '2026-12-04', amount: -30000, method: 'Tunai', kind: 'reversal' },
      { date: '2026-12-04', amount: -20000, method: 'TF', kind: 'reversal' },
    ]);
  });

  it('accepts numeric strings as PostgREST returns them', () => {
    const fromApi = { ...row, nominal_bayar: '30000.00', nominal_pelunasan: '20000.00' } as unknown as PaymentCancellationCashRow;
    expect(sum(cancellationCashEvents(fromApi))).toBe(0);
  });

  it('sums to zero over all time, so cancelling never creates or loses money', () => {
    expect(sum(cancellationCashEvents(row))).toBe(0);
  });

  it('limits the sum to the range', () => {
    expect(cancellationsCashInRange([row], '2026-12-01', '2026-12-01')).toBe(30000);
    expect(cancellationsCashInRange([row], '2026-12-01', '2026-12-03')).toBe(50000);
    expect(cancellationsCashInRange([row], '2026-12-04', '2026-12-04')).toBe(-50000);
    expect(cancellationsCashInRange([row], '2026-12-01', '2026-12-31')).toBe(0);
    expect(cancellationsCashInRange([row])).toBe(0);
  });
});

describe('cash books after a cancellation (REQ-025-04)', () => {
  const cancelOn = (v: CashDateVisit & { id: string }, date: string) => {
    const row = buildCancellationFromVisit(v, date);
    if (!row) throw new Error('fixture must be cancellable');
    return row;
  };

  it('keeps the payment day unchanged and reduces the cancellation day', () => {
    const row = cancelOn(lunasTunai, '2026-12-03');
    const visits = [afterReset(lunasTunai)];

    const day = (d: string) => drawerCashEntriesWithCancellations(visits, [row], d, d);
    expect(day('2026-12-01')).toEqual([{ visitId: 'v1', date: '2026-12-01', amount: 50000 }]);
    expect(day('2026-12-02')).toEqual([]);
    expect(day('2026-12-03')).toEqual([{ visitId: 'v1', date: '2026-12-03', amount: -50000 }]);
  });

  it('nets to zero on a same-day cancellation', () => {
    const row = cancelOn(lunasTunai, '2026-12-01');
    const entries = drawerCashEntriesWithCancellations([afterReset(lunasTunai)], [row], '2026-12-01', '2026-12-01');
    expect(entries).toEqual([]);
    expect(cancellationsCashInRange([row], '2026-12-01', '2026-12-01')).toBe(0);
  });

  it('moves money from the drawer to transfer when paid again by TF the same day', () => {
    const row = cancelOn(lunasTunai, '2026-12-01');
    const repaid = { ...afterReset(lunasTunai), status_pembayaran: 'Lunas', jenis_pembayaran: 'TF', tanggal_bayar: '2026-12-01' };

    expect(drawerCashEntriesWithCancellations([repaid], [row], '2026-12-01', '2026-12-01')).toEqual([]);
    const events = periodCashEvents([repaid], [row]).filter((e) => e.date === '2026-12-01');
    expect(sum(events.filter((e) => e.method === 'Tunai'))).toBe(0);
    expect(sum(events.filter((e) => e.method === 'TF'))).toBe(50000);
    expect(sum(events)).toBe(50000);
  });

  it('keeps cash in the drawer when paid again by Tunai the same day', () => {
    const row = cancelOn(lunasTunai, '2026-12-01');
    const repaid = { ...afterReset(lunasTunai), status_pembayaran: 'Lunas', jenis_pembayaran: 'Tunai', tanggal_bayar: '2026-12-01' };
    expect(drawerCashEntriesWithCancellations([repaid], [row], '2026-12-01', '2026-12-01')).toEqual([
      { visitId: 'v1', date: '2026-12-01', amount: 50000 },
    ]);
  });

  it('leaves a transfer cancellation out of the drawer (REQ-019-03.4)', () => {
    const tf = { ...lunasTunai, jenis_pembayaran: 'TF' };
    const row = cancelOn(tf, '2026-12-02');
    expect(drawerCashEntriesWithCancellations([afterReset(tf)], [row], '2026-12-01', '2026-12-31')).toEqual([]);
    const events = periodCashEvents([afterReset(tf)], [row]);
    expect(events).toEqual([
      { date: '2026-12-01', amount: 50000, method: 'TF', jenisPasien: 'UMUM' },
      { date: '2026-12-02', amount: -50000, method: 'TF', jenisPasien: 'UMUM' },
    ]);
  });

  it('matches the figures before the cancellation for every earlier day', () => {
    const v = {
      ...umum,
      id: 'v3',
      status_pembayaran: 'Lunas',
      jenis_pembayaran: 'Tunai',
      tanggal_bayar: '2026-12-01',
      tanggal_pelunasan: '2026-12-02',
      nominal_pelunasan: 20000,
      metode_pelunasan: 'Tunai',
    };
    const before = drawerCashEntries([v], '2026-12-01', '2026-12-02');
    const row = cancelOn(v, '2026-12-05');
    const after = drawerCashEntriesWithCancellations([afterReset(v)], [row], '2026-12-01', '2026-12-02');
    expect(after).toEqual(before);
  });

  it('equals the plain F-021 figures when there are no cancellations (INV-025-1)', () => {
    const visits = [lunasTunai, { ...lunasTunai, id: 'v4', jenis_pembayaran: 'TF' }];
    expect(drawerCashEntriesWithCancellations(visits, [], '2026-12-01', '2026-12-31')).toEqual(
      drawerCashEntries(visits, '2026-12-01', '2026-12-31')
    );
    expect(periodCashEvents(visits, []).map(({ date, amount, method }) => ({ date, amount, method }))).toEqual(
      visits.flatMap((v) => getVisitCashEvents(v))
    );
  });

  it('skips queue-cancelled visits like the Dashboard always did', () => {
    expect(periodCashEvents([{ ...lunasTunai, status_pembayaran: 'Batal' }], [])).toEqual([]);
  });
});

describe('countDrawerVisits', () => {
  it('counts visits whose cash is still in the drawer for the entries given', () => {
    expect(
      countDrawerVisits([
        { visitId: 'a', date: '2026-12-01', amount: 50000 },
        { visitId: 'a', date: '2026-12-02', amount: 20000 },
        { visitId: 'b', date: '2026-12-01', amount: 50000 },
        { visitId: 'b', date: '2026-12-03', amount: -50000 },
        { visitId: 'c', date: '2026-12-03', amount: -30000 },
      ])
    ).toBe(1);
  });
});

describe('cancellationOrFilter', () => {
  it('selects rows reversed, first paid, or paid off in the range', () => {
    expect(cancellationOrFilter('2026-12-01', '2026-12-31')).toBe(
      'and(tanggal_batal.gte.2026-12-01,tanggal_batal.lte.2026-12-31),' +
        'and(tanggal_bayar.gte.2026-12-01,tanggal_bayar.lte.2026-12-31),' +
        'and(tanggal_pelunasan.gte.2026-12-01,tanggal_pelunasan.lte.2026-12-31)'
    );
  });
});

describe('validateCancellationReason', () => {
  it('requires 5 to 500 characters after trimming', () => {
    expect(validateCancellationReason('')).toBe('Alasan pembatalan wajib diisi, minimal 5 karakter.');
    expect(validateCancellationReason('  abc  ')).toBe('Alasan pembatalan wajib diisi, minimal 5 karakter.');
    expect(validateCancellationReason('Salah metode, seharusnya transfer')).toBeNull();
    expect(validateCancellationReason('x'.repeat(501))).toBe('Alasan pembatalan maksimal 500 karakter.');
  });
});

describe('describePaymentCancellationError', () => {
  it('maps database codes to Indonesian messages', () => {
    expect(describePaymentCancellationError({ code: '42501', message: 'permission denied for function' })).toBe(
      'Hanya pemilik klinik yang dapat membatalkan pembayaran.'
    );
    expect(describePaymentCancellationError({ code: 'KC002', message: 'x' })).toBe(
      'Data pembayaran kunjungan ini baru saja berubah. Muat ulang antrean lalu coba lagi.'
    );
    expect(describePaymentCancellationError({ code: 'KC001', message: 'x' })).toBe(
      'Kunjungan ini tidak memiliki pembayaran yang bisa dibatalkan.'
    );
    expect(describePaymentCancellationError({ code: 'P0002', message: 'x' })).toBe('Kunjungan tidak ditemukan.');
    expect(describePaymentCancellationError({ code: 'PGRST202', message: 'Could not find the function' })).toBe(
      'Fitur pembatalan pembayaran belum aktif di database. Hubungi pengembang.'
    );
  });

  it('keeps the database message for a reason error and falls back for unknown errors', () => {
    expect(describePaymentCancellationError({ code: '22023', message: 'Alasan pembatalan maksimal 500 karakter.' })).toBe(
      'Alasan pembatalan maksimal 500 karakter.'
    );
    expect(describePaymentCancellationError(null)).toBe('Gagal membatalkan pembayaran. Coba lagi.');
  });
});

describe('paidVisitCancelQueueMessage', () => {
  it('points the owner to Batalkan Pembayaran and dokter_admin to the owner', () => {
    expect(paidVisitCancelQueueMessage(true)).toContain('Batalkan pembayarannya dulu');
    expect(paidVisitCancelQueueMessage(false)).toContain('minta pemilik klinik');
    expect(paidVisitCancelQueueMessage(false)).not.toContain('tombol Batalkan Pembayaran');
  });

  it('sends the owner to the cashier first when the paid visit is back at Menunggu Kasir', () => {
    const message = paidVisitCancelQueueMessage(true, false);
    expect(message).toContain('Selesaikan pembayarannya di kasir dulu');
    expect(message).not.toContain('Batalkan pembayarannya dulu');
  });
});

describe('describePaymentCancellationError session code', () => {
  it('shows the session message for 28000 instead of the owner message', () => {
    expect(describePaymentCancellationError({ code: '28000', message: 'x' })).toBe(
      'Sesi login tidak ditemukan. Silakan masuk ulang.'
    );
  });
});

describe('receiptStatusLabel', () => {
  it('never prints LUNAS for a visit that is back in the cashier queue', () => {
    expect(receiptStatusLabel({ status_pembayaran: 'Menunggu Kasir' }, false)).toBe('STATUS: BELUM LUNAS');
    expect(receiptStatusLabel({ status_pembayaran: 'Menunggu Kasir' }, true)).toBe('STATUS: BELUM LUNAS');
  });

  it('keeps the existing labels for settled visits', () => {
    expect(receiptStatusLabel({ status_pembayaran: 'Lunas' }, false)).toBe('STATUS: LUNAS');
    expect(receiptStatusLabel({ status_pembayaran: 'Lunas' }, true)).toBe('STATUS: LUNAS (BEBAS BIAYA / DISKON 100%)');
  });
});
