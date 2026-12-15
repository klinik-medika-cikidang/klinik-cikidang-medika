'use client';

import React, { useState } from 'react';
import {
  Warning,
  CheckCircle,
  CaretRight,
  Printer,
  ChatCircleText,
  Flask,
  XCircle,
  ArrowCounterClockwise,
} from '@phosphor-icons/react';
import { Lungs } from 'healthicons-react';
import { toast } from 'sonner';
import type { TbcProgram, TbcProgramMonth, TbcStatus } from '@/types/database';
import { isActiveTbc, isMangkirTbc, tbcStatusLabel } from '@/lib/program-status';
import {
  buildTbcMonths,
  buildTbcReminderMessage,
  describeTbcEvaluation,
  tbcDuration,
  tbcEvaluationShortLabel,
} from '@/lib/tbc-card';
import { TbTreatmentCardPrint } from '@/components/program-khusus/TbTreatmentCardPrint';
import { TbcUpdateModal } from '@/components/program-khusus/TbcUpdateModal';
import { TbcRestartModal } from '@/components/program-khusus/TbcRestartModal';

// Final outcomes get their own tone so Gagal or Meninggal never reads as a success.
const STATUS_BADGE_CLASS: Record<TbcStatus, string> = {
  'Dalam Pengobatan': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Mangkir: 'bg-rose-50 text-rose-800 border-rose-300',
  Sembuh: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Pengobatan Lengkap': 'bg-teal-50 text-teal-800 border-teal-200',
  Gagal: 'bg-amber-50 text-amber-900 border-amber-300',
  'Putus Berobat': 'bg-orange-50 text-orange-900 border-orange-300',
  Meninggal: 'bg-slate-100 text-slate-800 border-slate-300',
  'Pindah Berobat': 'bg-sky-50 text-sky-900 border-sky-300',
  Ditutup: 'bg-slate-100 text-slate-800 border-slate-300',
};

// Tailwind needs literal class names, so the 6-9 month layouts are listed out.
const STEPPER_COLS: Record<number, string> = {
  6: 'md:grid-cols-6',
  7: 'md:grid-cols-7',
  8: 'md:grid-cols-8',
  9: 'md:grid-cols-9',
};
const CONTINUATION_SPAN: Record<number, string> = {
  6: 'md:col-span-4',
  7: 'md:col-span-5',
  8: 'md:col-span-6',
  9: 'md:col-span-7',
};
const CONTINUATION_COLS: Record<number, string> = {
  6: 'sm:grid-cols-4',
  7: 'sm:grid-cols-5',
  8: 'sm:grid-cols-6',
  9: 'sm:grid-cols-7',
};

function StatusIcon({ status }: { status: TbcStatus }) {
  if (status === 'Gagal' || status === 'Putus Berobat') {
    return <XCircle className="w-3.5 h-3.5" weight="bold" aria-hidden="true" />;
  }
  if (status === 'Meninggal' || status === 'Pindah Berobat' || status === 'Ditutup') return null;
  return <CheckCircle className="w-3.5 h-3.5 text-emerald-600" weight="bold" aria-hidden="true" />;
}

function MonthCell({
  month,
  currentMonth,
  tone,
}: {
  month: TbcProgramMonth;
  currentMonth: number;
  tone: 'purple' | 'teal';
}) {
  const isCurrent = month.bulan_ke === currentMonth;
  const isCompleted = month.bulan_ke < currentMonth;
  const current =
    tone === 'purple'
      ? 'bg-purple-600 text-white border-purple-600 ring-2 ring-purple-600/30'
      : 'bg-teal-600 text-white border-teal-600 ring-2 ring-teal-600/30';
  const tagCurrent = tone === 'purple' ? 'bg-purple-800 text-purple-100' : 'bg-teal-800 text-teal-100';
  return (
    <div
      title={[month.regimen, month.dosis].filter(Boolean).join(' • ')}
      className={`p-2 rounded-xl text-center border transition-all min-w-0 ${
        isCurrent
          ? `${current} shadow-xs font-bold`
          : isCompleted
          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 font-medium'
          : 'bg-white text-slate-500 border-slate-200 font-medium'
      }`}
    >
      <div className="text-[11px]">Bulan {month.bulan_ke}</div>
      <div className="text-[9px] mt-0.5 truncate">{month.regimen}</div>
      {month.jenis_evaluasi && (
        <div
          className={`mt-1 text-[8px] font-extrabold px-1 rounded truncate ${
            isCurrent ? tagCurrent : isCompleted ? 'bg-emerald-200 text-emerald-900' : 'bg-slate-200 text-slate-700'
          }`}
        >
          {tbcEvaluationShortLabel(month.jenis_evaluasi)}
        </div>
      )}
    </div>
  );
}

