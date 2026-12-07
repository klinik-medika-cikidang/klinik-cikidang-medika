---
id: F-026-DESIGN
feature: F-026
status: draft
owner: Developer
last_updated: "2026-12-06"
last_verified_commit: unverified
related:
  - "requirements.md"
  - "../F-019-perbaikan-konsistensi-dashboard-kasir/design.md"
  - "../F-020-rekap-pengeluaran-klinik-non-klinik/design.md"
  - "../F-021-pencatatan-tanggal-bayar/design.md"
---

# Design: Rekap Pendapatan Umum dan BPJS per Bulan

> Read-only aggregation over rows each screen already loads. No schema change, no new query, no module boundary change, so `system-architecture.md` is omitted (same as F-019 and F-020).

## 1. Design Summary

A new pure module `src/lib/revenue-recap.ts` owns the monthly revenue definition. Laporan, the Excel workbook, the Dashboard chart, and the Buku Kas card all call it on data they already have. The month listing is shared with the F-020 expense recap by extracting `listRecapMonths` from `groupExpensesByMonth` in `src/lib/utils.ts` (behavior unchanged, existing tests still pass).

Architecture inputs:

- `system-architecture.md` sections: N/A (no module-level architecture)
- relevant global architecture: `docs/architecture/overview.md` (client components read through the Supabase SDK; aggregation in `src/lib`)
- related ADRs: none

## 2. Existing Context

Relevant modules:

- `src/lib/cash-date.ts`: `getVisitCashEvents` (money per day received and method, F-021), `drawerCashEntries` (cash-only drawer entries).
- `src/lib/utils.ts`: `computeVisitRevenue` (F-019 REQ-019-03.1), `isCashHandoverToOwnerOrBank`, `isTransferPayment`, `groupExpensesByMonth` (F-020).
- `src/app/page.tsx`: Dashboard. Kas Masuk = cash events in the period (all methods) + kapitasi flows + other incoming flows, handovers excluded. Kapitasi rule: `jenis = 'Masuk'` and `kategori` contains "Kapitasi".
- `src/app/laporan/page.tsx`: builds `cashReceipts` (F-021 events by payment date, via `buildCashReceiptRows`) and `cashFlowData` for the range.
- `src/app/buku-kas/page.tsx`: "Total Penerimaan Kas" was `drawerCashEntries` total + other incoming flows.

Patterns to preserve:

- Monthly recap layout and range guard of F-020 (`ExpenseRecapTable`, 240-month cap, zero rows for empty months).
- One shared function per definition, so screens agree by construction (DEC-019-1).

Constraints:

- F-025 (cancel payment) was built in parallel. It left `cash-date.ts` unchanged and added its cash rules in `payment-cancellation.ts`, so the recap takes the cancellation rows as an extra input (section 17).

Invariants that implementation must preserve:

- INV-026-1: `drawerCashEntries`, `summarizeCashPosition`, and every drawer reconciliation figure (including "Sisa Fisik di Laci Kasir") are unchanged.
- INV-026-2: Dashboard KPI cards and chart summary tiles keep their values.
- INV-026-3: The F-020 expense recap returns the same rows for the same input.

## 3. Proposed Implementation Flow

```text
Laporan:   cashReceipts + cashFlowData ─┐
Excel:     receipts + flows ────────────┼─> receiptRowsToRevenueEvents ─> groupRevenueByMonth ─> rows
Dashboard: allVisits + allFlows ─> patientRevenueEvents ──────────────────> groupRevenueByMonth ─> chart split
Buku Kas:  visits of month ─> summarizePatientReceipts {tunai, transfer}
           + cash_flows of month ─> composeCashReceipts ─> card total and breakdown
```

## 4. Component Changes

