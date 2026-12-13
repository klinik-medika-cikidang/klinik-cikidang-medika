---
id: F-025-DESIGN
feature: F-025
status: draft
owner: Developer
last_updated: "2026-12-06"
last_verified_commit: unverified
related:
  - "requirements.md"
  - "tasks.md"
---

# Design: F-025 Batalkan Pembayaran

The change adds one append-only table, one RPC, and one owner-check function. It touches shared cash rules read by four screens, but not module boundaries, so the data-model and security decisions are recorded here instead of a separate `system-architecture.md` (same approach as F-021 and F-023).

## 1. Design Summary

Payments are not stored as rows. A visit's cash is derived from its columns by `getVisitCashEvents` (F-021): the first payment on `COALESCE(tanggal_bayar, tanggal_periksa)` with `jenis_pembayaran`, and a payoff on `tanggal_pelunasan` with `metode_pelunasan`. Resetting those columns alone would erase money from the day it was received and break the reconciliation of that day.

So the cancellation keeps its own copy of the cash it reverses:

1. `public.cancel_visit_payment` locks the visit, checks the owner, computes the received amounts with the same rule as `getVisitCashEvents`, writes one `payment_cancellations` row, and resets the visit to "Menunggu Kasir", all in one transaction.
2. Every cash screen loads the cancellation rows for its range and adds two kinds of events per row: the original receipts (positive, on their own dates and methods) and the reversals (negative, on `tanggal_batal`, same methods).
3. The reset visit carries no cash. When it is paid again it is a normal first payment (F-021 unchanged).

Result: days before the cancellation keep the same figures; the cancellation day shows the reduction; a same-day cancellation nets to zero; Tunai reversals hit the drawer and Transfer reversals do not.

Architecture inputs:

- `docs/architecture/overview.md`, `docs/architecture/security.md`
- F-021 DEC-021-2 to DEC-021-4 (one first payment and one payoff per visit), F-023 drawer carry, REQ-019-03.4 (Buku Kas drawer is cash only)
- ADRs: none changed

## 2. Existing Context

| Path | Responsibility |
|---|---|
| `src/lib/cash-date.ts` | Cash events per visit (`getVisitCashEvents`), drawer entries, settle rules |
| `src/lib/drawer-opening-loader.ts` | F-023 Saldo Awal carry, loads drawer movements of earlier months |
| `src/app/pendaftaran/page.tsx` | Loket & Kasir: queue load, settle, Batal Antrean, "Penerimaan Kasir" card |
| `src/components/pendaftaran/MasterPatientTable.tsx` | Visit rows and actions |
| `src/components/pendaftaran/CashierPosPanel.tsx` | Cashier panel |
| `src/components/pendaftaran/ReceiptModal.tsx` | Kuitansi |
| `src/app/buku-kas/page.tsx`, `src/components/buku-kas/CashReconciliationCard.tsx` | Drawer reconciliation |
| `src/app/page.tsx` | Dashboard revenue, tunai/transfer split, finance trend, drawer estimate |
| `src/app/laporan/page.tsx`, `src/lib/excel.ts` | Laporan KPI and Excel "Penerimaan Kasir" sheet |

Patterns kept: pure cash helpers in `src/lib` with vitest tests; Supabase loaders that page at 1000 rows and throw the PostgrestError; Indonesian messages; `Modal` and `Button` primitives; append-only audit tables (`visit_therapy_packages`, `patient_identity_audit`).

Roles today: `AuthContext` reads `user_metadata.role` (`owner`, legacy `dokter`/`kasir` map to `dokter_admin`). `user_metadata` can be changed by the signed-in user through `supabase.auth.updateUser`, so it cannot be the database's authority (F-023 R-023-1 already noted this).

## 3. Implementation Flow

```text
Owner clicks "Batalkan Pembayaran" (MasterPatientTable, owner only)
  -> CancelPaymentModal: getCancellablePayment(visit) lists amounts, reason required
  -> supabase.rpc('cancel_visit_payment', { p_visit_id, p_alasan, p_expected_total })
       SECURITY DEFINER, search_path ''
       1. auth.uid() present else 28000; is_clinic_owner() else 42501
       2. reason 5..500 chars                            else 22023
       3. SELECT visit FOR UPDATE                        else P0002
       4. status Lunas/Piutang, received > 0             else KC001
       5. received = p_expected_total                    else KC002
       6. INSERT payment_cancellations (amounts per original date/method, tanggal_batal = WIB today)
       7. UPDATE visits -> Menunggu Kasir, payment columns cleared, pembayaran_dibatalkan_pada set
  -> page refetches; visit shows "Siap Bayar" + "Pembayaran dibatalkan"
Cash screens
  -> loadPaymentCancellations(range) with cancellationOrFilter (tanggal_batal, tanggal_bayar, tanggal_pelunasan)
  -> periodCashEvents / drawerCashEntriesWithCancellations / cancellationsCashInRange / buildCashReceiptRows
```

