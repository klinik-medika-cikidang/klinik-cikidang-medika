'use client';

import React, { useEffect, useState } from 'react';
import { ArrowCounterClockwise, WarningCircle } from '@phosphor-icons/react';
import { toast } from 'sonner';
import type { TbcProgram } from '@/types/database';
import { TBC_DURATION_OPTIONS, TBC_RESTART_REASON_MAX_LENGTH } from '@/constants/clinic';
import { Button, Input, Modal, Select } from '@/components/ui';
import { createClient } from '@/lib/supabase/client';
import { formatDateIndo, formatLocalDateToYMD, getErrorMessage } from '@/lib/utils';
import { normalizeTbcDuration, tbcDuration, validateTbcRestart } from '@/lib/tbc-card';

interface TbcRestartModalProps {
  isOpen: boolean;
  onClose: () => void;
  program: TbcProgram;
  onRestarted: () => void;
}

// Today, unless the old card starts in the future; the new start may not precede the old one.
function defaultRestartDate(oldStart: string): string {
  const today = formatLocalDateToYMD();
  return today < oldStart ? oldStart : today;
}

export function TbcRestartModal({ isOpen, onClose, program, onRestarted }: TbcRestartModalProps) {
  const [tanggalMulai, setTanggalMulai] = useState(() => defaultRestartDate(program.tanggal_mulai));
  const [durasi, setDurasi] = useState(() => tbcDuration(program));
  const [alasan, setAlasan] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTanggalMulai(defaultRestartDate(program.tanggal_mulai));
    setDurasi(tbcDuration(program));
    setAlasan('');
    setErrorMsg(null);
  }, [isOpen, program]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const invalid = validateTbcRestart({
      alasan,
      tanggalMulaiBaru: tanggalMulai,
      tanggalMulaiLama: program.tanggal_mulai,
      durasi,
    });
    if (invalid) {
      setErrorMsg(invalid);
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc('tbc_restart_card', {
        p_program_id: program.id,
        p_tanggal_mulai: tanggalMulai,
        p_durasi_bulan: durasi,
        p_alasan: alasan.replace(/\s+/g, ' ').trim(),
      });
      if (error) throw error;
      toast.success('Kartu lama ditutup dan kartu baru dimulai dari Bulan 1');
      onRestarted();
      onClose();
    } catch (err) {
      console.error('Error restarting TBC card:', err);
      const msg = getErrorMessage(err, 'Gagal memulai ulang kartu TBC.');
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Mulai Ulang dari Bulan 1"
      description={program.pasien?.nama || 'Pasien TBC'}
      icon={
        <div className="p-2 bg-amber-50 text-amber-700 rounded-xl border border-amber-200">
          <ArrowCounterClockwise className="w-5 h-5" weight="bold" aria-hidden="true" />
        </div>
      }
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs" noValidate>
        <p className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 leading-relaxed">
          Kartu yang mulai {formatDateIndo(program.tanggal_mulai)} akan ditutup dengan status <strong>Gagal</strong>{' '}
          dan tetap tersimpan di Semua Riwayat. Kartu baru dimulai dari Bulan 1 dengan tipe pasien{' '}
          {program.tipe_pasien} dan {program.kategori_oat}.
        </p>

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
          <Input
            id={`tbc-restart-tanggal-${program.id}`}
            type="date"
            label="Tanggal Mulai Baru"
            requiredIndicator
            value={tanggalMulai}
            min={program.tanggal_mulai}
            onChange={(e) => setTanggalMulai(e.target.value)}
          />
          <Select
            id={`tbc-restart-durasi-${program.id}`}
            label="Durasi Kartu Baru"
            value={String(durasi)}
            onValueChange={(v) => setDurasi(normalizeTbcDuration(v))}
            options={TBC_DURATION_OPTIONS.map((d) => ({ value: String(d), label: `${d} bulan` }))}
          />
        </div>

        <div>
          <label htmlFor={`tbc-restart-alasan-${program.id}`} className="block font-bold text-slate-800 mb-1.5">
            Alasan Mulai Ulang <span className="text-rose-500">*</span>
          </label>
          <textarea
            id={`tbc-restart-alasan-${program.id}`}
            value={alasan}
            onChange={(e) => setAlasan(e.target.value)}
            maxLength={TBC_RESTART_REASON_MAX_LENGTH}
            rows={3}
            required
            aria-describedby={`tbc-restart-alasan-hint-${program.id}`}
            placeholder="Contoh: hasil evaluasi bulan ke-5 masih positif, pasien berhenti minum obat"
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-4 focus:ring-teal-500/10 focus:border-teal-600 focus:outline-none text-xs text-slate-900 placeholder:text-slate-400 transition"
          />
          <p id={`tbc-restart-alasan-hint-${program.id}`} className="text-[11px] text-slate-500 mt-1">
            Disimpan di kartu lama sebagai riwayat. {alasan.length}/{TBC_RESTART_REASON_MAX_LENGTH} karakter.
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-3 border-t border-slate-100">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting} className="min-h-[44px]">
            Batal
          </Button>
          <Button type="submit" variant="danger" isLoading={isSubmitting} className="min-h-[44px]">
            {isSubmitting ? 'Memproses...' : 'Tutup Kartu dan Mulai Ulang'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
