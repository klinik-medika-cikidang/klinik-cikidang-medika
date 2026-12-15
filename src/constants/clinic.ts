/**
 * Canonical Clinic Constants & Configuration
 * Klinik Pratama Cikidang Medika
 */

import type { TbcEvaluationType, TbcStatus, TherapyPackageItemType } from '@/types/database';

export const CLINIC_PROFILE = {
  name: 'Klinik Pratama Cikidang Medika',
  shortName: 'Klinik Cikidang Medika',
  tagline: 'Layanan Kesehatan Terpadu Masyarakat Cikidang',
  address: 'Jl. Raya Cikidang KM. 01, Kec. Cikidang, Kab. Sukabumi, Jawa Barat 43367',
  phone: '0857-2090-0012',
  email: 'klinik.cikidangmedika@gmail.com',
  license: '503/012/K-PRATAMA/DPMPTSP/2024',
  faskesCode: '0122B004',
} as const;

export const DESA_OPTIONS = [
  'Cikidang',
  'Pangkalan',
  'Cicareuh',
  'Cijambe',
  'Mekar Nangka',
  'Cikiray',
  'Sampora',
  'Nangka Koneng',
  'Bumisari',
  'Taman Sari',
  'Gunung Malang',
  'Cikaray Toyibah',
  'Luar Daerah',
] as const;

export type DesaOption = typeof DESA_OPTIONS[number];

export const GELAR_OPTIONS = ['Tn.', 'Ny.', 'Nn.', 'An.', 'By.'] as const;
export type GelarOption = typeof GELAR_OPTIONS[number];

export const JENIS_KELAMIN_OPTIONS = ['Laki-laki', 'Perempuan'] as const;
export type JenisKelaminOption = typeof JENIS_KELAMIN_OPTIONS[number];

export const JENIS_KELAMIN_RM_CODE: Record<JenisKelaminOption, string> = {
  'Laki-laki': '01',
  Perempuan: '02',
} as const;

export const DESA_RM_CODE: Record<string, string> = {
  Cikidang: '01',
  Pangkalan: '02',
  Cicareuh: '03',
  Cijambe: '04',
  'Mekar Nangka': '05',
  Cikiray: '06',
  Sampora: '07',
  'Nangka Koneng': '08',
  Bumisari: '09',
  'Taman Sari': '10',
  'Gunung Malang': '11',
  'Cikaray Toyibah': '12',
  'Luar Daerah': '13',
  // Legacy alias compatibility
  Tamansari: '10',
  Gunungmalang: '11',
  Bumiasih: '09',
  Nangerang: '05',
} as const;

export const JENIS_PASIEN_OPTIONS = ['BPJS', 'UMUM'] as const;
export type JenisPasienOption = typeof JENIS_PASIEN_OPTIONS[number];

export const METODE_PEMBAYARAN_OPTIONS = ['Tunai', 'TF'] as const;
export type MetodePembayaranOption = typeof METODE_PEMBAYARAN_OPTIONS[number];

export const DEFAULT_TARIFFS = {
  umum: 150000,
  bpjs: 0,
} as const;

export const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const CASH_FLOW_CATEGORIES = {
  masuk: [
    'Kapitasi BPJS',
    'Setor Tunai',
    'Pendapatan Lain',
    'Rujukan USG / Lab',
  ],
  keluar: [
    'Pengeluaran Obat / Operasional',
    'Pengeluaran Non Klinik',
    'Operasional & Listrik/Air',
    'Honor & Transport',
    'Perlengkapan Medis',
    'Setor ke Rekening Pemilik',
  ],
} as const;

// F-020: the Kas Keluar form groups categories the way the clinic sheet splits them.
// Every category in CASH_FLOW_CATEGORIES.keluar appears in exactly one group (unit-tested).
export const CASH_FLOW_KELUAR_GROUPS: ReadonlyArray<{
  label: string;
  categories: ReadonlyArray<(typeof CASH_FLOW_CATEGORIES.keluar)[number]>;
}> = [
  {
    label: 'Klinik',
    categories: [
      'Pengeluaran Obat / Operasional',
      'Operasional & Listrik/Air',
      'Honor & Transport',
      'Perlengkapan Medis',
    ],
  },
  { label: 'Non Klinik', categories: ['Pengeluaran Non Klinik'] },
  { label: 'Setoran (bukan pengeluaran)', categories: ['Setor ke Rekening Pemilik'] },
];

export const EXPENSE_SCOPE_LABELS = { klinik: 'Klinik', non_klinik: 'Non Klinik' } as const;

export type CashFlowCategoryMasuk = typeof CASH_FLOW_CATEGORIES.masuk[number];
export type CashFlowCategoryKeluar = typeof CASH_FLOW_CATEGORIES.keluar[number];
export type CashFlowCategory = CashFlowCategoryMasuk | CashFlowCategoryKeluar;

export const REFERRAL_SERVICE_OPTIONS = [
  { id: 'infus', label: 'Infus' },
  { id: 'usg', label: 'USG' },
  { id: 'lab', label: 'Cek Lab' },
] as const;