interface TbcControlCardProps {
  program: TbcProgram;
  onRefresh: () => void;
}

export function TbcControlCard({ program, onRefresh }: TbcControlCardProps) {
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [showRestartModal, setShowRestartModal] = useState(false);
  const [showPrintCard, setShowPrintCard] = useState(false);

  const isMangkir = isMangkirTbc(program);
  const isActive = isActiveTbc(program);
  const durasi = tbcDuration(program);
  const currentMonth = Math.min(program.bulan_ke || 1, durasi);
  const months = buildTbcMonths(durasi, program.months);
  const intensiveMonths = months.filter((m) => m.fase === 'Intensif');
  const continuationMonths = months.filter((m) => m.fase === 'Lanjutan');
  const currentEvaluation = months.find((m) => m.bulan_ke === currentMonth);

  const handleWhatsAppContact = () => {
    const rawPhone = program.pasien?.no_telepon?.replace(/[^0-9]/g, '');
    if (!rawPhone) {
      toast.error('Nomor telepon pasien belum tercatat di data rekam medis.');
      return;
    }
    const phone = rawPhone.startsWith('0') ? '62' + rawPhone.slice(1) : rawPhone;
    const message = encodeURIComponent(buildTbcReminderMessage(program.pasien?.nama || 'Bapak/Ibu', durasi));
    window.open(`https://wa.me/${phone}?text=${message}`, '_blank');
  };

  return (
    <div
      className={`bg-white rounded-2xl border shadow-card-double p-4 sm:p-5 space-y-4 tactile-card transition-all min-w-0 ${
        isMangkir
          ? 'border-rose-300 ring-2 ring-rose-500/10 hover:border-rose-400'
          : 'border-slate-200/90 hover:border-teal-400'
      }`}
    >
      {/* Header Info Pasien */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-purple-50 border border-purple-200/90 flex items-center justify-center text-purple-700 shadow-2xs shrink-0">
            <Lungs className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                {program.pasien?.nama || 'Pasien TBC'}
              </h3>
              <span className="text-[11px] font-mono font-bold bg-teal-50 text-teal-700 px-2 py-0.5 rounded-lg border border-teal-200/80">
                {program.pasien?.no_rm || '-'}
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                {program.tipe_pasien}
              </span>
              {program.program_sebelumnya_id && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200">
                  Kartu Mulai Ulang
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Desa {program.pasien?.desa || '-'} • Usia {program.pasien?.usia || '-'} thn •{' '}
              {program.pasien?.jenis_kelamin || '-'} • Mulai:{' '}
              <strong className="text-slate-700 font-medium">
                {new Date(program.tanggal_mulai).toLocaleDateString('id-ID', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 self-start">
          {isMangkir ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-50 text-rose-800 border border-rose-300 animate-pulse">
              <Warning className="w-3.5 h-3.5 text-rose-600" weight="bold" />
              <span>Mangkir Kontrol</span>
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                STATUS_BADGE_CLASS[program.status_tbc] ?? 'bg-slate-100 text-slate-800 border-slate-300'
              }`}
            >
              <StatusIcon status={program.status_tbc} />
              <span>{tbcStatusLabel(program.status_tbc)}</span>
            </span>
          )}
          <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 border border-slate-200">
            {program.kategori_oat}
          </span>
        </div>
      </div>

      {isMangkir && (
        <div className="p-3.5 sm:p-4 bg-gradient-to-r from-rose-50 via-rose-50/80 to-amber-50/50 border border-rose-200 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-rose-900">
            <div className="p-1.5 bg-rose-100 text-rose-700 rounded-xl shrink-0">
              <Warning className="w-4 h-4" weight="bold" />
            </div>
            <div>
              <span className="font-bold">Peringatan Kepatuhan OAT: </span>
              <span>Pasien belum kontrol &gt; 7 hari dari jadwal bulan berjalan. Risiko resistensi obat (MDR-TB). Segera hubungi pasien atau PMO.</span>
            </div>
          </div>

          {program.pasien?.no_telepon && (
            <button
              type="button"
              onClick={handleWhatsAppContact}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs tactile-btn shrink-0 focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 focus-visible:outline-none"
              title="Hubungi Pasien / PMO via WhatsApp"
            >
              <ChatCircleText className="w-4 h-4" weight="fill" />
              <span>Hubungi Pasien (WA)</span>
            </button>
          )}
        </div>
      )}

      {/* Progres per bulan: fase intensif bulan 1-2, fase lanjutan bulan 3 sampai durasi */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-slate-800">Progres Kohort Pengobatan OAT:</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
              Bulan ke-{currentMonth} dari {durasi}
            </span>
          </div>
          <span className="text-slate-500 text-[11px] font-medium hidden sm:inline">
            Fase Aktif: <strong className="text-slate-800">{program.fase_pengobatan}</strong>
          </span>
        </div>

        <div className={`grid grid-cols-1 gap-2 ${STEPPER_COLS[durasi]}`}>
          <div className="md:col-span-2 p-2.5 bg-purple-50/50 rounded-2xl border border-purple-200/80 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-purple-900 border-b border-purple-200/60 pb-1">
              <span>FASE INTENSIF</span>
              <span className="text-[10px] text-purple-700 font-semibold">Bulan 1–2</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {intensiveMonths.map((m) => (
                <MonthCell key={m.bulan_ke} month={m} currentMonth={currentMonth} tone="purple" />
              ))}
            </div>
          </div>

          <div
            className={`${CONTINUATION_SPAN[durasi]} p-2.5 bg-slate-50 rounded-2xl border border-slate-200/90 space-y-2 min-w-0`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-800 border-b border-slate-200/80 pb-1">
              <span>FASE LANJUTAN</span>
              <span className="text-[10px] text-slate-500 font-semibold">Bulan 3–{durasi}</span>
            </div>
            <div className={`grid grid-cols-4 gap-1.5 ${CONTINUATION_COLS[durasi]}`}>
              {continuationMonths.map((m) => (
                <MonthCell key={m.bulan_ke} month={m} currentMonth={currentMonth} tone="teal" />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Evaluasi terakhir dan aksi */}
      <div className="bg-slate-50 p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 text-xs shadow-inner">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-slate-700">
            <Flask className="w-4 h-4 text-purple-600 shrink-0" weight="duotone" />
            <span>
              Evaluasi Dahak BTA Terakhir:{' '}
              <strong className="text-slate-900 font-bold font-mono">
                {program.hasil_dahak_akhir || 'Belum Periksa'}
              </strong>
            </span>
          </div>
          {currentEvaluation && (currentEvaluation.jenis_evaluasi || currentEvaluation.hasil_evaluasi) && (
            <p className="text-[11px] text-slate-600 break-words">
              Evaluasi bulan ke-{currentMonth}: {describeTbcEvaluation(currentEvaluation).text}
            </p>
          )}
          {program.alasan_tutup && (
            <p className="text-[11px] text-slate-700 break-words">
              <span className="font-bold">
                {program.status_tbc === 'Pindah Berobat' ? 'Berobat lanjutan di:' : 'Alasan kartu ditutup:'}
              </span>{' '}
              {program.alasan_tutup}
            </p>
          )}
          {program.alasan_mulai_ulang && (
            <p className="text-[11px] text-amber-900 break-words">
              <span className="font-bold">Ditutup untuk mulai ulang:</span> {program.alasan_mulai_ulang}
            </p>
          )}
          {program.catatan && (
            <p className="text-[11px] text-slate-500 italic max-w-xl break-words">
              &ldquo;{program.catatan}&rdquo;
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPrintCard(true)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] bg-white hover:bg-slate-100 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 shadow-btn-secondary tactile-btn transition focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:outline-none"
            title="Cetak Formulir TB 01 Saku Pasien"
          >
            <Printer className="w-3.5 h-3.5 text-purple-700" weight="bold" />
            <span>Cetak Kartu TB</span>
          </button>

          {isActive && (
            <button
              type="button"
              onClick={() => setShowRestartModal(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] bg-white hover:bg-amber-50 border border-amber-300 rounded-xl text-xs font-bold text-amber-900 shadow-btn-secondary tactile-btn transition focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:outline-none"
            >
              <ArrowCounterClockwise className="w-3.5 h-3.5" weight="bold" aria-hidden="true" />
              <span>Mulai Ulang dari Bulan 1</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowUpdateModal(true)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] bg-gradient-to-b from-teal-600 to-teal-700 hover:from-teal-700 hover:to-teal-800 text-white rounded-xl text-xs font-bold shadow-btn-primary border border-teal-700/80 tactile-btn transition focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <span>Perbarui Kartu</span>
            <CaretRight className="w-3.5 h-3.5" weight="bold" />
          </button>
        </div>
      </div>

      <TbcUpdateModal
        isOpen={showUpdateModal}
        onClose={() => setShowUpdateModal(false)}
        program={program}
        onSaved={onRefresh}
      />

      {isActive && (
        <TbcRestartModal
          isOpen={showRestartModal}
          onClose={() => setShowRestartModal(false)}
          program={program}
          onRestarted={onRefresh}
        />
      )}

      <TbTreatmentCardPrint
        isOpen={showPrintCard}
        onClose={() => setShowPrintCard(false)}
        program={program}
      />
    </div>
  );
}
