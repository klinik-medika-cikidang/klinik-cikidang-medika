// F-027 (CR-07): flexible TBC control card. Pure helpers shared by the screen card,
// the update and restart forms, and the TB 01 print card. The SQL in
// 20261206_f027_tbc_flexible_card.sql applies the same defaults and limits.

import {
  TBC_CLOSE_REASON_MAX_LENGTH,
  TBC_CLOSING_STATUSES,
  TBC_DEFAULT_DURATION,
  TBC_DEFAULT_EVALUATION_MONTHS,
  TBC_DOSIS_MAX_LENGTH,
  TBC_DURATION_OPTIONS,
  TBC_HASIL_EVALUASI_MAX_LENGTH,
  TBC_INTENSIVE_MONTHS,
  TBC_PHASE_DEFAULT_REGIMEN,
  TBC_REGIMEN_MAX_LENGTH,
  TBC_RESTART_REASON_MAX_LENGTH,
} from '@/constants/clinic';
import type { TbcEvaluationType, TbcProgram, TbcProgramMonth, TbcStatus } from '@/types/database';

export type TbcPhase = TbcProgramMonth['fase'];

export function normalizeTbcDuration(value: unknown): number {
  const n = Number(value);
  return (TBC_DURATION_OPTIONS as readonly number[]).includes(n) ? n : TBC_DEFAULT_DURATION;
}

/** Cards saved before the F-027 migration have no durasi_bulan and run 6 months. */
export function tbcDuration(p: Pick<TbcProgram, 'durasi_bulan'>): number {
  return normalizeTbcDuration(p.durasi_bulan);
}

export function tbcPhaseForMonth(bulan: number): TbcPhase {
  return bulan <= TBC_INTENSIVE_MONTHS ? 'Intensif' : 'Lanjutan';
}

/** Stored fase_pengobatan for the current month: Selesai once the last month is reached. */
export function tbcFaseForProgress(bulanKe: number, durasi: number): 'Intensif' | 'Lanjutan' | 'Selesai' {
  if (bulanKe <= TBC_INTENSIVE_MONTHS) return 'Intensif';
  return bulanKe < durasi ? 'Lanjutan' : 'Selesai';
}

export function defaultTbcMonth(bulan: number, durasi: number): TbcProgramMonth {
  const fase = tbcPhaseForMonth(bulan);
  const plannedSputum =
    (TBC_DEFAULT_EVALUATION_MONTHS as readonly number[]).includes(bulan) || bulan === durasi;
  return {
    bulan_ke: bulan,
    fase,
    regimen: TBC_PHASE_DEFAULT_REGIMEN[fase],
    dosis: null,
    jenis_evaluasi: plannedSputum ? 'Dahak BTA' : null,
    hasil_evaluasi: null,
  };
}

/**
 * Months 1..durasi. A stored row replaces the default of its month; rows past the
 * duration are ignored. Missing rows (card not yet backfilled) get the defaults.
 */
export function buildTbcMonths(
  durasi: number,
  stored?: readonly TbcProgramMonth[] | null
): TbcProgramMonth[] {
  const total = normalizeTbcDuration(durasi);
  const byMonth = new Map((stored ?? []).map((m) => [m.bulan_ke, m]));
  return Array.from({ length: total }, (_, i) => {
    const bulan = i + 1;
    const row = byMonth.get(bulan);
    const base = defaultTbcMonth(bulan, total);
    return row ? { ...base, ...row, fase: base.fase } : base;
  });
}

function isUntouchedDefault(row: TbcProgramMonth, durasi: number): boolean {
  const d = defaultTbcMonth(row.bulan_ke, durasi);
  return (
    row.regimen === d.regimen &&
    row.jenis_evaluasi === d.jenis_evaluasi &&
    !row.dosis?.trim() &&
    !row.hasil_evaluasi?.trim()
  );
}

/**
 * Form state when the doctor changes the duration. Months the doctor never touched follow
 * the new defaults (the planned last sputum check moves to the new last month); edited
 * months stay. Months past the new duration are kept in state so the form can warn and
 * so raising the duration again restores them; the save sends 1..durasi only.
 */