## 4. Component Changes

| Path | Change |
|---|---|
| `supabase/migrations/20261206_f025_payment_cancellation.sql` | Create: table, visit column, `is_clinic_owner`, `cancel_visit_payment`, grants (owner bootstrap is a separate step, section 13) |
| `src/types/database.ts` | `PaymentCancellation`; `Visit.pembayaran_dibatalkan_pada` |
| `src/lib/payment-cancellation.ts` (+ test) | Create: cancellable amounts, signed events, drawer merge, counts, filters, validation, error mapping, receipt label |
| `src/lib/payment-cancellation-loader.ts` | Create: paged loader |
| `src/lib/drawer-opening-loader.ts` | Carry range includes cancellations |
| `src/lib/excel.ts` (+ test) | Receipt rows for cancellations, "Keterangan" column |
| `src/app/pendaftaran/page.tsx` | Owner gate, RPC handler, modal, arrears paid today listed, card includes today's cancellations, role-aware Batal Antrean message |
| `src/components/pendaftaran/CancelPaymentModal.tsx` | Create |
| `src/components/pendaftaran/MasterPatientTable.tsx` | Action (owner prop only), badge, role-aware message |
| `src/components/pendaftaran/CashierPosPanel.tsx` | Badge and one-line note for a visit whose payment was cancelled |
| `src/components/pendaftaran/ReceiptModal.tsx` | "STATUS: BELUM LUNAS" for an unsettled visit |
| `src/app/buku-kas/page.tsx` | Month entries include cancellations; patient count by net cash |
| `src/components/buku-kas/CashReconciliationCard.tsx` (+ test) | Negative "Tunai Masuk Laci" shown as "- Rp", counted as activity |
| `src/app/page.tsx` | Cash events from `periodCashEvents` (visits plus cancellations) |
| `src/app/laporan/page.tsx` | KPI and receipt sheet include filtered cancellations |
| `scripts/seed-auth-users.mjs` | Writes `app_metadata.role` next to `user_metadata.role` |

`buku-kas/page.tsx` and `src/app/page.tsx` changes are limited to loading the rows and calling the helpers, so they merge cleanly with F-026.

## 5. Data Model

`public.payment_cancellations` (append-only):

| Field | Type | Rules |
|---|---|---|
| `id` | UUID | PK |
| `visit_id` | UUID | FK visits, `ON DELETE RESTRICT` |
| `tanggal_batal` | DATE | WIB date from the server clock |
| `dibatalkan_pada` | TIMESTAMPTZ | `now()` |
| `dibatalkan_oleh` | UUID | `auth.uid()`, FK auth.users `ON DELETE SET NULL` |
| `dibatalkan_oleh_nama` | TEXT | name (or email) at the time, for the audit |
| `alasan` | TEXT | 5 to 500 chars after trim |
| `status_asal` | VARCHAR(20) | `Lunas` or `Piutang` |
| `jenis_pasien` | VARCHAR(20) | copied, for the UMUM revenue split and Laporan filter |
| `total_tagihan`, `piutang_asal` | NUMERIC(15,2) | bill and open balance at cancellation |
| `tanggal_bayar`, `metode_bayar`, `nominal_bayar` | DATE, `Tunai`/`TF`, NUMERIC | first payment reversed |
| `tanggal_pelunasan`, `metode_pelunasan`, `nominal_pelunasan` | nullable, all three or none | payoff reversed |
| `total_dibatalkan` | NUMERIC(15,2) | `> 0`, equals `nominal_bayar + nominal_pelunasan` |

`visits.pembayaran_dibatalkan_pada TIMESTAMPTZ NULL`: last cancellation time, drives the badge only.

Invariants:

- INV-025-A: Σ events of one cancellation row = 0 (tested), so cancelling never creates or loses money overall.
- INV-025-B: The TypeScript mirror `buildCancellationFromVisit` and the SQL function compute the same columns; the RPC rejects a mismatch with the amount the owner saw (`KC002`) instead of booking a different figure.

## 6. Database Changes

- Migration required: yes, `20261206_f025_payment_cancellation.sql`.
- Create: table and indexes, nullable visit column, two functions, grants, select policy.
- Backfill: none on business data. One-time `auth.users` update copies `user_metadata.role = 'owner'` into `app_metadata.role` where `app_metadata.role` is empty.
- Destructive operation: no.
- Idempotent: `IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP POLICY IF EXISTS`. The owner bootstrap is not in the migration (section 13).
- Rollback: drop the function grants or the functions to stop new cancellations; existing rows must stay because reports read them. Rolling back the code without the table is not possible once a cancellation exists.
- RLS: enabled; `SELECT` for `authenticated`; no insert, update, or delete policy, and those privileges are revoked from `anon` and `authenticated`. Writes happen only inside the definer function.
- Indexes: `visit_id`, `tanggal_batal`, `tanggal_bayar`, partial `tanggal_pelunasan` for the range `or` filter.

