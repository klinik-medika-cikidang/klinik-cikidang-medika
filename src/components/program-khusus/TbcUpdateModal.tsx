'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { toast } from 'sonner';
import type { TbcEvaluationType, TbcProgram, TbcProgramMonth, TbcStatus } from '@/types/database';
import {
  TBC_CLOSE_REASON_MAX_LENGTH,
  TBC_DAHAK_RESULT_OPTIONS,
  TBC_DOSIS_MAX_LENGTH,
  TBC_DURATION_OPTIONS,
  TBC_EVALUATION_TYPES,
  TBC_HASIL_EVALUASI_MAX_LENGTH,
  TBC_REGIMEN_OPTIONS,
  TBC_STATUS_OPTIONS,
} from '@/constants/clinic';
import { Button, Input, Modal, Select } from '@/components/ui';
import { createClient } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/utils';
import {
  buildTbcMonths,
  buildTbcSaveParams,
  isClosingTbcStatus,
  mergeTbcRegimens,
  monthsWithRecordedDataBeyond,
  normalizeTbcDuration,
  resizeTbcMonths,
  resolveTbcRegimen,
  tbcDuration,
  tbcPhaseForMonth,
  validateTbcClose,
} from '@/lib/tbc-card';

interface TbcUpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  program: TbcProgram;
  onSaved: () => void;
}

const NO_EVALUATION = '';