export function resizeTbcMonths(
  months: readonly TbcProgramMonth[],
  fromDurasi: number,
  toDurasi: number
): TbcProgramMonth[] {
  const byMonth = new Map(months.map((m) => [m.bulan_ke, m]));
  const last = Math.max(toDurasi, ...months.map((m) => m.bulan_ke));
  const out: TbcProgramMonth[] = [];
  for (let bulan = 1; bulan <= last; bulan++) {
    const row = byMonth.get(bulan);
    if (bulan > toDurasi) {
      if (row) out.push(row);
    } else if (!row || isUntouchedDefault(row, fromDurasi)) {
      out.push(defaultTbcMonth(bulan, toDurasi));
    } else {
      out.push(row);
    }
  }
  return out;
}

/**
 * Drug pick-up date of a month: start date plus (bulan - 1) calendar months. The date
 * is read as a local date so the clinic's timezone never shifts it by a day.
 */
export function tbcScheduleDate(tanggalMulai: string, bulan: number): Date {
  const [y, m, d] = tanggalMulai.split('-').map(Number);
  return new Date(y, m - 1 + (bulan - 1), d);
}

/** Trims, collapses inner whitespace and caps the length to the column size. */
export function normalizeTbcText(raw: string | null | undefined, maxLength: number): string {
  if (!raw) return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLength).trim();
}

export function normalizeTbcRegimen(raw: string | null | undefined): string {
  return normalizeTbcText(raw, TBC_REGIMEN_MAX_LENGTH);
}

/** Defaults first, then regimens already used on the card, deduplicated ignoring case and spacing. */
export function mergeTbcRegimens(
  defaults: readonly string[],
  stored: readonly (string | null | undefined)[]
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const raw of [...defaults, ...stored]) {
    const value = normalizeTbcRegimen(raw);
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    merged.push(value);
  }
  return merged;
}

export function resolveTbcRegimen(raw: string | null | undefined, options: readonly string[]): string {
  const value = normalizeTbcRegimen(raw);
  if (!value) return '';
  const key = value.toLowerCase();
  return options.find((opt) => normalizeTbcRegimen(opt).toLowerCase() === key) ?? value;
}

/** "Intensif (4FDC harian)" for the default intensive regimen, as the fixed card printed it. */
export function formatFaseRegimen(month: Pick<TbcProgramMonth, 'fase' | 'regimen'>): string {
  const isDefaultIntensive =
    month.fase === 'Intensif' && month.regimen === TBC_PHASE_DEFAULT_REGIMEN.Intensif;
  return `${month.fase} (${month.regimen}${isDefaultIntensive ? ' harian' : ''})`;
}

export function tbcEvaluationShortLabel(jenis: TbcEvaluationType): string {
  switch (jenis) {
    case 'Dahak BTA':
      return 'BTA';
    case 'Pemeriksaan Fisik':
      return 'Fisik';
    default:
      return jenis;
  }
}

export interface TbcEvaluationText {
  text: string;
  tone: 'result' | 'planned' | 'empty';
}

export function describeTbcEvaluation(
  month: Pick<TbcProgramMonth, 'bulan_ke' | 'jenis_evaluasi' | 'hasil_evaluasi'>
): TbcEvaluationText {
  const hasil = month.hasil_evaluasi?.trim();
  if (month.jenis_evaluasi && hasil) return { text: `${month.jenis_evaluasi}: ${hasil}`, tone: 'result' };
  if (month.jenis_evaluasi) return { text: `${month.jenis_evaluasi} (belum ada hasil)`, tone: 'planned' };
  if (hasil) return { text: hasil, tone: 'result' };
  // No initial result is stored, so month 1 only names the stage.
  return { text: month.bulan_ke === 1 ? 'Awal pengobatan' : '-', tone: 'empty' };
}

/** Months past `durasi` holding a dose or a result, which a save with that duration removes. */
export function monthsWithRecordedDataBeyond(
  months: readonly TbcProgramMonth[],
  durasi: number
): number[] {
  return months
    .filter((m) => m.bulan_ke > durasi && (m.dosis?.trim() || m.hasil_evaluasi?.trim()))
    .map((m) => m.bulan_ke)
    .sort((a, b) => a - b);
}