## 7. API Contract

### RPC `cancel_visit_payment(p_visit_id uuid, p_alasan text, p_expected_total numeric)`

Success: the inserted `payment_cancellations` row.

| SQLSTATE | Condition | UI message |
|---|---|---|
| `28000` | no session | "Sesi login tidak ditemukan. Silakan masuk ulang." |
| `42501` | not owner | "Hanya pemilik klinik yang dapat membatalkan pembayaran." |
| `22023` | reason length | database message (already Indonesian) |
| `P0002` | visit not found | "Kunjungan tidak ditemukan." |
| `KC001` | not Lunas/Piutang or nothing received | "Kunjungan ini tidak memiliki pembayaran yang bisa dibatalkan." |
| `KC002` | received amount differs from `p_expected_total` | "Data pembayaran kunjungan ini baru saja berubah. Muat ulang antrean lalu coba lagi." |
| `PGRST202` | function missing (migration not applied) | "Fitur pembatalan pembayaran belum aktif di database. Hubungi pengembang." |

The UI branches on `error.code` (`describePaymentCancellationError`), never on message text. Idempotency: the row lock plus the expected-total check make a repeated confirm fail with `KC001` instead of cancelling twice.

## 8. Cash Rules

```text
events(cancellation) =
  + nominal_bayar      on tanggal_bayar      method metode_bayar
  + nominal_pelunasan  on tanggal_pelunasan  method metode_pelunasan   (when present)
  - nominal_bayar      on tanggal_batal      method metode_bayar
  - nominal_pelunasan  on tanggal_batal      method metode_pelunasan   (when present)
```

| Screen | Helper | Load |
|---|---|---|
| Loket "Penerimaan Kasir" (today) | `cancellationsCashInRange` | today's rows |
| Buku Kas month and per date | `drawerCashEntriesWithCancellations` (Tunai only, merged per visit per day, zero dropped), `countDrawerVisits` | month rows |
| Buku Kas Saldo Awal carry (F-023) | same | carry range rows |
| Dashboard revenue, split, trend, drawer estimate | `periodCashEvents` | period rows, or all for "Semua" |
| Laporan KPI and Excel sheet | `cancellationsCashInRange`, `buildCashReceiptRows(..., cancellations)` | range rows filtered by jenis pasien, kategori, dokter of the visit |

`countDrawerVisits` counts visits whose net drawer cash in the shown period is above zero, so a fully reversed payment does not count as a patient. With no cancellations it equals the previous count (INV-025-1).

## 9. UI and UX

- Action: rose outline button with icon in the visit row, label "Batalkan Pembayaran" from `sm` up and icon-only below with `aria-label`; 44x44px minimum; rendered only when the page passes `onCancelPayment` (owner).
- Modal: `Modal` + `Button` primitives, `maxWidth="md"`; list of amounts with date and method in `font-mono tabular-nums`; amber note with the booking date, the receipt warning, and the next steps; required reason textarea with counter; footer buttons stack on mobile.
- Loading: confirm button shows the spinner and the modal cannot be closed while saving.
- Validation error: inline under the textarea, `role="alert"`, linked by `aria-describedby`.
- Server error: inline alert in the modal plus a toast; on `KC001`/`KC002` the queue reloads.
- Permission denied: `dokter_admin` never sees the action; a direct RPC call fails with `42501`.
- After success: toast, queue reload, badge "Pembayaran dibatalkan" in the table and the cashier queue, one-line note in the cashier panel.
- Receipt: an unsettled visit prints "STATUS: BELUM LUNAS" in amber.
- Responsive: the table already scrolls inside its own wrapper; the modal uses full width with padding at 360px.

## 10. Error Handling and Observability

| Failure | Detection | User behavior | Logging |
|---|---|---|---|
| RPC error | `error.code` | inline + toast, modal stays open | `console.error` with the code only |
| Cancellation load fails (Dashboard, Laporan, Buku Kas) | loader throws | existing page error state | existing |
| Cancellation load fails (Loket card) | promise rejection | warning toast, queue still usable | code only |

Not logged: patient names, NIK, BPJS numbers, reasons.

## 11. Security

