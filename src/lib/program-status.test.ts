import { describe, it, expect } from 'vitest';
import {
  circumcisionActiveSince,
  isActiveCircumcision,
  isActivePostCare,
  isActiveTbc,
  isDueTodayPostCare,
  isFinishedTbc,
  isMangkirTbc,
  isOverduePostCare,
  tbcMonthsElapsed,
  tbcStatusLabel,
} from './program-status';
import { TBC_STATUS_OPTIONS } from '@/constants/clinic';

describe('isActiveTbc', () => {
  it('treats patients under treatment or lost to follow-up as active', () => {
    expect(isActiveTbc({ status_tbc: 'Dalam Pengobatan' })).toBe(true);
    expect(isActiveTbc({ status_tbc: 'Mangkir' })).toBe(true);
  });

  it('treats finished treatment as inactive', () => {
    expect(isActiveTbc({ status_tbc: 'Sembuh' })).toBe(false);
    expect(isActiveTbc({ status_tbc: 'Pengobatan Lengkap' })).toBe(false);
  });

  it('treats the F-006 final outcomes as inactive', () => {
    expect(isActiveTbc({ status_tbc: 'Gagal' })).toBe(false);
    expect(isActiveTbc({ status_tbc: 'Putus Berobat' })).toBe(false);
    expect(isActiveTbc({ status_tbc: 'Meninggal' })).toBe(false);
  });

  it('treats a card closed for a transfer or another reason as inactive', () => {
    expect(isActiveTbc({ status_tbc: 'Pindah Berobat' })).toBe(false);
    expect(isActiveTbc({ status_tbc: 'Ditutup' })).toBe(false);
  });
});

describe('F-027 isFinishedTbc', () => {
  it('counts every final outcome as finished', () => {
    for (const status of ['Sembuh', 'Pengobatan Lengkap', 'Gagal', 'Putus Berobat', 'Meninggal', 'Pindah Berobat', 'Ditutup'] as const) {
      expect(isFinishedTbc({ status_tbc: status })).toBe(true);
    }
  });

  it('never counts an active state as finished', () => {
    expect(isFinishedTbc({ status_tbc: 'Dalam Pengobatan' })).toBe(false);
    expect(isFinishedTbc({ status_tbc: 'Mangkir' })).toBe(false);
  });

  it('splits the status menu into active and finished with nothing left over', () => {
    expect(TBC_STATUS_OPTIONS).toHaveLength(9);
    for (const option of TBC_STATUS_OPTIONS) {
      const row = { status_tbc: option.value };
      expect(isActiveTbc(row) !== isFinishedTbc(row)).toBe(true);
    }
  });

  it('labels the drop-out outcome apart from the active Mangkir state', () => {
    const dropOut = TBC_STATUS_OPTIONS.find((o) => o.value === 'Putus Berobat');
    expect(dropOut?.label).toBe('Putus Berobat (Drop-out)');
    expect(TBC_STATUS_OPTIONS.every((o) => o.description.length > 0)).toBe(true);
  });
});

describe('F-027 tbcStatusLabel', () => {
  it('shows the drop-out label and passes other values through', () => {
    expect(tbcStatusLabel('Putus Berobat')).toBe('Putus Berobat (Drop-out)');
    expect(tbcStatusLabel('Mangkir')).toBe('Mangkir');
    expect(tbcStatusLabel('Status Lama')).toBe('Status Lama');
  });
});

describe('F-027 tbcMonthsElapsed', () => {
  it('counts calendar months between the start and the reference date', () => {
    expect(tbcMonthsElapsed('2026-01-15', new Date(2026, 0, 31))).toBe(0);
    expect(tbcMonthsElapsed('2026-01-15', new Date(2026, 3, 1))).toBe(3);
    expect(tbcMonthsElapsed('2025-11-20', new Date(2026, 1, 1))).toBe(3);
  });
});