export interface TbcSaveInput {
  programId: string;
  durasi: number;
  bulanKe: number;
  status: TbcStatus;
  hasilDahakAkhir: string;
  catatan: string;
  months: readonly TbcProgramMonth[];
  alasanTutup?: string;
}

export function isClosingTbcStatus(status: TbcStatus): boolean {
  return (TBC_CLOSING_STATUSES as readonly TbcStatus[]).includes(status);
}

/** Same rule and message as tbc_save_card for the closing note. */
export function validateTbcClose(status: TbcStatus, alasan: string | null | undefined): string | null {
  const text = (alasan ?? '').replace(/\s+/g, ' ').trim();
  if (status === 'Ditutup' && !text) return 'Alasan penutupan kartu wajib diisi.';
  if (text.length > TBC_CLOSE_REASON_MAX_LENGTH) {
    return `Keterangan penutupan kartu maksimal ${TBC_CLOSE_REASON_MAX_LENGTH} karakter.`;
  }
  return null;
}

/** Parameters of the tbc_save_card RPC. */
export function buildTbcSaveParams(input: TbcSaveInput) {
  const durasi = normalizeTbcDuration(input.durasi);
  const bulanKe = Math.min(Math.max(Math.trunc(input.bulanKe) || 1, 1), durasi);
  return {
    p_program_id: input.programId,
    p_durasi_bulan: durasi,
    p_bulan_ke: bulanKe,
    p_fase_pengobatan: tbcFaseForProgress(bulanKe, durasi),
    p_status_tbc: input.status,
    p_hasil_dahak_akhir: input.hasilDahakAkhir,
    p_catatan: input.catatan.trim() || null,
    // The note is sent only with a closing status, so reopening a card clears it.
    p_alasan_tutup: isClosingTbcStatus(input.status)
      ? normalizeTbcText(input.alasanTutup, TBC_CLOSE_REASON_MAX_LENGTH) || null
      : null,
    p_months: buildTbcMonths(durasi, input.months).map((m) => ({
      bulan_ke: m.bulan_ke,
      regimen: normalizeTbcRegimen(m.regimen) || TBC_PHASE_DEFAULT_REGIMEN[m.fase],
      dosis: normalizeTbcText(m.dosis, TBC_DOSIS_MAX_LENGTH) || null,
      jenis_evaluasi: m.jenis_evaluasi,
      hasil_evaluasi: normalizeTbcText(m.hasil_evaluasi, TBC_HASIL_EVALUASI_MAX_LENGTH) || null,
    })),
  };
}

export interface TbcRestartInput {
  alasan: string;
  tanggalMulaiBaru: string;
  tanggalMulaiLama: string;
  durasi: number;
}

/** Same rules and messages as tbc_restart_card, checked before the request is sent. */
export function validateTbcRestart(input: TbcRestartInput): string | null {
  const alasan = input.alasan.replace(/\s+/g, ' ').trim();
  if (!alasan) return 'Alasan mulai ulang wajib diisi.';
  if (alasan.length > TBC_RESTART_REASON_MAX_LENGTH) {
    return `Alasan mulai ulang maksimal ${TBC_RESTART_REASON_MAX_LENGTH} karakter.`;
  }
  if (!(TBC_DURATION_OPTIONS as readonly number[]).includes(input.durasi)) {
    return 'Durasi pengobatan harus 6 sampai 9 bulan.';
  }
  if (!input.tanggalMulaiBaru) return 'Tanggal mulai baru wajib diisi.';
  // YYYY-MM-DD strings compare in date order.
  if (input.tanggalMulaiBaru < input.tanggalMulaiLama) {
    return 'Tanggal mulai baru tidak boleh sebelum tanggal mulai kartu lama.';
  }
  return null;
}

export function buildTbcReminderMessage(patientName: string, durasi: number): string {
  return `Halo ${patientName}, kami dari Tim Layanan TB DOTS Klinik Pratama Cikidang Medika mengingatkan jadwal kontrol berkala dan pengambilan obat OAT rutin. Mohon kesediaannya untuk hadir kontrol ke klinik demi kelancaran masa pemulihan pengobatan ${durasi} bulan. Terima kasih.`;
}