// Midwife referral sources are stored in visits.bidan_rujukan exactly as the clinic
// wrote them in the register ("Bdn.Tari"). The list exists for display only; a new
// value from the register still renders through bidanDisplayName.
export const BIDAN_REFERRAL_SOURCES = [
  { id: 'Bdn.Ai', label: 'Bidan Ai' },
  { id: 'Bdn.Desi', label: 'Bidan Desi' },
  { id: 'Bdn.Dewi', label: 'Bidan Dewi' },
  { id: 'Bdn.Nida', label: 'Bidan Nida' },
  { id: 'Bdn.Novi', label: 'Bidan Novi' },
  { id: 'Bdn.Rila', label: 'Bidan Rila' },
  { id: 'Bdn.Tari', label: 'Bidan Tari' },
  { id: 'Bdn.Trie', label: 'Bidan Trie' },
  { id: 'Bdn.Ulfah', label: 'Bidan Ulfah' },
] as const;

export function bidanDisplayName(stored: string | null | undefined): string {
  const raw = (stored || '').trim();
  if (!raw) return '-';
  const known = BIDAN_REFERRAL_SOURCES.find((entry) => entry.id.toLowerCase() === raw.toLowerCase());
  return known ? known.label : raw.replace(/^bdn\.\s*/i, 'Bidan ');
}

export function normalizeBidanName(input: string | null | undefined): string | null {
  if (!input) return null;
  const raw = input.trim();
  if (!raw || raw === '-') return null;

  const known = BIDAN_REFERRAL_SOURCES.find(
    (b) => b.id.toLowerCase() === raw.toLowerCase() || b.label.toLowerCase() === raw.toLowerCase()
  );
  if (known) return known.id;

  const stripped = raw.replace(/^(bidan|bdn\.?)\s*/i, '').trim();
  if (!stripped) return null;

  const formatted = stripped
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');

  return `Bdn.${formatted}`;
}

// Mirrors the MONITOR column of the visit log, which is what the Puskesmas register
// reports are built from.
export const PUBLIC_HEALTH_PROGRAM_LABELS: Record<string, string> = {
  PTM: 'PTM (Penyakit Tidak Menular)',
  ANC: 'ANC (Antenatal Care)',
  KB: 'KB (Keluarga Berencana)',
  ELIMINASI_3: '3 Eliminasi (HIV, Sifilis, Hepatitis B)',
};

export const PUBLIC_HEALTH_PROGRAM_ORDER = ['PTM', 'ANC', 'KB', 'ELIMINASI_3'] as const;

// F-012: the kinds of line an owner can add to a therapy package.
export const THERAPY_PACKAGE_ITEM_TYPES: TherapyPackageItemType[] = ['TINDAKAN', 'OBAT', 'LAIN'];

export const THERAPY_PACKAGE_ITEM_LABELS: Record<TherapyPackageItemType, string> = {
  TINDAKAN: 'Tindakan',
  OBAT: 'Obat',
  LAIN: 'Lainnya',
};

// F-011: visit-level program category. UMUM is the default so every visit carries a
// category even when the patient is not in a special program.
export const VISIT_CATEGORY_VALUES = ['UMUM', 'ANC', 'PTM', 'KB', 'ELIMINASI_3'] as const;
export type VisitCategory = typeof VISIT_CATEGORY_VALUES[number];

export const VISIT_CATEGORY_LABELS: Record<VisitCategory, string> = {
  UMUM: 'Umum',
  ANC: 'ANC',
  PTM: 'PTM',
  KB: 'KB',
  ELIMINASI_3: '3 Eliminasi',
};

export const VISIT_CATEGORY_DEFAULT: VisitCategory = 'UMUM';

// The outpatient follow-up agenda. The 2026-10-08 revision renamed the old
// "Pemantauan Pos Rawat" label to this one; the code keeps the PostCare data model.
export const OBSERVASI_LABEL = 'Observasi';

// Triple Eliminasi is ANC plus the three elimination labs. Completeness read from these
// fields; a blank field is reported as missing, never guessed.
export const TRIPLE_ELIMINASI_LABS = [
  { key: 'hiv', label: 'HIV' },
  { key: 'hbsag', label: 'HBsAg' },
  { key: 'syphilis', label: 'Sipilis' },
] as const;

// F-015: suggested contraception methods. Staff can add other methods in the form;
// those are stored as free text in public_health_records.jenis_kb (VARCHAR(100)).
export const KB_METHOD_OPTIONS = [
  'Suntik 1 Bulan',
  'Suntik 2 Bulan',
  'Suntik 3 Bulan',
  'Pil KB',
  'IUD / Spiral',
  'Implan',
  'Kondom',
  'MOW / MOP',
] as const;

export const KB_METHOD_MAX_LENGTH = 100;