describe('F-027 isMangkirTbc', () => {
  const now = new Date(2026, 5, 10);
  const card = (status_tbc: Parameters<typeof isMangkirTbc>[0]['status_tbc'], bulan_ke: number) => ({
    status_tbc,
    bulan_ke,
    tanggal_mulai: '2026-01-05',
  });

  it('flags a card stored as Mangkir', () => {
    expect(isMangkirTbc(card('Mangkir', 5), now)).toBe(true);
  });

  it('flags a card under treatment that is behind its calendar month', () => {
    expect(isMangkirTbc(card('Dalam Pengobatan', 4), now)).toBe(true);
    expect(isMangkirTbc(card('Dalam Pengobatan', 5), now)).toBe(false);
  });

  it('never flags a finished card, however old', () => {
    for (const status of ['Sembuh', 'Pengobatan Lengkap', 'Gagal', 'Putus Berobat', 'Meninggal', 'Pindah Berobat', 'Ditutup'] as const) {
      expect(isMangkirTbc(card(status, 1), now)).toBe(false);
    }
  });

  it('counts a restarted patient once: the closed card is Gagal, the new card starts today', () => {
    const closed = { status_tbc: 'Gagal' as const, bulan_ke: 3, tanggal_mulai: '2026-01-05' };
    const restarted = { status_tbc: 'Dalam Pengobatan' as const, bulan_ke: 1, tanggal_mulai: '2026-06-10' };
    const cards = [closed, restarted];
    expect(cards.filter(isActiveTbc)).toHaveLength(1);
    expect(cards.filter((c) => isMangkirTbc(c, now))).toHaveLength(0);
  });
});

describe('isActiveCircumcision', () => {
  const today = '2026-10-30';

  it('starts the window 14 days before today', () => {
    expect(circumcisionActiveSince(today)).toBe('2026-10-16');
    expect(circumcisionActiveSince('2026-03-05')).toBe('2026-02-19');
  });

  it('keeps day 14 and drops day 15', () => {
    expect(isActiveCircumcision({ tanggal_tindakan: '2026-10-16' }, today)).toBe(true);
    expect(isActiveCircumcision({ tanggal_tindakan: '2026-10-15' }, today)).toBe(false);
  });

  it('keeps a procedure done today', () => {
    expect(isActiveCircumcision({ tanggal_tindakan: today }, today)).toBe(true);
  });

  it('never treats a row without a procedure date as active', () => {
    expect(isActiveCircumcision({ tanggal_tindakan: null }, today)).toBe(false);
    expect(isActiveCircumcision({ tanggal_tindakan: '' }, today)).toBe(false);
  });
});

describe('isActivePostCare', () => {
  it('treats waiting and missed controls as active', () => {
    expect(isActivePostCare({ status_kontrol: 'Menunggu' })).toBe(true);
    expect(isActivePostCare({ status_kontrol: 'Mangkir' })).toBe(true);
  });

  it('treats a completed control as inactive', () => {
    expect(isActivePostCare({ status_kontrol: 'Sudah Kontrol' })).toBe(false);
  });
});

describe('isOverduePostCare and isDueTodayPostCare', () => {
  const today = '2026-10-30';
  const row = (status_kontrol: 'Menunggu' | 'Mangkir' | 'Sudah Kontrol', tanggal_kontrol_berikutnya: string) => ({
    status_kontrol,
    tanggal_kontrol_berikutnya,
  });

  it('puts a Mangkir agenda in the late group only, whatever its date', () => {
    for (const date of ['2026-10-29', today, '2026-11-02']) {
      expect(isOverduePostCare(row('Mangkir', date), today)).toBe(true);
      expect(isDueTodayPostCare(row('Mangkir', date), today)).toBe(false);
    }
  });

  it('places a waiting agenda by its date', () => {
    expect(isOverduePostCare(row('Menunggu', '2026-10-29'), today)).toBe(true);
    expect(isDueTodayPostCare(row('Menunggu', today), today)).toBe(true);
    expect(isOverduePostCare(row('Menunggu', today), today)).toBe(false);
    expect(isOverduePostCare(row('Menunggu', '2026-10-31'), today)).toBe(false);
  });

  it('ignores a finished agenda', () => {
    expect(isOverduePostCare(row('Sudah Kontrol', '2026-10-01'), today)).toBe(false);
    expect(isDueTodayPostCare(row('Sudah Kontrol', today), today)).toBe(false);
  });
});
