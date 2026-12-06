'use client';

import React from 'react';
import { MONTH_NAMES_ID } from '@/constants/clinic';
import { formatRupiah } from '@/lib/utils';
import { summarizeRevenueRecap, type MonthlyRevenueRecap } from '@/lib/revenue-recap';

interface RevenueRecapTableProps {
  rows: MonthlyRevenueRecap[];
  /** True when a jenis pasien, kategori, or dokter filter narrows the patient amounts. */
  hasPatientFilter?: boolean;
  isLoading?: boolean;
}

const money = 'text-right font-mono tabular-nums';

// F-026 (CR-06): monthly revenue of general and BPJS patients, the same rows as the
// "Rekap Pendapatan" sheet of the full workbook.
export function RevenueRecapTable({ rows, hasPatientFilter, isLoading }: RevenueRecapTableProps) {
  const totals = summarizeRevenueRecap(rows);

  return (
    <section className="bg-white rounded-2xl border border-slate-200/90 shadow-card-double p-4 sm:p-5 space-y-3">
      <div>
        <h2 className="text-sm font-bold text-slate-900">Rekap Pendapatan Bulanan</h2>
        <p className="text-[11px] text-slate-600 font-medium">
          Pasien Umum dan BPJS per bulan untuk periode filter, dihitung pada tanggal uang diterima. Pendapatan
          BPJS adalah kapitasi ditambah biaya tambahan yang dibayar pasien BPJS. Pemasukan lain dan setoran tidak
          termasuk.
        </p>
        {hasPatientFilter && (
          <p className="mt-1 text-[11px] font-semibold text-amber-800">
            Filter jenis pasien, kategori, atau dokter sedang aktif: uang pasien mengikuti filter itu, kapitasi
            hanya mengikuti rentang tanggal.
          </p>
        )}
      </div>

      {isLoading ? (
        <div className="h-24 bg-slate-100 rounded-xl animate-pulse" />
      ) : rows.length === 0 ? (
        <p className="text-xs text-slate-500 py-4 text-center">Tidak ada pendapatan pada periode ini.</p>
      ) : (
        <div
          className="overflow-x-auto -mx-1 px-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          tabIndex={0}
          role="region"
          aria-label="Rekap pendapatan bulanan"
        >
          <table className="w-full min-w-[720px] text-xs border-collapse">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                <th scope="col" rowSpan={2} className="py-2 pr-3 font-bold align-bottom border-b border-slate-200">
                  Tahun
                </th>
                <th scope="col" rowSpan={2} className="py-2 pr-3 font-bold align-bottom border-b border-slate-200">
                  Bulan
                </th>
                <th scope="col" rowSpan={2} className="py-2 pr-3 font-bold text-right align-bottom border-b border-slate-200">
                  Pasien Umum
                </th>
                <th scope="colgroup" colSpan={3} className="pt-2 pb-1 pr-3 font-bold text-center border-b border-slate-100">
                  Pendapatan BPJS
                </th>
                <th scope="col" rowSpan={2} className="py-2 font-bold text-right align-bottom border-b border-slate-200">
                  Total
                </th>
              </tr>
              <tr className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <th scope="col" className="py-2 pr-3 font-semibold text-right">Kapitasi</th>
                <th scope="col" className="py-2 pr-3 font-semibold text-right">Biaya Tambahan</th>
                <th scope="col" className="py-2 pr-3 font-bold text-right">Jumlah BPJS</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.year}-${r.month}`} className="border-b border-slate-100">
                  <td className="py-2 pr-3 font-mono tabular-nums text-slate-700">{r.year}</td>
                  <td className="py-2 pr-3 text-slate-700">{MONTH_NAMES_ID[r.month - 1]}</td>
                  <td className={`py-2 pr-3 ${money} text-slate-800`}>{formatRupiah(r.umum)}</td>
                  <td className={`py-2 pr-3 ${money} text-slate-700`}>{formatRupiah(r.bpjsKapitasi)}</td>
                  <td className={`py-2 pr-3 ${money} text-slate-700`}>{formatRupiah(r.bpjsTambahan)}</td>
                  <td className={`py-2 pr-3 ${money} font-semibold text-slate-800`}>{formatRupiah(r.bpjs)}</td>
                  <td className={`py-2 ${money} font-bold text-slate-900`}>{formatRupiah(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-bold text-slate-900">
                <th scope="row" colSpan={2} className="py-2 pr-3 text-left">Total Periode</th>
                <td className={`py-2 pr-3 ${money}`}>{formatRupiah(totals.umum)}</td>
                <td className={`py-2 pr-3 ${money}`}>{formatRupiah(totals.bpjsKapitasi)}</td>
                <td className={`py-2 pr-3 ${money}`}>{formatRupiah(totals.bpjsTambahan)}</td>
                <td className={`py-2 pr-3 ${money}`}>{formatRupiah(totals.bpjs)}</td>
                <td className={`py-2 ${money}`}>{formatRupiah(totals.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
