---
id: F-026-TASKS
feature: F-026
status: draft
owner: Developer
last_updated: "2026-12-06"
last_verified_commit: unverified
related:
  - "requirements.md"
  - "design.md"
---

# Tasks: Rekap Pendapatan Umum dan BPJS per Bulan

## Execution Rules

1. Execute one task at a time.
2. Read referenced requirements and design sections before editing.
3. Do not introduce product, data contract, security, or architecture decisions inside a task.
4. Record evidence before checking a task as complete.

## Status Legend

- `[ ]` Not started
- `[-]` In progress
- `[x]` Complete
- `[!]` Blocked

## Dependency Map

```text
TASK-001 -> TASK-002 -> TASK-003
         -> TASK-004
         -> TASK-005
TASK-002..005 -> TASK-006
```

## Tasks

### [x] TASK-001 — Revenue recap helper with tests

Objective: one pure monthly revenue definition plus the Buku Kas receipts math.

Requirement references: FR-001, FR-005 (AC-005.2, AC-005.3), BR-002, BR-003

System architecture references: N/A — no module-architecture impact

Design references: Sections 4, 5, 12

Expected file scope: `src/lib/revenue-recap.ts`, `src/lib/revenue-recap.test.ts`, `src/lib/utils.ts` (`listRecapMonths` extracted)

Required tests: classification, cancelled/unpaid, open Piutang, month boundaries, zero and gap months, out-of-range, totals, drawer equality, card composition.

Evidence: `npx vitest run src/lib/revenue-recap.test.ts src/lib/utils.test.ts` passed (18 + 63 tests).

### [x] TASK-002 — Excel "Rekap Pendapatan" sheet

Requirement references: FR-003

Expected file scope: `src/lib/excel.ts`, `src/lib/excel.test.ts`

Evidence: `excel.test.ts` checks the 6-sheet list, the recap rows and total row, and a zero month.

### [x] TASK-003 — Laporan recap table

Requirement references: FR-002

Expected file scope: `src/components/laporan/RevenueRecapTable.tsx`, `src/app/laporan/page.tsx`

Notes: shown on the "Arus Kas Operasional" tab above "Rekap Pengeluaran Bulanan" (design section 14, alternative A).

Evidence: `npx tsc --noEmit` and `npm run build` pass. Visual check pending.

### [x] TASK-004 — Dashboard 12-month split

Requirement references: FR-004

Expected file scope: `src/components/dashboard/FinancialTrendChart.tsx`, `src/app/page.tsx`

Evidence: typecheck and build pass. Visual check pending.

### [x] TASK-005 — Buku Kas card total and breakdown

Requirement references: FR-005, BR-001 (amendment to REQ-019-03.4)

Expected file scope: `src/components/finance/CashReceiptsBreakdown.tsx`, `src/components/buku-kas/CashFlowSummaryCards.tsx`, `src/app/buku-kas/page.tsx`

Constraints: `drawerCashEntries` and the reconciliation card untouched (INV-026-1).

Evidence: card math covered by `composeCashReceipts` and `summarizePatientReceipts` tests; typecheck and build pass.

### [ ] TASK-006 — Verification gate

- [x] `npm test`, `npx tsc --noEmit`, `npm run build` (placeholder env) pass.
- [ ] Staging: Dashboard 12 Bulan vs Laporan recap vs Excel sheet for October and November 2026.
- [ ] Staging: Buku Kas November 2026 card total equals Dashboard Kas Masuk; "Sisa Fisik di Laci Kasir" unchanged.
- [ ] Viewports 360, 768, 1024+ on Laporan (Arus Kas tab), Dashboard (12 Bulan), Buku Kas.
- [ ] Re-run after F-025 merges, since both touch Buku Kas and Dashboard cash wiring.

## Deferred Work

- The Dashboard "12 Bulan" view still plots only the months inside the selected period (one bar on "Bulan Ini"). Changing that is outside CR-06 (NG-004); propose separately if the owner wants a fixed 12-month window.

## Blockers

| ID | Description | Owner | Affected tasks | Canonical artifact to resolve | Resolution |
|---|---|---|---|---|---|
| BLK-001 | None | - | - | - | - |
