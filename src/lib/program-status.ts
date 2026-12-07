import {
  SIRKUMSISI_ACTIVE_DAYS,
  TBC_ACTIVE_STATUSES,
  TBC_FINISHED_STATUSES,
  TBC_STATUS_OPTIONS,
} from '@/constants/clinic';
import type { Circumcision, PostCare, TbcProgram, TbcStatus } from '@/types/database';
import { formatLocalDateToYMD } from '@/lib/utils';

// Program Khusus and the dashboard alert banner share these definitions, so both
// screens count the same patients.

export function isActiveTbc(t: Pick<TbcProgram, 'status_tbc'>): boolean {
  return (TBC_ACTIVE_STATUSES as readonly TbcStatus[]).includes(t.status_tbc);
}

// An explicit list, so an unexpected legacy value is neither active nor finished.
export function isFinishedTbc(t: Pick<TbcProgram, 'status_tbc'>): boolean {
  return (TBC_FINISHED_STATUSES as readonly TbcStatus[]).includes(t.status_tbc);
}

/** UI label of a stored status; unknown legacy values are shown as stored. */
export function tbcStatusLabel(status: string): string {
  return TBC_STATUS_OPTIONS.find((o) => o.value === status)?.label ?? status;
}

/** Calendar months from the start date (YYYY-MM-DD, read as a local date) to `now`. */
export function tbcMonthsElapsed(tanggalMulai: string, now: Date): number {
  const [y, m] = tanggalMulai.split('-').map(Number);
  return (now.getFullYear() - y) * 12 + (now.getMonth() - (m - 1));
}

/**
 * Overdue control: stored as Mangkir, or still under treatment while more calendar
 * months have passed than the month recorded on the card. Final outcomes never count.
 */
export function isMangkirTbc(
  t: Pick<TbcProgram, 'status_tbc' | 'bulan_ke' | 'tanggal_mulai'>,
  now: Date = new Date()
): boolean {
  if (t.status_tbc === 'Mangkir') return true;
  if (t.status_tbc !== 'Dalam Pengobatan' || !t.tanggal_mulai) return false;
  return tbcMonthsElapsed(t.tanggal_mulai, now) > (t.bulan_ke || 1);
}

/** First procedure date that still counts as active for the given local `today` (YYYY-MM-DD). */
export function circumcisionActiveSince(today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  return formatLocalDateToYMD(new Date(y, m - 1, d - SIRKUMSISI_ACTIVE_DAYS));
}

// Imported rows without a procedure date cannot be placed in time, so they are never active.
export function isActiveCircumcision(
  c: Pick<Circumcision, 'tanggal_tindakan'>,
  today: string
): boolean {
  if (!c.tanggal_tindakan) return false;
  return c.tanggal_tindakan >= circumcisionActiveSince(today);
}

export function isActivePostCare(p: Pick<PostCare, 'status_kontrol'>): boolean {
  return p.status_kontrol === 'Menunggu' || p.status_kontrol === 'Mangkir';
}

type PostCareSchedule = Pick<PostCare, 'status_kontrol' | 'tanggal_kontrol_berikutnya'>;

/** A Mangkir agenda is late whatever its date, so it never also counts as due today. */
export function isOverduePostCare(p: PostCareSchedule, today: string): boolean {
  if (!isActivePostCare(p)) return false;
  return p.status_kontrol === 'Mangkir' || p.tanggal_kontrol_berikutnya < today;
}

export function isDueTodayPostCare(p: PostCareSchedule, today: string): boolean {
  return isActivePostCare(p) && !isOverduePostCare(p, today) && p.tanggal_kontrol_berikutnya === today;
}
