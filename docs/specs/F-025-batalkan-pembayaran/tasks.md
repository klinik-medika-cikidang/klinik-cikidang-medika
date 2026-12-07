---
id: F-025-TASKS
feature: F-025
status: draft
owner: Developer
last_updated: "2026-12-06"
last_verified_commit: unverified
related:
  - "requirements.md"
  - "design.md"
---

# Tasks: F-025 Batalkan Pembayaran

Status: code done on `feature/F-025-batalkan-pembayaran`; migration written but not applied anywhere; staging verification open.

## Status Legend

- `[ ]` Not started
- `[-]` In progress
- `[x]` Complete
- `[!]` Blocked

## Dependency Map

```text
TASK-001 -> TASK-002 -> TASK-003 -> TASK-004 -> TASK-005 -> TASK-006
```

### [x] TASK-001 — Migration and types

Objective: append-only `payment_cancellations`, `visits.pembayaran_dibatalkan_pada`, `is_clinic_owner()`, `cancel_visit_payment()`, grants. Owner bootstrap is a separate one-time statement by id (design section 13).

- Requirements: REQ-025-02.1 to 02.6, BR-001, BR-004, INV-025-2
- Design: sections 5, 6, 7, 11
- Files: `supabase/migrations/20261206_f025_payment_cancellation.sql`, `src/types/database.ts`, `scripts/seed-auth-users.mjs`
- Constraint: not applied to any database by this task. Staging first, production with explicit approval (design section 13).
- Evidence: `npx tsc --noEmit` clean. SQL not executed (no local database).

### [x] TASK-002 — Cash helpers with tests

Objective: cancellable amounts, signed events, drawer merge, counts, range filter, validation, error mapping, receipt label.

- Requirements: REQ-025-01.3, REQ-025-01.4, REQ-025-04.1 to 04.4, REQ-025-05.2, INV-025-1
- Design: sections 5, 8, 12
- Files: `src/lib/payment-cancellation.ts`, `src/lib/payment-cancellation.test.ts`, `src/lib/payment-cancellation-loader.ts`
- Evidence: 28 unit tests in `payment-cancellation.test.ts` pass; full suite 261 passed (baseline 230).

### [x] TASK-003 — Loket & Kasir UI

Objective: owner-only action and modal, RPC call, badge and cashier note, arrears paid today listed, card includes today's cancellations, role-aware Batal Antrean message, receipt status.

- Requirements: REQ-025-01.1 to 01.4, REQ-025-02.4, REQ-025-02.5, REQ-025-03.1 to 03.4, REQ-025-05.1 to 05.3, NFR-A11Y-001, NFR-RESP-001
- Design: sections 3, 9
- Files: `src/app/pendaftaran/page.tsx`, `src/components/pendaftaran/CancelPaymentModal.tsx`, `src/components/pendaftaran/MasterPatientTable.tsx`, `src/components/pendaftaran/CashierPosPanel.tsx`, `src/components/pendaftaran/ReceiptModal.tsx`
- Evidence: typecheck and build pass. Browser check at 360, 768, 1024 px not run (no database with the migration).

### [x] TASK-004 — Buku Kas, Dashboard, Laporan, Excel

Objective: every cash figure includes cancellations with the same helpers.

- Requirements: REQ-025-04.2, 04.4 to 04.7, ERR-002
- Design: section 8
- Files: `src/app/buku-kas/page.tsx`, `src/components/buku-kas/CashReconciliationCard.tsx`, `src/lib/drawer-opening-loader.ts`, `src/app/page.tsx`, `src/app/laporan/page.tsx`, `src/lib/excel.ts`
- Evidence: excel tests (receipt rows and totals with a cancellation), reconciliation card test (negative drawer day).

### [ ] TASK-005 — Staging verification

- Apply the migration on staging, run the owner preview and the by-id bootstrap, run the verification queries (design section 13).
- Scenarios with fictitious patients: same-day Tunai cancel and TF repay; later-day cancel (earlier day's Buku Kas per date unchanged); Piutang paid off by TF then cancelled; Free 100% and Batal Antrean after a cancel; `dokter_admin` sees no action and a direct `rpc('cancel_visit_payment')` returns `42501`.
- Compare Dashboard, Laporan, Excel, and Buku Kas for the cancellation day and the original day.
- Responsive and keyboard check of the action and modal at 360, 768, 1024 px.

### [ ] TASK-006 — Production release

- Needs explicit approval: bootstrap preview, migration, then code deploy (the code reads the new table).

## Deferred Work

- OQ-001: cancelling a Lunas payment of an earlier day that Loket does not list.
- OQ-002 / R-025-1: owner-only RLS on direct `visits` updates.
- Kuitansi prints LUNAS for Piutang (pre-existing, design section 15).

## Blockers

| ID | Description | Owner | Affected tasks | Canonical artifact | Resolution |
|---|---|---|---|---|---|
| BLK-001 | Staging database access and approval to apply the migration | Developer | TASK-005 | design.md section 13 | Pending |
