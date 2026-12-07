'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUUpLeft, WarningCircle } from '@phosphor-icons/react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import type { Visit } from '@/types/database';
import { cn, formatDateShort, formatRupiah, getErrorMessage, isTransferPayment } from '@/lib/utils';
import {
  CANCEL_REASON_MAX_LENGTH,
  getCancellablePayment,
  validateCancellationReason,
} from '@/lib/payment-cancellation';

export interface CancelPaymentModalProps {
  isOpen: boolean;
  visit: Visit | null;
  /** WIB date the reduction is booked on; the database uses its own clock for the record. */
  today: string;
  onClose: () => void;
  /** Rejects with an Error whose message is already in Bahasa Indonesia. */
  onConfirm: (visit: Visit, reason: string, expectedTotal: number) => Promise<void>;
}

// F-025: owner-only form to cancel all money received for one visit.
export function CancelPaymentModal({ isOpen, visit, today, onClose, onConfirm }: CancelPaymentModalProps) {
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!justOpened) return;
    setReason('');
    setFieldError(null);
    setSubmitError(null);
    setIsSubmitting(false);
  }, [isOpen]);

  const payment = useMemo(() => (visit ? getCancellablePayment(visit) : null), [visit]);

  if (!visit) return null;

  const patientName = visit.pasien
    ? [visit.pasien.gelar, visit.pasien.nama].filter(Boolean).join(' ')
    : 'Pasien';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const invalid = validateCancellationReason(reason);
    if (invalid) {
      setFieldError(invalid);
      return;
    }
    if (!payment) {
      setSubmitError('Kunjungan ini tidak memiliki pembayaran yang bisa dibatalkan.');
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onConfirm(visit, reason.trim(), payment.total);
      onClose();
    } catch (err) {
      setSubmitError(getErrorMessage(err, 'Gagal membatalkan pembayaran. Coba lagi.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => undefined : onClose}
      title="Batalkan Pembayaran"
      description={`${patientName} · ${visit.pasien?.no_rm || '-'}`}
      icon={
        <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center">
          <ArrowUUpLeft weight="bold" className="w-5 h-5" />
        </div>
      }
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0" noValidate>
        <div className="p-4 sm:p-6 space-y-4">
          {submitError && (
            <div
              role="alert"
              className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-start gap-2"
            >
              <WarningCircle weight="duotone" className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          <section aria-labelledby="cancel-payment-items" className="space-y-2">
            <h3 id="cancel-payment-items" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Pembayaran yang dibatalkan
            </h3>
            {payment ? (
              <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50">
                {payment.events.map((e) => (
                  <li key={`${e.date}-${e.method}`} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                    <span className="text-slate-700">
                      {formatDateShort(e.date)}
                      <span className="text-slate-400"> · </span>
                      {isTransferPayment(e.method) ? 'Transfer (TF)' : 'Tunai'}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-slate-900">{formatRupiah(e.amount)}</span>
                  </li>
                ))}
                <li className="flex items-center justify-between gap-3 px-3 py-2 text-xs bg-white rounded-b-xl">
                  <span className="font-bold text-slate-900">Total dibatalkan</span>
                  <span className="font-mono font-extrabold tabular-nums text-rose-700">{formatRupiah(payment.total)}</span>
                </li>
              </ul>
            ) : (
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                Kunjungan ini tidak memiliki pembayaran yang bisa dibatalkan.
              </p>
            )}
          </section>

          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-950 leading-relaxed space-y-1.5">
            <p>
              Uang ini dikurangkan dari kas pada tanggal{' '}
              <span className="font-mono font-bold">{formatDateShort(today)}</span>. Angka kas pada tanggal
              pembayaran semula tidak berubah.
            </p>
            <p>Kuitansi yang sudah dicetak untuk pembayaran ini tidak berlaku lagi.</p>
            <p>
              Kunjungan kembali ke Siap Bayar. Setelah itu terima pembayaran ulang (metode boleh berbeda),
              bebaskan biaya (pasien umum), atau batalkan antrean.
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor="cancel-payment-reason" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
              Alasan pembatalan<span className="text-rose-600 ml-0.5">*</span>
            </label>
            <textarea
              id="cancel-payment-reason"
              rows={3}
              value={reason}
              maxLength={CANCEL_REASON_MAX_LENGTH}
              disabled={isSubmitting}
              onChange={(e) => {
                setReason(e.target.value);
                setFieldError(null);
              }}
              placeholder="Contoh: tercatat tunai, pasien ternyata membayar lewat transfer"
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? 'cancel-payment-reason-error' : 'cancel-payment-reason-count'}
              className={cn(
                'w-full py-2.5 px-3.5 text-xs sm:text-sm min-h-[88px] bg-white border border-slate-300 rounded-xl text-slate-900 placeholder-slate-400 font-medium transition-colors resize-y',
                'focus:outline-none focus:ring-4 focus:ring-teal-500/10 focus:border-teal-600',
                'disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed',
                fieldError && 'border-rose-500 focus:ring-rose-500/15 focus:border-rose-600'
              )}
            />
            {fieldError ? (
              <p id="cancel-payment-reason-error" role="alert" className="text-[11px] text-rose-700 font-medium">
                {fieldError}
              </p>
            ) : (
              <p id="cancel-payment-reason-count" className="text-[11px] text-slate-500 font-mono text-right">
                {reason.trim().length}/{CANCEL_REASON_MAX_LENGTH}
              </p>
            )}
          </div>
        </div>

        <div className="shrink-0 sticky bottom-0 bg-white/95 backdrop-blur-xs border-t border-slate-200 p-4 sm:px-6 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 z-10">
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={onClose}
            disabled={isSubmitting}
            className="w-full sm:w-auto min-h-[44px]"
          >
            Kembali
          </Button>
          <Button
            type="submit"
            variant="danger"
            size="md"
            isLoading={isSubmitting}
            disabled={!payment}
            className="w-full sm:w-auto min-h-[44px] focus-visible:ring-rose-600"
            leftIcon={<ArrowUUpLeft weight="bold" className="w-4 h-4" />}
          >
            {isSubmitting ? 'Memproses...' : 'Batalkan Pembayaran'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default CancelPaymentModal;