| Component or path | Change | Responsibility |
|---|---|---|
| `src/lib/revenue-recap.ts` | Create | `isKapitasiFlow`, `isOtherIncomeFlow`, `patientRevenueEvents`, `receiptRowsToRevenueEvents`, `groupRevenueByMonth`, `summarizeRevenueRecap`, `summarizePatientReceipts`, `composeCashReceipts`, `recapMonthKey` |
| `src/lib/revenue-recap.test.ts` | Create | Unit tests (FR-001, FR-005) |
| `src/lib/utils.ts` | Modify | Extract `listRecapMonths` from `groupExpensesByMonth` |
| `src/lib/excel.ts`, `src/lib/excel.test.ts` | Modify | "Rekap Pendapatan" sheet in the full workbook (6 sheets) |
| `src/components/laporan/RevenueRecapTable.tsx` | Create | Recap table, Laporan "Arus Kas Operasional" tab |
| `src/app/laporan/page.tsx` | Modify | Build rows with `useMemo`, render above the expense recap |
| `src/components/dashboard/FinancialTrendChart.tsx` | Modify | "12 Bulan" view becomes stacked bars + expense line |
| `src/app/page.tsx` | Modify | Add the four split fields to each monthly point |
| `src/components/finance/CashReceiptsBreakdown.tsx` | Create | Four-row breakdown under the card total |
| `src/components/buku-kas/CashFlowSummaryCards.tsx` | Modify | `masukBreakdown` prop, subtitles |
| `src/app/buku-kas/page.tsx` | Modify | Card total from `composeCashReceipts` |

## 5. Data Model Implementation

```typescript
interface MonthlyRevenueRecap {
  year: number; month: number;
  umum: number;          // money from visits with jenis_pasien !== 'BPJS'
  bpjsKapitasi: number;  // kapitasi cash_flows
  bpjsTambahan: number;  // money from visits with jenis_pasien === 'BPJS'
  bpjs: number;          // bpjsKapitasi + bpjsTambahan
  total: number;         // umum + bpjs
  lainnya: number;       // other incoming flows, outside total
}
```

Revenue definitions (FR-001), all on the Dashboard date basis:

| Figure | Source | Date bucket |
|---|---|---|
| Pendapatan Pasien Umum | `getVisitCashEvents` of visits with `jenis_pasien !== 'BPJS'` (amount = `computeVisitRevenue`, minus open Piutang) | event date: `COALESCE(tanggal_bayar, tanggal_periksa)` or `tanggal_pelunasan` |
| Biaya tambahan BPJS | `getVisitCashEvents` of visits with `jenis_pasien === 'BPJS'` (only `pendapatan_lain`, since `computeVisitRevenue` zeroes the fee) | event date |
| Kapitasi BPJS | `cash_flows`: `jenis = 'Masuk'`, `kategori` contains "Kapitasi", not a handover | `tanggal` |
| Pemasukan lain | `cash_flows`: `jenis = 'Masuk'`, not kapitasi, not a handover | `tanggal` |

Month key is `date.slice(0, 7)`. Stored dates are WIB calendar dates (`formatLocalDateToYMD`, `tanggal_bayar` set from the WIB day), so no `Date` parsing or time-zone conversion happens in the aggregation.

Decision **DEC-026-1** (BPJS definition): the client answered "aman" without choosing. Pendapatan BPJS = Kapitasi + Biaya tambahan, with both parts shown in table, sheet, and chart, so the owner can read the kapitasi-only figure too.

Decision **DEC-026-2** (Laporan input): the table and the Excel sheet are both built from the "Penerimaan Kasir" receipt rows and the loaded cash flows. A receipt row carries `jenis_pasien` (`'-'` when missing, read as Umum like the Dashboard), so both outputs are equal by construction.

Decision **DEC-026-3** (Laporan filters): patient amounts follow the jenis pasien, kategori, and dokter filters, as the existing "Akumulasi Billing Kasir" KPI does; kapitasi follows only the date range, as the "Total Kas Masuk" KPI does. The table shows a caption when such a filter is active.

Decision **DEC-026-4** (other income): not patient or BPJS revenue, so it is outside the recap Total. The Dashboard chart stacks it as a fourth neutral series so the bars still equal Kas Masuk.

## 6. Database Changes

- Migration required: No
- Backfill: None
- Destructive operation: No
- Authorization or RLS impact: None; all reads are the queries each page already runs.

