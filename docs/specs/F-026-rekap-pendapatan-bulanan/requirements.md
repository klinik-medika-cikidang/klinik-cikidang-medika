---
id: F-026
title: "Rekap Pendapatan Umum dan BPJS per Bulan, dan Penyesuaian Kartu Buku Kas"
status: draft
owner: Developer
created: "2026-12-06"
last_updated: "2026-12-06"
last_verified_commit: unverified
priority: P2
milestone: Change Request
billing: "CR-06 monthly revenue recap: new feature (approved by the clinic owner); Buku Kas card alignment: display fix (no charge)"
source_of_truth_for:
  - "Monthly revenue recap (Umum vs BPJS) on Laporan, Excel, and Dashboard"
  - "Buku Kas Total Penerimaan Kas card total and breakdown"
related:
  - "../../product/prd.md"
  - "../F-019-perbaikan-konsistensi-dashboard-kasir/requirements.md"
  - "../F-020-rekap-pengeluaran-klinik-non-klinik/requirements.md"
  - "../F-021-pencatatan-tanggal-bayar/requirements.md"
  - "../F-003-buku-kas-operasional/"
  - "../F-004-dashboard-laporan/"
supersedes: null
superseded_by: null
---

# Requirements: Rekap Pendapatan Umum dan BPJS per Bulan

## 1. Summary

The owner can read, per calendar month, how much revenue came from general (Umum) patients and how much came from BPJS, on Laporan, in the Excel workbook, and on the Dashboard 12-month chart. The Buku Kas "Total Penerimaan Kas" card shows the same total as the Dashboard "Kas Masuk", with a breakdown by source.

## 2. Problem

Current behavior:

- Client request CR-06: "laporan pendapatan pasien umum perbulanya, dan pasien bpjs perbulanya ... dibawah itu juga gak apa baganya". No screen or export splits monthly revenue into Umum and BPJS. The Dashboard 12-month finance chart shows one Kas Masuk line.
- Client feedback on Buku Kas: "jumlah yang dilingkari tolong samakan aja ... yang jumlah 52 jt an". For November 2026 the Buku Kas "Total Penerimaan Kas" card showed Rp 49.161.851 while the Dashboard "Kas Masuk" showed Rp 52.976.851. The card counts drawer cash, kapitasi, and other income; the Dashboard also counts patient transfer payments, which is the whole gap.

Expected outcome:

- One monthly revenue definition shared by Laporan, Excel, and Dashboard.
- Buku Kas and Dashboard show one Kas Masuk total for the same month, while the drawer reconciliation stays cash-only.

## 3. Goals

- G-001: For any date range, the Laporan recap, the Excel "Rekap Pendapatan" sheet, and the Dashboard 12-month chart show equal Umum and BPJS amounts per month.
- G-002: Buku Kas "Total Penerimaan Kas" equals Dashboard "Kas Masuk" for the same month.

## 4. Non-Goals

- NG-001: No change to how a visit's revenue or cash date is computed (F-019 `computeVisitRevenue`, F-021 `getVisitCashEvents`).
- NG-002: No change to "Sisa Fisik di Laci Kasir" or to `drawerCashEntries` (cash-only by design, F-019 REQ-019-03.4, F-023).
- NG-003: No schema change, migration, or stored-row change.
- NG-004: No change to the Dashboard period handling of the 12-month view (it still plots the months inside the selected period).
- NG-005: No BPJS P-Care integration (AGENTS.md prohibition).

## 5. Actors

### ACTOR-001 — Owner

Reads Laporan finance tabs, downloads the full workbook, reads the Dashboard and the Buku Kas summary cards. `dokter_admin` does not see these figures (F-011 BR-002); this feature does not change that.

## 6. Preconditions

- PRE-001: F-021 payment-date columns exist (`tanggal_bayar`, `tanggal_pelunasan`, `nominal_pelunasan`, `metode_pelunasan`).
- PRE-002: Kapitasi is recorded as a `cash_flows` row with `jenis = 'Masuk'` and a category containing "Kapitasi".

## 7. Functional Requirements

### FR-001 — Shared monthly revenue definition

The system shall compute monthly revenue with one pure function used by Laporan, Excel, and Dashboard.

- Pendapatan Pasien Umum: money received from visits whose `jenis_pasien` is not `BPJS`, per F-021 cash event (`getVisitCashEvents`), bucketed by the event date.
- Biaya tambahan pasien BPJS: money received from visits whose `jenis_pasien` is `BPJS` (their `pendapatan_lain`, per `computeVisitRevenue`), bucketed by the event date.
- Kapitasi BPJS: `cash_flows` rows with `jenis = 'Masuk'`, a category containing "Kapitasi", and not a cash handover, bucketed by `tanggal`.
- Pendapatan BPJS = Kapitasi BPJS + Biaya tambahan pasien BPJS.
- Total = Pendapatan Pasien Umum + Pendapatan BPJS.

Acceptance criteria:

- AC-001.1: Given a visit examined on 2026-10-31 and paid on 2026-11-01, when the recap is built, then its money is in November.
- AC-001.2: Given a range covering a month with no visits and no kapitasi, when the recap is built, then that month appears with all amounts 0.
- AC-001.3: Given cancelled or unpaid visits, when the recap is built, then they add nothing.
- AC-001.4: Given an open Piutang, when the recap is built, then only the amount received counts (F-021 rule).
- AC-001.5: Given a date string at a month boundary (the first or last day of a month), when the recap is built, then the month is read from the `YYYY-MM-DD` text, so the result does not depend on the device time zone (dates are already Asia/Jakarta calendar dates).

### FR-002 — Laporan monthly recap table

