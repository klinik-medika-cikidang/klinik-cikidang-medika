---
id: F-027-DESIGN
feature: F-027
status: draft
owner: Developer
last_updated: "2026-12-06"
last_verified_commit: unverified
related:
  - "requirements.md"
  - "../F-006-program-khusus/design.md"
  - "../F-022-program-khusus-tampilan-aktif/design.md"
---

# Design: Kartu Kontrol TBC Fleksibel

No module `system-architecture.md` exists for this monolith (AGENTS.md section 2). This design follows the global architecture: Supabase SDK from client components, RLS on clinical tables, RPC for multi-table atomic writes.

## 1. Design Summary

Part A (fix, first commit) widens the TBC status set to the 7 values of F-006 FR-001.5 and moves the active, finished and overdue rules into `src/lib/program-status.ts`, so Program Khusus, its filters and the dashboard use one definition. The print card shows a neutral "Awal pengobatan" label.

Part B (CR-07) adds `durasi_bulan`, a restart link and a restart reason to `tbc_programs`, and a child table `tbc_program_months` with one row per month. Two RPCs do the multi-table writes: `tbc_save_card` (card plus month rows) and `tbc_restart_card` (close old card as `Gagal`, open the linked new card). An insert trigger seeds default month rows for every new card, so cards registered through the existing insert path get rows too. The UI fills any missing row with the same defaults, so the screen never depends on the backfill having run.

### Naming decision: `Putus Berobat` instead of `Mangkir (Drop-out)`

F-006 FR-001.5 lists the final outcome "Mangkir (Drop-out)". The app already stores `Mangkir` as an active defaulter state, and F-022 REQ-022-02.1 counts `Mangkir` as active. Reusing the word for the final outcome would either make drop-outs look active or make reachable defaulters disappear from the active list. The final outcome is therefore stored as `Putus Berobat` and labelled "Putus Berobat (Drop-out)" in the UI. This is a deliberate deviation from the F-006 spec text; the meaning (drop-out as a final outcome) is unchanged. `Putus Berobat` is the term the national TB programme uses for loss to follow-up.

Architecture inputs:

- `docs/architecture/overview.md` (Supabase SDK, RLS, RPC for atomic writes)
- AGENTS.md section 4 rules 1, 4, 6 and section 9
- ADRs: none

## 2. Existing Context

Relevant modules:

- `src/components/program-khusus/TbcControlCard.tsx`: screen card, update modal, overdue banner, WhatsApp reminder.
- `src/components/program-khusus/TbTreatmentCardPrint.tsx`: TB 01 print card (6 hardcoded rows).
- `src/components/program-khusus/NewTbcModal.tsx`: registration, direct insert.
- `src/app/program-khusus/page.tsx`: loads cards, filters, KPI counts.
- `src/app/page.tsx`: dashboard "Perhatian Klinis" mangkir count.
- `src/lib/program-status.ts`: F-022 active rules.
- `src/lib/kb-methods.ts`: normalize, merge, resolve pattern for creatable values.

Patterns to preserve:

- Indonesian UI copy, no em dashes, `src/components/ui` primitives, constants in `src/constants/clinic.ts`.
- Supabase `{ data, error }` checked before use; errors shown with `getErrorMessage`.
- Append-only migrations, idempotent statements, baseline policy name style `Akses penuh public untuk aplikasi klinik - <table>`.

Invariants:

- INV-027-1: No existing `tbc_programs` row loses data. `hasil_dahak_akhir`, `catatan`, `bulan_ke`, `status_tbc` are untouched by the migration.
- INV-027-2: Backfill never writes an evaluation result (`hasil_evaluasi` stays NULL).
- INV-027-3: A restart never leaves two active cards from one restart, and never leaves zero cards when it fails (single transaction).
- INV-027-4: Status ("Sudah"/"Belum") and paraf columns on the print card keep their derivation (`bulan_ke >= row`).

## 3. Proposed Implementation Flow

```text
Update card
  TbcUpdateModal (client)
  -> buildTbcSaveParams (src/lib/tbc-card.ts, pure, tested)
  -> supabase.rpc('tbc_save_card')
  -> UPDATE tbc_programs + DELETE months > durasi + UPSERT months + seed missing months (one transaction)

Restart card
  TbcRestartModal (client)
  -> validateTbcRestart (pure, tested)
  -> supabase.rpc('tbc_restart_card')
  -> SELECT ... FOR UPDATE old card, check active, UPDATE old (Gagal + reason),
     INSERT new card (trigger seeds months) -> returns new id
```

Failure in any statement rolls back the whole RPC; the modal stays open with the message.

## 4. Component Changes