## 7. Amendment to F-019 REQ-019-03.4 (display only)

REQ-019-03.4 kept Buku Kas cash-only and explained the gap with the Dashboard by a caption. The client asked for one total instead ("samakan aja ... yang 52 jt an"). F-026 amends it as follows:

- Buku Kas "Total Penerimaan Kas" = Tunai pasien + Transfer pasien + Kapitasi BPJS + Pemasukan lain = Dashboard "Kas Masuk" for the same month (`composeCashReceipts`).
- Tunai pasien is the sum of `drawerCashEntries`, so it equals "Tunai Masuk Laci" by construction.
- "Selisih Kas Bulan Ini" = Total Penerimaan Kas - Pengeluaran Operasional, so the three cards stay consistent; its subtitle no longer says "tanpa transfer pasien". It now equals the Dashboard "Saldo Kas Bersih" for the same month (net income without Saldo Awal).
- Unchanged: "Tunai Masuk Laci" with its cash-only caption, "Sisa Fisik di Laci Kasir", `drawerCashEntries`, `summarizeCashPosition`, F-023 Saldo Awal.

Worked example (November 2026 figures reported by the client): the card moves from Rp 49.161.851 (cash + kapitasi + other) to Rp 52.976.851 (Dashboard Kas Masuk); the Rp 3.815.000 difference is the month's patient transfers, now shown on the "Transfer pasien" line. Not verified against the database in this task.

## 8. State Management

- Laporan: `useMemo` over `cashReceipts`, `cashFlowData`, `startDate`, `endDate`.
- Dashboard: computed inside `fetchDashboardData` with the other monthly series; the stale-request guard is unchanged.
- Buku Kas: one state value `monthPatientReceipts` set next to `monthCashEntries` in `fetchCashFlows` and reset on error, so a failed load never shows the previous month's split.

## 9. UI and UX Behavior

- Loading: recap table shows a skeleton block; Buku Kas card keeps "Menghitung..."; chart keeps its skeleton.
- Empty: "Tidak ada pendapatan pada periode ini." when the range lists no month; zero rows for quiet months inside a range.
- Error: existing page error strips; recap and cards are not rendered with stale data (Buku Kas hides cards on error, Laporan shows the strip).
- Permission: owner only (Laporan finance tab and Buku Kas cards already hidden for `dokter_admin`).
- Accessibility: `th scope` on rows and column groups, focusable scroll region with visible focus ring, tabular monospace money, breakdown as `dl`. Chart colours: Umum `#2563EB`, Kapitasi `#047857`, Biaya tambahan `#34D399`, Pemasukan lain `#94A3B8`, Pengeluaran line `#E11D48`; the tooltip lists every value as text, and a caption under the chart states the BPJS definition.
- Responsive: table `min-w-[720px]` inside `overflow-x-auto`; monthly chart `min-w-[520px]` below `md` inside the existing scroll wrapper; breakdown rows wrap (`flex-wrap`) like `ExpenseScopeBreakdown`.

## 10. Error Handling and Observability Implementation

| Failure | Detection | User behavior | Logging |
|---|---|---|---|
| Visit or flow query fails | existing `{ error }` checks | existing Indonesian error strip and toast | existing `console.error` (no PII added) |

Sensitive data that must not be logged: patient names, No RM, NIK, BPJS numbers. The new code logs nothing.

## 11. Security Implementation

No new query, no new role path. RLS unchanged. The recap holds totals only, no patient identity.

## 12. Testing Strategy

### Unit

- `revenue-recap.test.ts`: kapitasi and other-income classification (handover and expense excluded); events skip cancelled and unpaid visits; open Piutang counts the received part; Umum vs BPJS split; month boundaries (31 Oct vs 1 Nov, 31 Dec vs 1 Jan) by date text; zero month; gap month; out-of-range money ignored; unusable range; missing patient type read as Umum; period totals; Excel receipts path equals visits path; `summarizePatientReceipts.tunai` equals `drawerCashEntries`; `composeCashReceipts` parts add up and equal recap total + other income.
- `excel.test.ts`: workbook has 6 sheets; "Rekap Pendapatan" rows and total row; zero month row.
- `utils.test.ts`: existing F-020 recap tests cover the extracted `listRecapMonths`.