The system shall show, on the Laporan "Arus Kas Operasional" tab for the owner, a table with columns Tahun, Bulan, Pendapatan Pasien Umum, Pendapatan BPJS (Kapitasi, Biaya Tambahan, Jumlah BPJS), and Total, one row per month of the active date filter, and a "Total Periode" row.

Acceptance criteria:

- AC-002.1: Given the default filter (this month), when the tab opens, then one row for this month is shown.
- AC-002.2: Given a range of several months, when the table renders, then every calendar month in the range has a row, including zero months.
- AC-002.3: Given a jenis pasien, kategori program, or dokter filter, when the table renders, then patient amounts follow those filters (as the "Akumulasi Billing Kasir" KPI does), kapitasi follows the date range only, and a caption states this.
- AC-002.4: Given loading, an empty range, or a load error, when the tab shows, then the table shows a skeleton, an empty message, or the page's existing error strip respectively.
- AC-002.5: Given a 360px viewport, when the table renders, then it scrolls horizontally inside its own wrapper and the page does not.

### FR-003 — Excel "Rekap Pendapatan" sheet

The full workbook shall include a sheet "Rekap Pendapatan" with the same columns and rows as FR-002 and a "Total Periode" row.

Acceptance criteria:

- AC-003.1: Given the same filter, when the workbook is downloaded, then every row equals the Laporan table row.
- AC-003.2: Given an open-ended range ("Semua Periode"), when the workbook is built, then the months span the first to the last month that has data.
- AC-003.3: The "Rekap Lengkap" button label states the new sheet count.

### FR-004 — Dashboard 12-month chart split

The Dashboard finance chart in "12 Bulan" view shall show monthly revenue split into Pendapatan Umum, Kapitasi BPJS, and Biaya tambahan BPJS as stacked series, with other income as its own series and Pengeluaran as a line.

Acceptance criteria:

- AC-004.1: Given any period, when the 12-month view renders, then for every month the stacked series add up to that month's Kas Masuk.
- AC-004.2: Given a month, when the user hovers or focuses a bar, then the tooltip lists Umum, Kapitasi, Biaya tambahan, Pendapatan BPJS (sum), Pemasukan lain, Kas Masuk, Pengeluaran, and the net.
- AC-004.3: The summary tiles of the chart keep their current values.

### FR-005 — Buku Kas "Total Penerimaan Kas" card

The card shall show the same total as the Dashboard "Kas Masuk" for the selected month, with a breakdown: Tunai pasien, Transfer pasien, Kapitasi BPJS, Pemasukan lain.

Acceptance criteria:

- AC-005.1: Given November 2026 data, when Buku Kas and Dashboard (Bulan Ini, same month) are compared, then the totals are equal.
- AC-005.2: The four breakdown amounts add up to the card total.
- AC-005.3: "Tunai pasien" equals the "Tunai Masuk Laci" figure of the drawer reconciliation card for the month.
- AC-005.4: "Sisa Fisik di Laci Kasir" and every drawer reconciliation figure are unchanged.
- AC-005.5: The "Selisih Kas Bulan Ini" card equals Total Penerimaan Kas minus Pengeluaran Operasional, so the three cards stay arithmetically consistent.

## 8. Business Rules

- BR-001: Amendment to F-019 REQ-019-03.4 (display only): Buku Kas "Total Penerimaan Kas" includes patient transfer payments. "Tunai Masuk Laci" and the drawer figures stay cash-only and keep their caption.
- BR-002: Other income (`jenis = 'Masuk'`, not kapitasi, not a handover) is not patient or BPJS revenue. It is excluded from the recap Total and shown as its own series on the chart and its own line on the Buku Kas card.
- BR-003: Cash handovers (`Setor Tunai`, `Setor ke Rekening Pemilik`) are never revenue.

## 9. Validation Rules

| ID | Input | Rule | Error behavior |
|---|---|---|---|
| VAL-001 | Laporan date range | A half-typed year or a range over 240 months is clamped as in F-020 | Recap falls back to the data months or the last 240 months |

## 10. States and Transitions

N/A. Read-only reporting.

## 11. Error and Empty States

- ERR-001: When loading fails, Laporan and Buku Kas keep their existing error strips; the recap and cards are not rendered with stale numbers.
- ERR-002: When no data exists in the range, the recap shows zero rows per month, or "Tidak ada pendapatan pada periode ini." when the range has no months.

## 12. Non-Functional Requirements

- NFR-PERF-001: Aggregation runs on rows already loaded by each screen; no extra query.
- NFR-SEC-001: No patient identity in the recap; RLS unchanged.
- NFR-REL-001: The aggregation is a pure function with unit tests.
- NFR-A11Y-001: Table header cells use `scope`; the scroll wrapper is keyboard focusable; chart colours meet WCAG AA against white for text; numbers are tabular monospace.

## 13. Dependencies

- DEP-001: F-021 `getVisitCashEvents`.
- DEP-002: F-020 month enumeration and range guard.

## 14. Assumptions

- ASM-001: BPJS revenue = Kapitasi + Biaya tambahan pasien BPJS. The client answered "aman" without choosing between kapitasi-only and kapitasi plus extra charges; the developer chose the sum with both parts visible, so either reading can be taken from the table.
- ASM-002: The recap uses money received (cash basis), consistent with the Dashboard and F-021, not bills by examination date.

## 15. Open Questions

| ID | Question | Owner | Blocking? | Resolution |
|---|---|---|---|---|
| OQ-001 | Should BPJS revenue be kapitasi only? | Clinic owner | No | Both sub-amounts are shown, so the owner can read either; default is the sum (ASM-001). |

## 16. Approval

- Product owner: clinic owner (via intermediary)
- Status: approved scope (CR-06 and Buku Kas display fix)
- Approved date: before 2026-12-06 (recorded by the developer; exact date not in this repo)
- Notes: implementation verified offline only; visual and live-data checks pending.
