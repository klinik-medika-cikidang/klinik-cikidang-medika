import { describe, expect, it } from 'vitest';
import {
  TBC_CLOSE_REASON_MAX_LENGTH,
  TBC_DOSIS_MAX_LENGTH,
  TBC_REGIMEN_MAX_LENGTH,
  TBC_REGIMEN_OPTIONS,
  TBC_RESTART_REASON_MAX_LENGTH,
} from '@/constants/clinic';
import type { TbcProgramMonth } from '@/types/database';
import {
  buildTbcMonths,
  buildTbcReminderMessage,
  buildTbcSaveParams,
  isClosingTbcStatus,
  describeTbcEvaluation,
  formatFaseRegimen,
  mergeTbcRegimens,
  monthsWithRecordedDataBeyond,
  normalizeTbcDuration,
  normalizeTbcRegimen,
  normalizeTbcText,
  resizeTbcMonths,
  resolveTbcRegimen,
  tbcDuration,
  tbcFaseForProgress,
  tbcPhaseForMonth,
  tbcScheduleDate,
  validateTbcClose,
  validateTbcRestart,
} from '@/lib/tbc-card';

const month = (overrides: Partial<TbcProgramMonth> & { bulan_ke: number }): TbcProgramMonth => ({
  fase: overrides.bulan_ke <= 2 ? 'Intensif' : 'Lanjutan',
  regimen: overrides.bulan_ke <= 2 ? '4FDC' : '2FDC',
  dosis: null,
  jenis_evaluasi: null,
  hasil_evaluasi: null,
  ...overrides,
});

describe('F-027 duration', () => {
  it('accepts 6 to 9 months', () => {
    for (const d of [6, 7, 8, 9]) expect(normalizeTbcDuration(d)).toBe(d);
    expect(normalizeTbcDuration('8')).toBe(8);
  });

  it('falls back to 6 for missing or out-of-range values', () => {
    for (const d of [undefined, null, 0, 5, 10, 7.5, 'abc']) expect(normalizeTbcDuration(d)).toBe(6);
  });

  it('reads a card stored before the migration as 6 months', () => {
    expect(tbcDuration({})).toBe(6);
    expect(tbcDuration({ durasi_bulan: 9 })).toBe(9);
  });
});

describe('F-027 phases', () => {
  it('keeps months 1 and 2 intensive and the rest continuation', () => {
    expect(tbcPhaseForMonth(1)).toBe('Intensif');
    expect(tbcPhaseForMonth(2)).toBe('Intensif');
    expect(tbcPhaseForMonth(3)).toBe('Lanjutan');
    expect(tbcPhaseForMonth(9)).toBe('Lanjutan');
  });

  it('marks the stored phase Selesai only at the chosen last month', () => {
    expect(tbcFaseForProgress(2, 6)).toBe('Intensif');
    expect(tbcFaseForProgress(5, 6)).toBe('Lanjutan');
    expect(tbcFaseForProgress(6, 6)).toBe('Selesai');
    expect(tbcFaseForProgress(6, 9)).toBe('Lanjutan');
    expect(tbcFaseForProgress(8, 9)).toBe('Lanjutan');
    expect(tbcFaseForProgress(9, 9)).toBe('Selesai');
  });
});