- Authentication: Supabase session; `auth.uid()` required.
- Authorization: `public.is_clinic_owner()` reads `auth.users.raw_app_meta_data ->> 'role'` for `auth.uid()`. `app_metadata` is writable only by the service role or SQL, unlike `user_metadata`. The UI gate (`role === 'owner'` from `user_metadata`) is convenience only.
- Function hardening: `SECURITY DEFINER`, `SET search_path = ''`, fully qualified names, `EXECUTE` revoked from `PUBLIC` and `anon`, granted to `authenticated`.
- Why `SECURITY DEFINER` instead of `INVOKER` + RLS: the audit table must be append-only for every client role, including the owner. With `INVOKER`, the owner would need an insert policy and could insert arbitrary amounts directly through PostgREST, skipping the amount computation. The definer function is the only writer.
- Risk **R-025-1** (pre-existing, not changed): the init policy on `visits` is `FOR ALL USING (true)`, so any client can update a visit's payment columns directly. The RPC path is owner-only, but a direct `UPDATE visits` by a `dokter_admin` is still possible, as it is today for every cashier action. Restricting it needs a review of every visit write path and is listed as OQ-002.
- Risk **R-025-2**: an owner account created later without `app_metadata.role` cannot cancel (safe failure). `scripts/seed-auth-users.mjs` now writes `app_metadata.role`.

## 12. Testing Strategy

Unit (`src/lib/payment-cancellation.test.ts`, `src/lib/excel.test.ts`, `src/components/buku-kas/CashReconciliationCard.test.ts`):

- cancellable amounts for Lunas, Piutang open, Piutang paid off by another method, legacy row, BPJS extra charges; refusals for unsettled, Batal, BPJS covered, free, nothing received
- signed events sum to zero; range sums for the payment day, the cancellation day, and the whole month
- drawer: payment day unchanged, cancellation day negative, same-day nets to zero, repaid by TF moves money to transfer, repaid by Tunai keeps the drawer, TF cancellation never touches the drawer, earlier days equal the pre-cancellation figures
- no cancellations: identical to F-021 helpers (INV-025-1)
- Excel rows and totals equal the Laporan KPI with cancellations
- reason validation, error-code mapping, role-aware messages, receipt label, negative drawer day

Not automated (no local database in this repo): the SQL function itself. Section 13 lists the staging checks.

## 13. Rollout

1. Apply the migration on staging (SQL Editor). Verify:

   ```sql
   SELECT proname, prosecdef, proconfig FROM pg_proc WHERE proname IN ('cancel_visit_payment', 'is_clinic_owner');
   SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_name = 'payment_cancellations';
   ```

2. Owner bootstrap, a separate one-time step that is not in the migration, because `user_metadata` can be edited by any signed-in user. List the candidates (read only):

   ```sql
   SELECT id, email, raw_user_meta_data ->> 'role' AS user_role, raw_app_meta_data ->> 'role' AS app_role
   FROM auth.users
   ORDER BY email;
   ```

   The developer confirms which rows are the clinic owners against the account list the clinic gave, then promotes exactly those ids:

   ```sql
   UPDATE auth.users
      SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('role', 'owner')
    WHERE id IN ('<owner-uuid-1>', '<owner-uuid-2>');
   ```

   The owner signs out and back in so the new token carries the role. Accounts created later by `scripts/seed-auth-users.mjs` get `app_metadata.role` directly.
3. Staging scenarios with fictitious patients: same-day Tunai cancel then TF repay; cancel on a later day; Piutang paid off by TF then cancelled; `dokter_admin` login sees no action and a direct `rpc` call returns `42501`.
4. Deploy the code only after the migration is on the target database, because Dashboard, Laporan, Buku Kas, and Loket read the new table.
5. Production needs explicit approval for both the migration and the bootstrap.

## 14. Alternatives

### A: Reversal rows in `cash_flows`

Rejected. `cash_flows` holds manual book entries shown in the Buku Kas table and counted by category; reversal rows would appear as staff entries, could be edited or deleted by any client, and the original payment would still disappear from its day once the visit is reset.

### B: Keep the visit's payment columns and only flag it cancelled

Rejected. The visit must become payable again with another method; F-021 allows one first payment and one payoff per visit, so the old columns would collide with the new payment.

### C: Check `user_metadata.role` from the JWT

Rejected. It follows today's UI derivation but the signed-in user can change it, so it would not meet "enforce in the database".

## 15. Observed Issues Outside Scope

- The kuitansi prints "STATUS: LUNAS" for a Piutang visit (pre-existing).
- `getVisitCashEvents` returns no events for a paid visit the doctor sent back to Menunggu Kasir until it is settled again (F-021 behavior). F-025 refuses to cancel such a visit (`KC001`) until it is settled.

## 16. Architecture / ADR Impact

- System architecture still valid: yes.
- Global impact: first database-enforced role check (`is_clinic_owner`). Other owner-only writes (for example F-023 R-023-1) can reuse it later.
- ADR required: no for this feature; a project-wide move of all role checks to `app_metadata` would warrant one.

## 17. Approval

- Technical owner: Developer
- Status: draft
- Conditions: staging verification in section 13 before production.