| Component or path | Change | Responsibility |
|---|---|---|
| `src/types/database.ts` | Modify | `TbcStatus`, new `TbcProgram` fields, `TbcProgramMonth`, `TbcEvaluationType` |
| `src/constants/clinic.ts` | Modify | Status options with descriptions, active/final lists, durations, regimens, evaluation types, length limits |
| `src/lib/program-status.ts` (+test) | Modify | `isActiveTbc`, `isFinishedTbc`, `isMangkirTbc`, `tbcMonthsElapsed` |
| `src/lib/tbc-card.ts` (+test) | Create | Duration, phase, month generation, schedule date, regimen and text normalization, save and restart parameter building, reminder text |
| `src/components/program-khusus/TbcControlCard.tsx` | Modify | Dynamic month stepper, status badge tones, restart entry, restart history line |
| `src/components/program-khusus/TbcUpdateModal.tsx` | Create | Update form on `Select`/`Input`/`Button`, per-month editor |
| `src/components/program-khusus/TbcRestartModal.tsx` | Create | Restart form |
| `src/components/program-khusus/TbTreatmentCardPrint.tsx` | Modify | Rows from data, "Evaluasi" column, A4 page style |
| `src/components/program-khusus/NewTbcModal.tsx` | Modify | Duration select, active-card guard |
| `src/app/program-khusus/page.tsx` | Modify | Embed month rows, shared status helpers, "Status Akhir" filter |
| `src/app/page.tsx` | Modify | Dashboard mangkir count via `isMangkirTbc` |
| `supabase/migrations/20261206_f027_tbc_flexible_card.sql` | Create | Columns, table, RLS, trigger, RPCs, backfill |

The Program Khusus "Mangkir" filter also switches to `isMangkirTbc`, so the filter lists the same cards the tab counter counts. Before, the counter included overdue `Dalam Pengobatan` cards and the filter did not.

## 5. Data Model Implementation

`tbc_programs` (new columns):

| Field | Type | Required | Rules |
|---|---|---|---|
| `durasi_bulan` | `SMALLINT` | Yes, default 6 | CHECK 6 to 9 |
| `program_sebelumnya_id` | `UUID` | No | FK `tbc_programs(id)` ON DELETE SET NULL, indexed |
| `alasan_mulai_ulang` | `VARCHAR(500)` | No | Set only on the card closed by a restart |

`tbc_program_months` (new):

| Field | Type | Required | Rules |
|---|---|---|---|
| `id` | `UUID` | Yes | PK |
| `program_id` | `UUID` | Yes | FK `tbc_programs(id)` ON DELETE CASCADE |
| `bulan_ke` | `SMALLINT` | Yes | CHECK 1 to 9; UNIQUE (`program_id`, `bulan_ke`) |
| `fase` | `VARCHAR(20)` | Yes | `Intensif` (months 1 and 2) or `Lanjutan` |
| `regimen` | `VARCHAR(60)` | Yes | Free text, non-blank; defaults 4FDC / 2FDC |
| `dosis` | `VARCHAR(120)` | No | Free text from the doctor |
| `jenis_evaluasi` | `VARCHAR(30)` | No | `Dahak BTA`, `Rontgen`, `Lab`, `Pemeriksaan Fisik` |
| `hasil_evaluasi` | `VARCHAR(200)` | No | Free text |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Yes | `now()` |

A row with `jenis_evaluasi` set and `hasil_evaluasi` NULL means a planned evaluation without a result yet. Default plan: months 2, 5 and the last month as `Dahak BTA`, which is what the fixed card showed before.

The print "Fase & Regimen" text appends "harian" when the regimen is the phase default 4FDC in the intensive phase, which reproduces the old "Intensif (4FDC harian)" text for unchanged cards.

## 6. Database Changes

- Migration required: yes, `supabase/migrations/20261206_f027_tbc_flexible_card.sql`.
- Create or modify: 3 columns on `tbc_programs`, table `tbc_program_months`, functions `tbc_seed_months`, `tbc_programs_seed_months_trg`, `tbc_save_card`, `tbc_restart_card`, trigger `trg_tbc_programs_seed_months`.
- Backfill: `tbc_seed_months` for every existing card (6 default rows, `ON CONFLICT DO NOTHING`, so re-running is safe). No result columns are filled.
- Destructive operation: no. `tbc_save_card` deletes month rows above a lowered duration; the form warns before saving.
- Rollback / roll-forward: roll forward. To disable, revert the app; the extra columns and table are ignored by the old app (`select('*')` tolerates new columns).
- Authorization / RLS: RLS enabled on the new table with policy `Akses penuh public untuk aplikasi klinik - tbc_program_months`, the same `FOR ALL USING (true)` baseline as `tbc_programs`. Tightening both to `authenticated` is a project-wide change outside this feature. Functions are `SECURITY INVOKER` with an empty `search_path` and fully qualified names; EXECUTE is revoked from `PUBLIC` and `anon` and granted to `authenticated` and `service_role`.
- Index: unique (`program_id`, `bulan_ke`) also serves the FK lookup; `idx_tbc_programs_sebelumnya` on the restart link.
- Not done: a partial unique index "one active card per patient". Existing production data may already hold duplicates, which would make the migration fail. The registration guard (FR-007) and the restart RPC cover the new paths.

## 7. API / Integration Contract

### RPC `tbc_save_card`

Input: `p_program_id uuid, p_durasi_bulan int, p_bulan_ke int, p_fase_pengobatan text, p_status_tbc text, p_hasil_dahak_akhir text, p_catatan text, p_months jsonb` where `p_months` is `[{ "bulan_ke": 1, "regimen": "4FDC", "dosis": "3 tablet", "jenis_evaluasi": null, "hasil_evaluasi": null }]`.