describe('F-027 buildTbcMonths', () => {
  it('generates the old 6-month card when nothing is stored', () => {
    const months = buildTbcMonths(6, []);
    expect(months.map((m) => m.bulan_ke)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(months.map((m) => m.regimen)).toEqual(['4FDC', '4FDC', '2FDC', '2FDC', '2FDC', '2FDC']);
    expect(months.map((m) => m.fase)).toEqual(['Intensif', 'Intensif', 'Lanjutan', 'Lanjutan', 'Lanjutan', 'Lanjutan']);
    expect(months.filter((m) => m.jenis_evaluasi === 'Dahak BTA').map((m) => m.bulan_ke)).toEqual([2, 5, 6]);
  });

  it('plans the last sputum check in the last month of a 9-month card', () => {
    const months = buildTbcMonths(9, null);
    expect(months).toHaveLength(9);
    expect(months.filter((m) => m.jenis_evaluasi).map((m) => m.bulan_ke)).toEqual([2, 5, 9]);
  });

  it('never invents a dose or an evaluation result', () => {
    for (const m of buildTbcMonths(9)) {
      expect(m.dosis).toBeNull();
      expect(m.hasil_evaluasi).toBeNull();
    }
  });

  it('uses stored rows over the defaults and ignores rows past the duration', () => {
    const stored = [
      month({ bulan_ke: 1, regimen: 'RHZE', dosis: '3 tablet' }),
      month({ bulan_ke: 3, jenis_evaluasi: 'Rontgen', hasil_evaluasi: 'Membaik' }),
      month({ bulan_ke: 8, regimen: 'RH' }),
    ];
    const months = buildTbcMonths(7, stored);
    expect(months).toHaveLength(7);
    expect(months[0]).toMatchObject({ regimen: 'RHZE', dosis: '3 tablet', fase: 'Intensif' });
    expect(months[2]).toMatchObject({ jenis_evaluasi: 'Rontgen', hasil_evaluasi: 'Membaik' });
    expect(months[6]).toMatchObject({ bulan_ke: 7, regimen: '2FDC', jenis_evaluasi: 'Dahak BTA' });
  });

  it('derives the phase from the month even when a stored row says otherwise', () => {
    const months = buildTbcMonths(6, [month({ bulan_ke: 3, fase: 'Intensif' })]);
    expect(months[2].fase).toBe('Lanjutan');
  });
});

describe('F-027 tbcScheduleDate', () => {
  it('adds one calendar month per row from the start date', () => {
    const d = tbcScheduleDate('2026-01-15', 1);
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 0, 15]);
    const last = tbcScheduleDate('2026-01-15', 9);
    expect([last.getFullYear(), last.getMonth(), last.getDate()]).toEqual([2026, 8, 15]);
  });

  it('crosses the year boundary', () => {
    const d = tbcScheduleDate('2026-11-03', 4);
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2027, 1, 3]);
  });
});

describe('F-027 regimen normalization', () => {
  it('trims, collapses whitespace and caps the length', () => {
    expect(normalizeTbcRegimen('  2RHZE  /  4RH ')).toBe('2RHZE / 4RH');
    expect(normalizeTbcRegimen('x'.repeat(TBC_REGIMEN_MAX_LENGTH + 5))).toHaveLength(TBC_REGIMEN_MAX_LENGTH);
    expect(normalizeTbcRegimen(null)).toBe('');
  });

  it('lists defaults first and adds regimens used on the card once', () => {
    expect(mergeTbcRegimens(TBC_REGIMEN_OPTIONS, ['rhze', 'RHZE + Streptomisin', 'rhze  + streptomisin', null])).toEqual([
      '4FDC',
      '2FDC',
      'RHZE',
      'RHZ',
      'RH',
      'RHZE + Streptomisin',
    ]);
  });

  it('reuses an existing spelling and keeps a new one as typed', () => {
    const options = mergeTbcRegimens(TBC_REGIMEN_OPTIONS, []);
    expect(resolveTbcRegimen(' rhze ', options)).toBe('RHZE');
    expect(resolveTbcRegimen('  2HRZE/4HR ', options)).toBe('2HRZE/4HR');
    expect(resolveTbcRegimen('   ', options)).toBe('');
  });

  it('normalizes dose text without interpreting it', () => {
    expect(normalizeTbcText('  3 tab   4FDC\n1x sehari ', TBC_DOSIS_MAX_LENGTH)).toBe('3 tab 4FDC 1x sehari');
  });
});

describe('F-027 display text', () => {
  it('keeps the old print text for default regimens', () => {
    expect(formatFaseRegimen(month({ bulan_ke: 1 }))).toBe('Intensif (4FDC harian)');
    expect(formatFaseRegimen(month({ bulan_ke: 4 }))).toBe('Lanjutan (2FDC)');
    expect(formatFaseRegimen(month({ bulan_ke: 1, regimen: 'RHZE' }))).toBe('Intensif (RHZE)');
  });

  it('describes results, planned checks and empty months', () => {
    expect(describeTbcEvaluation(month({ bulan_ke: 1 }))).toEqual({ text: 'Awal pengobatan', tone: 'empty' });
    expect(describeTbcEvaluation(month({ bulan_ke: 3 }))).toEqual({ text: '-', tone: 'empty' });
    expect(describeTbcEvaluation(month({ bulan_ke: 2, jenis_evaluasi: 'Dahak BTA' }))).toEqual({
      text: 'Dahak BTA (belum ada hasil)',
      tone: 'planned',
    });
    expect(
      describeTbcEvaluation(month({ bulan_ke: 5, jenis_evaluasi: 'Rontgen', hasil_evaluasi: 'Infiltrat berkurang' }))
    ).toEqual({ text: 'Rontgen: Infiltrat berkurang', tone: 'result' });
  });

  it('puts the chosen duration in the WhatsApp reminder', () => {
    expect(buildTbcReminderMessage('Pasien', 9)).toContain('pengobatan 9 bulan');
    expect(buildTbcReminderMessage('Pasien', 6)).toContain('pengobatan 6 bulan');
  });
});