// F-016: Options for 100% free / discounted visit reasons
export const ALASAN_GRATIS_OPTIONS = [
  'Kontrol Pasca Tindakan',
  'Keluarga Dokter / Staf',
  'Bakti Sosial / Dhuafa',
  'Instruksi Khusus Dokter',
  'Garansi Pemeriksaan Ulang',
  'Lainnya',
] as const;

export type AlasanGratis = (typeof ALASAN_GRATIS_OPTIONS)[number];

// F-019: unpaid visits from earlier days stay in the cashier queue for this many days,
// so a patient who pays a day later can still be settled on the original visit row.
export const KASIR_CARRY_OVER_DAYS = 30;

export const KASIR_CARRY_OVER_STATUSES = [
  'Belum Bayar',
  'Menunggu Kasir',
  'Menunggu Pembayaran',
  'Piutang',
] as const;

// F-022: a circumcision stays on the active list for this many days, covering the H+7 control.
export const SIRKUMSISI_ACTIVE_DAYS = 14;

// F-027: TBC statuses offered in the update form. F-022 treats the first two as active.
// 'Putus Berobat' is stored apart from 'Mangkir' so a drop-out never counts as active.
export const TBC_ACTIVE_STATUSES = ['Dalam Pengobatan', 'Mangkir'] as const satisfies readonly TbcStatus[];

export const TBC_FINISHED_STATUSES = [
  'Sembuh',
  'Pengobatan Lengkap',
  'Gagal',
  'Putus Berobat',
  'Meninggal',
  'Pindah Berobat',
  'Ditutup',
] as const satisfies readonly TbcStatus[];

// Final statuses that close the card with a note: where treatment continues, or why it stopped.
export const TBC_CLOSING_STATUSES = ['Pindah Berobat', 'Ditutup'] as const satisfies readonly TbcStatus[];

export const TBC_STATUS_OPTIONS: ReadonlyArray<{ value: TbcStatus; label: string; description: string }> = [
  { value: 'Dalam Pengobatan', label: 'Dalam Pengobatan', description: 'Pasien aktif berobat dan mengambil OAT rutin' },
  { value: 'Mangkir', label: 'Mangkir', description: 'Tidak kontrol lebih dari 7 hari dari jadwal, masih bisa kembali berobat' },
  { value: 'Sembuh', label: 'Sembuh', description: 'Pengobatan selesai dengan hasil dahak BTA negatif' },
  { value: 'Pengobatan Lengkap', label: 'Pengobatan Lengkap', description: 'OAT tuntas sesuai durasi kartu tanpa data lab akhir' },
  { value: 'Gagal', label: 'Gagal', description: 'Hasil evaluasi tetap atau kembali positif selama pengobatan' },
  { value: 'Putus Berobat', label: 'Putus Berobat (Drop-out)', description: 'Berhenti minum OAT 2 bulan berturut-turut atau lebih' },
  { value: 'Meninggal', label: 'Meninggal', description: 'Pasien meninggal dunia selama masa pengobatan' },
  { value: 'Pindah Berobat', label: 'Pindah Berobat (Faskes Lain)', description: 'Pasien melanjutkan pengobatan di Puskesmas atau fasilitas kesehatan lain' },
  { value: 'Ditutup', label: 'Kartu Ditutup (Alasan Lain)', description: 'Kartu ditutup karena alasan lain, alasan wajib ditulis' },
];

// F-027 (CR-07): the doctor picks the treatment length per patient.
export const TBC_DURATION_OPTIONS = [6, 7, 8, 9] as const;
export const TBC_DEFAULT_DURATION = 6;
// Months 1 and 2 are always the intensive phase, whatever the duration.
export const TBC_INTENSIVE_MONTHS = 2;

// Suggested regimens; the doctor can type another one. Dose is always typed by the doctor.
export const TBC_REGIMEN_OPTIONS = ['4FDC', '2FDC', 'RHZE', 'RHZ', 'RH'] as const;
export const TBC_PHASE_DEFAULT_REGIMEN = { Intensif: '4FDC', Lanjutan: '2FDC' } as const;

export const TBC_EVALUATION_TYPES: readonly TbcEvaluationType[] = ['Dahak BTA', 'Rontgen', 'Lab', 'Pemeriksaan Fisik'];
// Months with a planned sputum check on a new card; the last month is added per duration.
export const TBC_DEFAULT_EVALUATION_MONTHS = [2, 5] as const;

// Column lengths in tbc_program_months and tbc_programs.alasan_mulai_ulang.
export const TBC_REGIMEN_MAX_LENGTH = 60;
export const TBC_DOSIS_MAX_LENGTH = 120;
export const TBC_HASIL_EVALUASI_MAX_LENGTH = 200;
export const TBC_RESTART_REASON_MAX_LENGTH = 500;
export const TBC_CLOSE_REASON_MAX_LENGTH = 500;

export const TBC_DAHAK_RESULT_OPTIONS = [
  'Belum Periksa',
  'Negatif (-)',
  'Positif (+)',
  'Positif (++)',
  'Positif (+++)',
] as const;