export function TbcUpdateModal({ isOpen, onClose, program, onSaved }: TbcUpdateModalProps) {
  const [durasi, setDurasi] = useState(() => tbcDuration(program));
  const [currentMonth, setCurrentMonth] = useState(program.bulan_ke || 1);
  const [statusTbc, setStatusTbc] = useState<TbcStatus>(program.status_tbc);
  const [dahakResult, setDahakResult] = useState(program.hasil_dahak_akhir || 'Belum Periksa');
  const [notes, setNotes] = useState(program.catatan || '');
  const [alasanTutup, setAlasanTutup] = useState(program.alasan_tutup || '');
  const [months, setMonths] = useState<TbcProgramMonth[]>(() =>
    buildTbcMonths(tbcDuration(program), program.months)
  );
  const [editMonth, setEditMonth] = useState(program.bulan_ke || 1);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Each opening starts from the stored card, so a cancelled edit leaves no trace.
  useEffect(() => {
    if (!isOpen) return;
    const d = tbcDuration(program);
    setDurasi(d);
    setCurrentMonth(Math.min(program.bulan_ke || 1, d));
    setStatusTbc(program.status_tbc);
    setDahakResult(program.hasil_dahak_akhir || 'Belum Periksa');
    setNotes(program.catatan || '');
    setAlasanTutup(program.alasan_tutup || '');
    setMonths(buildTbcMonths(d, program.months));
    setEditMonth(Math.min(program.bulan_ke || 1, d));
    setErrorMsg(null);
  }, [isOpen, program]);

  const regimenOptions = useMemo(
    () => mergeTbcRegimens(TBC_REGIMEN_OPTIONS, months.map((m) => m.regimen)),
    [months]
  );
  const droppedMonths = useMemo(() => monthsWithRecordedDataBeyond(months, durasi), [months, durasi]);
  const editRow = months.find((m) => m.bulan_ke === editMonth) ?? months[0];

  const handleDurasiChange = (value: string) => {
    const next = normalizeTbcDuration(value);
    setMonths((prev) => resizeTbcMonths(prev, durasi, next));
    setDurasi(next);
    setCurrentMonth((m) => Math.min(m, next));
    setEditMonth((m) => Math.min(m, next));
  };

  const updateEditRow = (patch: Partial<TbcProgramMonth>) => {
    setMonths((prev) => prev.map((m) => (m.bulan_ke === editMonth ? { ...m, ...patch } : m)));
  };

  const handleSave = async () => {
    const closeError = validateTbcClose(statusTbc, alasanTutup);
    if (closeError) {
      setErrorMsg(closeError);
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const params = buildTbcSaveParams({
        programId: program.id,
        durasi,
        bulanKe: currentMonth,
        status: statusTbc,
        hasilDahakAkhir: dahakResult,
        catatan: notes,
        months,
        alasanTutup,
      });
      const supabase = createClient();
      const { error } = await supabase.rpc('tbc_save_card', params);
      if (error) throw error;
      toast.success(`Kartu TBC ${program.pasien?.nama || ''} berhasil diperbarui`);
      onSaved();
      onClose();
    } catch (err) {
      console.error('Error saving TBC card:', err);
      const msg = getErrorMessage(err, 'Gagal memperbarui kartu kendali TBC.');
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Perbarui Kartu TBC - ${program.pasien?.nama || 'Pasien'}`}
      description="Durasi, progres bulan, regimen, dosis, evaluasi, dan status pengobatan"
      maxWidth="lg"
    >
      <div className="p-5 space-y-4 text-xs">
        {errorMsg && (
          <div
            role="alert"
            className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-start gap-2"
          >
            <WarningCircle weight="duotone" className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" aria-hidden="true" />
            <span className="font-medium">{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            id={`tbc-durasi-${program.id}`}
            label="Durasi Pengobatan"
            value={String(durasi)}
            onValueChange={handleDurasiChange}
            options={TBC_DURATION_OPTIONS.map((d) => ({ value: String(d), label: `${d} bulan` }))}
          />
          <Select
            id={`tbc-bulan-${program.id}`}
            label="Progres (Bulan Ke)"
            value={String(currentMonth)}
            onValueChange={(v) => setCurrentMonth(Number(v))}
            options={months
              .filter((m) => m.bulan_ke <= durasi)
              .map((m) => ({
                value: String(m.bulan_ke),
                label: `Bulan ke-${m.bulan_ke}`,
                subtitle: `Fase ${m.fase} • ${m.regimen}`,
              }))}
          />
        </div>

        {droppedMonths.length > 0 && (
          <p role="status" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-medium">
            Data dosis atau hasil evaluasi bulan {droppedMonths.join(', ')} akan dihapus saat disimpan karena
            durasi diperpendek.
          </p>
        )}

        <Select
          id={`tbc-status-${program.id}`}
          label="Status Pasien"
          value={statusTbc}
          onValueChange={(v) => setStatusTbc(v as TbcStatus)}
          options={TBC_STATUS_OPTIONS.map((s) => ({ value: s.value, label: s.label, subtitle: s.description }))}
        />

        {isClosingTbcStatus(statusTbc) && (
          <div>
            <label htmlFor={`tbc-alasan-tutup-${program.id}`} className="block font-bold text-slate-800 mb-1.5">
              {statusTbc === 'Ditutup' ? 'Alasan Penutupan Kartu' : 'Tempat Berobat Lanjutan'}
              {statusTbc === 'Ditutup' && <span className="text-rose-700"> *</span>}
            </label>
            <textarea
              id={`tbc-alasan-tutup-${program.id}`}
              value={alasanTutup}
              maxLength={TBC_CLOSE_REASON_MAX_LENGTH}
              onChange={(e) => {
                setAlasanTutup(e.target.value);
                setErrorMsg(null);
              }}
              required={statusTbc === 'Ditutup'}
              aria-describedby={`tbc-alasan-tutup-help-${program.id}`}
              placeholder={
                statusTbc === 'Ditutup'
                  ? 'Contoh: Pasien menolak melanjutkan pengobatan di klinik'
                  : 'Contoh: Lanjut berobat di Puskesmas Cikidang'
              }
              rows={2}
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-4 focus:ring-teal-500/10 focus:border-teal-600 focus:outline-none text-xs text-slate-900 placeholder:text-slate-400 transition"
            />
            <p id={`tbc-alasan-tutup-help-${program.id}`} className="mt-1 text-[11px] text-slate-500">
              {statusTbc === 'Ditutup'
                ? 'Wajib diisi. Kartu keluar dari daftar Pasien Aktif dan tetap tersimpan di Semua Riwayat.'
                : 'Boleh dikosongkan. Kartu keluar dari daftar Pasien Aktif dan tetap tersimpan di Semua Riwayat.'}
            </p>
          </div>
        )}

        <Select
          id={`tbc-dahak-${program.id}`}
          label="Hasil Dahak BTA Terakhir"
          value={dahakResult}
          onValueChange={setDahakResult}
          // A stored value outside the list (older imports) stays selectable instead of vanishing.
          options={Array.from(new Set<string>([...TBC_DAHAK_RESULT_OPTIONS, dahakResult])).map((d) => ({
            value: d,
            label: d,
          }))}
        />

        <fieldset className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-3 min-w-0">
          <legend className="px-1 text-xs font-bold text-slate-800">Regimen, Dosis, dan Evaluasi per Bulan</legend>

          <div role="group" aria-label="Pilih bulan yang diisi" className="flex flex-wrap gap-2">
            {months
              .filter((m) => m.bulan_ke <= durasi)
              .map((m) => {
                const selected = m.bulan_ke === editMonth;
                return (
                  <button
                    key={m.bulan_ke}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setEditMonth(m.bulan_ke)}
                    className={`min-h-[44px] min-w-[44px] px-2 rounded-xl border text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1 ${
                      selected
                        ? 'bg-teal-600 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <span className="sr-only">Bulan </span>
                    {m.bulan_ke}
                  </button>
                );
              })}
          </div>

          {editRow && (
            <div className="space-y-3">
              <p className="font-semibold text-slate-700">
                Bulan ke-{editRow.bulan_ke} • Fase {tbcPhaseForMonth(editRow.bulan_ke)}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  id={`tbc-regimen-${program.id}`}
                  label="Regimen"
                  value={editRow.regimen}
                  onValueChange={(v) => {
                    const regimen = resolveTbcRegimen(v, regimenOptions);
                    if (regimen) updateEditRow({ regimen });
                  }}
                  creatable
                  headerTitle="Regimen OAT"
                  helperText="Regimen belum ada? Ketik namanya lalu pilih Tambah."
                  options={regimenOptions.map((r) => ({ value: r, label: r }))}
                />
                <Input
                  id={`tbc-dosis-${program.id}`}
                  label="Dosis"
                  value={editRow.dosis ?? ''}
                  maxLength={TBC_DOSIS_MAX_LENGTH}
                  onChange={(e) => updateEditRow({ dosis: e.target.value })}
                  placeholder="Tulis dosis sesuai resep dokter"
                />
                <Select
                  id={`tbc-evaluasi-${program.id}`}
                  label="Jenis Evaluasi"
                  value={editRow.jenis_evaluasi ?? NO_EVALUATION}
                  onValueChange={(v) =>
                    updateEditRow({ jenis_evaluasi: v === NO_EVALUATION ? null : (v as TbcEvaluationType) })
                  }
                  options={[
                    { value: NO_EVALUATION, label: 'Tanpa evaluasi' },
                    ...TBC_EVALUATION_TYPES.map((t) => ({ value: t, label: t })),
                  ]}
                />
                <Input
                  id={`tbc-hasil-${program.id}`}
                  label="Hasil Evaluasi"
                  value={editRow.hasil_evaluasi ?? ''}
                  maxLength={TBC_HASIL_EVALUASI_MAX_LENGTH}
                  onChange={(e) => updateEditRow({ hasil_evaluasi: e.target.value })}
                  placeholder="Kosongkan bila belum ada hasil"
                />
              </div>
            </div>
          )}
        </fieldset>

        <div>
          <label htmlFor={`tbc-catatan-${program.id}`} className="block font-bold text-slate-800 mb-1.5">
            Catatan Klinis dan Evaluasi Minum Obat
          </label>
          <textarea
            id={`tbc-catatan-${program.id}`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Contoh: Pasien teratur minum OAT, batuk berkurang, tidak ada efek samping berat..."
            rows={2}
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-4 focus:ring-teal-500/10 focus:border-teal-600 focus:outline-none text-xs text-slate-900 placeholder:text-slate-400 transition"
          />
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-3 border-t border-slate-100">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving} className="min-h-[44px]">
            Batal
          </Button>
          <Button type="button" variant="primary" onClick={handleSave} isLoading={isSaving} className="min-h-[44px]">
            {isSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