describe('F-027 buildTbcSaveParams', () => {
  const base = {
    programId: 'program-1',
    durasi: 9,
    bulanKe: 4,
    status: 'Dalam Pengobatan' as const,
    hasilDahakAkhir: 'Belum Periksa',
    catatan: '  ',
    months: [month({ bulan_ke: 1, regimen: ' rhze ', dosis: '  3 tablet ' })],
  };

  it('sends one row per month of the chosen duration with normalized text', () => {
    const params = buildTbcSaveParams(base);
    expect(params.p_durasi_bulan).toBe(9);
    expect(params.p_months).toHaveLength(9);
    expect(params.p_months[0]).toEqual({
      bulan_ke: 1,
      regimen: 'rhze',
      dosis: '3 tablet',
      jenis_evaluasi: null,
      hasil_evaluasi: null,
    });
    expect(params.p_catatan).toBeNull();
    expect(params.p_fase_pengobatan).toBe('Lanjutan');
  });

  it('clamps the current month to a lowered duration and marks it Selesai', () => {
    const params = buildTbcSaveParams({ ...base, durasi: 6, bulanKe: 8 });
    expect(params.p_bulan_ke).toBe(6);
    expect(params.p_fase_pengobatan).toBe('Selesai');
    expect(params.p_months.map((m) => m.bulan_ke)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('falls back to the phase default when the regimen is blank', () => {
    const params = buildTbcSaveParams({ ...base, months: [month({ bulan_ke: 3, regimen: '   ' })] });
    expect(params.p_months[2].regimen).toBe('2FDC');
  });

  it('reports later months that would lose recorded data', () => {
    const months = [
      month({ bulan_ke: 7, dosis: '2 tablet' }),
      month({ bulan_ke: 8 }),
      month({ bulan_ke: 9, hasil_evaluasi: 'Negatif' }),
    ];
    expect(monthsWithRecordedDataBeyond(months, 6)).toEqual([7, 9]);
    expect(monthsWithRecordedDataBeyond(months, 9)).toEqual([]);
  });
});

describe('F-027 closing a card (client feedback 14 Dec 2026)', () => {
  const base = {
    programId: 'program-1',
    durasi: 6,
    bulanKe: 3,
    status: 'Pindah Berobat' as const,
    hasilDahakAkhir: 'Belum Periksa',
    catatan: '',
    months: [],
  };

  it('offers RHZ as a suggested regimen', () => {
    expect(TBC_REGIMEN_OPTIONS).toContain('RHZ');
    expect(resolveTbcRegimen(' rhz ', mergeTbcRegimens(TBC_REGIMEN_OPTIONS, []))).toBe('RHZ');
  });

  it('marks only the transfer and other-reason statuses as closing', () => {
    expect(isClosingTbcStatus('Pindah Berobat')).toBe(true);
    expect(isClosingTbcStatus('Ditutup')).toBe(true);
    expect(isClosingTbcStatus('Putus Berobat')).toBe(false);
    expect(isClosingTbcStatus('Dalam Pengobatan')).toBe(false);
  });

  it('sends the normalized note with a closing status', () => {
    const params = buildTbcSaveParams({ ...base, alasanTutup: '  Lanjut di   Puskesmas Cikidang ' });
    expect(params.p_status_tbc).toBe('Pindah Berobat');
    expect(params.p_alasan_tutup).toBe('Lanjut di Puskesmas Cikidang');
  });

  it('sends no note when the card is not closed, so reopening clears it', () => {
    const params = buildTbcSaveParams({ ...base, status: 'Dalam Pengobatan', alasanTutup: 'Lanjut di Puskesmas' });
    expect(params.p_alasan_tutup).toBeNull();
    expect(buildTbcSaveParams({ ...base, alasanTutup: '   ' }).p_alasan_tutup).toBeNull();
  });

  it('requires a reason for Ditutup but not for Pindah Berobat', () => {
    expect(validateTbcClose('Ditutup', '  ')).toBe('Alasan penutupan kartu wajib diisi.');
    expect(validateTbcClose('Ditutup', 'Pasien menolak melanjutkan')).toBeNull();
    expect(validateTbcClose('Pindah Berobat', '')).toBeNull();
    expect(validateTbcClose('Dalam Pengobatan', null)).toBeNull();
  });

  it('caps the note length', () => {
    expect(validateTbcClose('Pindah Berobat', 'a'.repeat(TBC_CLOSE_REASON_MAX_LENGTH + 1))).toBe(
      `Keterangan penutupan kartu maksimal ${TBC_CLOSE_REASON_MAX_LENGTH} karakter.`
    );
  });
});

describe('F-027 validateTbcRestart', () => {
  const valid = { alasan: 'Hasil evaluasi bulan 5 positif', tanggalMulaiBaru: '2026-06-01', tanggalMulaiLama: '2026-01-05', durasi: 6 };

  it('accepts a reason, a valid duration and a start date on or after the old start', () => {
    expect(validateTbcRestart(valid)).toBeNull();
    expect(validateTbcRestart({ ...valid, tanggalMulaiBaru: valid.tanggalMulaiLama })).toBeNull();
  });

  it('requires a reason', () => {
    expect(validateTbcRestart({ ...valid, alasan: '   ' })).toBe('Alasan mulai ulang wajib diisi.');
  });

  it('caps the reason length', () => {
    expect(validateTbcRestart({ ...valid, alasan: 'a'.repeat(TBC_RESTART_REASON_MAX_LENGTH + 1) })).toBe(
      `Alasan mulai ulang maksimal ${TBC_RESTART_REASON_MAX_LENGTH} karakter.`
    );
  });

  it('rejects a missing date or one before the old start', () => {
    expect(validateTbcRestart({ ...valid, tanggalMulaiBaru: '' })).toBe('Tanggal mulai baru wajib diisi.');
    expect(validateTbcRestart({ ...valid, tanggalMulaiBaru: '2025-12-31' })).toBe(
      'Tanggal mulai baru tidak boleh sebelum tanggal mulai kartu lama.'
    );
  });

  it('rejects a duration outside 6 to 9 months', () => {
    expect(validateTbcRestart({ ...valid, durasi: 12 })).toBe('Durasi pengobatan harus 6 sampai 9 bulan.');
  });
});

describe('F-027 resizeTbcMonths', () => {
  it('moves the planned last check when untouched months follow a longer duration', () => {
    const resized = resizeTbcMonths(buildTbcMonths(6), 6, 9);
    expect(resized).toHaveLength(9);
    expect(resized.filter((m) => m.jenis_evaluasi).map((m) => m.bulan_ke)).toEqual([2, 5, 9]);
  });

  it('keeps months the doctor edited', () => {
    const months = buildTbcMonths(6, [month({ bulan_ke: 6, jenis_evaluasi: 'Dahak BTA', hasil_evaluasi: 'Negatif' })]);
    const resized = resizeTbcMonths(months, 6, 8);
    expect(resized[5]).toMatchObject({ jenis_evaluasi: 'Dahak BTA', hasil_evaluasi: 'Negatif' });
    expect(resized[7]).toMatchObject({ bulan_ke: 8, jenis_evaluasi: 'Dahak BTA' });
  });

  it('keeps later months in state when the duration is lowered, and the save drops them', () => {
    const months = buildTbcMonths(9, [month({ bulan_ke: 8, dosis: '2 tablet' })]);
    const resized = resizeTbcMonths(months, 9, 6);
    expect(resized.map((m) => m.bulan_ke)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(monthsWithRecordedDataBeyond(resized, 6)).toEqual([8]);
    expect(resized[5].jenis_evaluasi).toBe('Dahak BTA');
    const params = buildTbcSaveParams({
      programId: 'program-1',
      durasi: 6,
      bulanKe: 3,
      status: 'Dalam Pengobatan',
      hasilDahakAkhir: 'Belum Periksa',
      catatan: '',
      months: resized,
    });
    expect(params.p_months.map((m) => m.bulan_ke)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