Output: `void`.

### RPC `tbc_restart_card`

Input: `p_program_id uuid, p_tanggal_mulai date, p_durasi_bulan int, p_alasan text`. Output: new card `uuid`.

| Error | Condition | Client behavior |
|---|---|---|
| `22023` with Indonesian message | Invalid duration, month, status, evaluation type, empty reason, date before old start | Message shown in the modal |
| `P0002` | Card not found | Message shown; list refresh suggested |
| `55000` | Restart on a card that is no longer active | "Kartu ini sudah tidak aktif..." shown |

- Backward compatible: yes for reads. Registration inserts `durasi_bulan`, so the app must deploy after the migration (PRE-001).
- Idempotency: restart locks the old row and requires it to be active, so a double submit creates at most one new card.

## 8. State Management

State owner: component state in each modal, refreshed through `onRefresh` (the page `fetchData`). No new store.

## 9. UI and UX Behavior

- Screen card: header "Bulan ke-N dari D"; intensive block (months 1 to 2) and continuation block (3 to D); each month shows its regimen and a short evaluation tag (BTA, Rontgen, Lab, Fisik). Final statuses use their own badge tone; the overdue banner only shows for overdue active cards. A restarted card carries the tag "Kartu Mulai Ulang"; a card closed by a restart shows "Ditutup untuk mulai ulang: <alasan>". Buttons: "Cetak Kartu TB", "Mulai Ulang dari Bulan 1" (active cards only), "Perbarui Kartu", all 44px high.
- Update modal (`TbcUpdateModal`): duration, current month, status (with descriptions), last sputum result, a month picker (1 to D, 44px buttons, `aria-pressed`) with regimen (creatable `Select`), dose (`Input`), evaluation type (`Select`, including "Tanpa evaluasi") and result (`Input`) of the picked month, and notes. The previous hand-built popovers (div click targets without keyboard access) are replaced by the `Select` primitive. Warning when lowering the duration would remove recorded later months. Changing the duration moves untouched default months to the new defaults (`resizeTbcMonths`), so the planned last sputum check follows the last month.
- Restart modal (`TbcRestartModal`): explanation, new start date (default today, never before the old start), duration (default the card's duration), required reason with a character counter, danger button "Tutup Kartu dan Mulai Ulang".
- Print: title "KARTU KONTROL PENGOBATAN OAT D BULAN"; columns Bulan, Fase & Regimen (dose on a second line), Jadwal Ambil Obat, Evaluasi, Status, Paraf; `@page { size: A4 portrait; margin: 10mm }`.
- Loading: buttons show "Menyimpan..." and are disabled. Errors: inline alert plus toast, values kept.
- Responsive: month stepper wraps to 4 columns on phones; modals scroll inside the dialog.

## 10. Error Handling and Observability Implementation

| Failure | Detection | User behavior | Logging |
|---|---|---|---|
| RPC error | `error` from `supabase.rpc` | Indonesian message, form stays open | `console.error` with the error object only, no patient fields |
| Missing month rows | `months` empty | Defaults shown | none |
| Active card exists at registration | pre-insert query | Message pointing to restart | none |

Sensitive data that must not be logged: patient name, No RM, diagnosis, evaluation results.

## 11. Security Implementation

- Authentication: existing Supabase Auth session.
- Authorization: route access via `permissions.ts` (unchanged); RLS on both tables.
- Input validation: client normalization (`src/lib/tbc-card.ts`) plus database CHECKs and RPC validation.
- Sensitive data: evaluation results are clinical data; stored only in the RLS-protected table.

## 12. Testing Strategy

### Unit

- `program-status.test.ts`: active and final statuses, overdue rule, finished statuses never overdue, restart pair counted once.
- `tbc-card.test.ts`: duration normalization, phase per month and per progress, month generation for 6 and 9 months with stored overrides and rows beyond the duration ignored, pick-up dates, regimen normalize, merge and resolve, save parameters, restart validation, reminder text.

### Integration / contract

- Not run: the migration and RPCs were not executed against any database in this task (no local Postgres). Manual check on staging is listed in tasks.md.

### Manual / runtime

- Staging: register, update with 9 months and RHZE, print, restart, check active count and dashboard.

## 13. Rollout and Rollback

- Feature flag: no.
- Rollout: apply the migration in the Supabase SQL Editor (staging first), then deploy the app.
- Rollback: redeploy the previous app; the schema additions are inert for it.

## 14. Local Implementation Alternatives

### Alternative A: JSON column on `tbc_programs` for months

Rejected: no per-month constraint, harder to report later, and the unique month rule could not be enforced.

### Alternative B: Client-side multi-step writes without RPC

Rejected: AGENTS.md section 9 requires an RPC for multi-table atomic writes; a half-applied restart would leave two active cards or none.

## 15. Architecture / ADR Impact Check

- System architecture still valid: yes.
- Architecture update required: no.
- ADR required: no.

## 16. Approval

- Technical owner: Developer
- Status: draft
- Approved date: pending