### Manual / runtime (not done in this task)

- Compare Dashboard (Bulan Ini, 12 Bulan view) with Laporan recap and the Excel sheet for October and November 2026 on staging.
- Buku Kas November 2026: card total equals Dashboard Kas Masuk; "Tunai pasien" equals "Tunai Masuk Laci"; "Sisa Fisik di Laci Kasir" unchanged.
- Viewports 360, 768, 1024+.

## 13. Rollout and Rollback

- Feature flag: No.
- Rollback: revert the F-026 commits; no data to migrate back.

## 14. Local Implementation Alternatives

### Alternative A: put the recap on the Laporan "Rekap Kunjungan" tab

Rejected: the finance recaps (F-020) live on the "Arus Kas Operasional" tab, and kapitasi is a cash-flow figure. Keeping both monthly recaps together lets the owner read revenue and expense for the same months.

### Alternative B: keep Buku Kas "Selisih Kas" cash-only

Rejected: the card row would read Penerimaan - Pengeluaran ≠ Selisih, which is the kind of mismatch the client asked to remove. The drawer card remains the cash-only view.

## 15. Architecture / ADR Impact Check

- System architecture still valid: Yes
- Architecture update required: No
- ADR required: No

## 16. Approval

- Technical owner: Developer
- Status: draft, implemented on `feature/F-026-rekap-pendapatan-bulanan`
- Conditions: staging comparison and viewport check before release

## 17. Merge / Integration with F-025 (Batalkan Pembayaran)

A cancelled payment is counted with the F-025 cash rule (F-025 design section 8): its original receipt stays on the payment day and method, and the same amount comes off on `tanggal_batal` with the same method. Each cancellation row carries `jenis_pasien` copied from the visit, so the reversal lands on the same side (Umum or Biaya tambahan BPJS) as the receipt it reverses. The reset visit itself carries no cash, so nothing is counted twice.

- Recap rows: `patientRevenueEvents(visits, cancellations)` adds the signed events of each cancellation (`cancellationCashEvents`). A payment cancelled in a later month leaves a negative amount in that month; one cancelled inside the same month nets to zero. Months before the cancellation keep their figures (REQ-025-04.4).
- Laporan table and Excel "Rekap Pendapatan": built from the "Penerimaan Kasir" receipt rows, which already hold the F-025 positive and negative rows (`buildCashReceiptRows(..., cancellations)`, "Keterangan" column), so both net out cancellations with the same jenis pasien, kategori, and dokter filters as the KPI.
- Dashboard 12-month chart: `patientRevenueEvents(allVisits, allCancellations)`, the same rows as the Kas Masuk line (`periodCashEvents`), so the stacked series still add up to Kas Masuk (AC-004.1).
- Buku Kas card: `summarizePatientReceipts(visits, start, end, cancellations)`. Tunai pasien is the sum of `drawerCashEntriesWithCancellations`, the same entries as "Tunai Masuk Laci" (AC-005.3); Transfer pasien adds the Transfer receipts and reversals of the cancellations. A cancelled Transfer lowers Transfer pasien and never the drawer (REQ-025-04.2). The card total equals the Dashboard Kas Masuk for the same month (AC-005.1).

Without this wiring, Laporan and the Excel sheet were already right (they read the receipt rows), but the Dashboard chart and the Buku Kas card read visits only. Because the visit is reset, a cancelled payment vanished from its payment month and was never subtracted on the cancellation day, so the chart bars stopped adding up to Kas Masuk and "Tunai pasien" drifted from "Tunai Masuk Laci". Nothing was subtracted twice: F-025 had folded cancellations into the drawer entries and the Dashboard Kas Masuk only, and the card now reuses those drawer entries instead of adding its own reversal.

Tests: `revenue-recap.test.ts` ("cancelled payments (F-025) ...") and `excel.test.ts` ("Rekap Pendapatan sheet").
