---
id: F-027-TASKS
feature: F-027
status: draft
owner: Developer
last_updated: "2026-12-06"
last_verified_commit: unverified
related:
  - "requirements.md"
  - "design.md"
---

# Tasks: Kartu Kontrol TBC Fleksibel

## Execution Rules

1. One task at a time, Part A before Part B (Part A is its own commit).
2. No migration is applied and no SQL is run against any database from this task.
3. Evidence is recorded before a task is checked.

## Status Legend

- `[ ]` Not started
- `[-]` In progress
- `[x]` Complete
- `[!]` Blocked

## Dependency Map

```text
TASK-001 -> TASK-002 (commit 1)
TASK-003 -> TASK-004 -> TASK-005 -> TASK-006 -> TASK-007 -> TASK-008 (commit 2)
TASK-009 (manual, after migration on staging)
```

## Tasks

### [x] TASK-001 — Final statuses and shared status rules

Requirement references: FR-001, BR-001 to BR-003.

Design references: sections 1 (naming decision), 4.

Expected file scope: `src/types/database.ts`, `src/constants/clinic.ts`, `src/lib/program-status.ts`, `src/lib/program-status.test.ts`, `src/components/program-khusus/TbcControlCard.tsx`, `src/app/program-khusus/page.tsx`, `src/app/page.tsx`.

Steps:

1. Tests first for `isActiveTbc`, `isFinishedTbc`, `isMangkirTbc`.
2. `TbcStatus` type and `TBC_STATUS_OPTIONS` with descriptions; badge tones per status.
3. Page "Status Akhir" filter, "Mangkir" filter and counts, dashboard count use the helpers.

Verification: `npm test`, `npx tsc --noEmit`.

Evidence: 2026-12-06, `npm test` 241 passed (16 files); `npx tsc --noEmit` clean. New tests in `src/lib/program-status.test.ts` cover the 7 statuses, finished vs active, overdue rule and the restart pair.

### [x] TASK-002 — Neutral initial evaluation on the print card

Requirement references: FR-002.

Expected file scope: `src/components/program-khusus/TbTreatmentCardPrint.tsx`.

Evidence: month 1 reads "Awal pengobatan" in neutral text; the final status uses its UI label. Visual check pending on staging (TASK-009).

### [x] TASK-003 — Migration

Requirement references: FR-003 to FR-006, NFR-SEC-001, NFR-REL-001.

Design references: sections 5, 6, 7.

Expected file scope: `supabase/migrations/20261206_f027_tbc_flexible_card.sql`.

Constraints: idempotent, additive, no result backfill, not applied from this task.

Evidence: file written; idempotent (`IF NOT EXISTS`, `DROP ... IF EXISTS`, `ON CONFLICT DO NOTHING`). Not executed against any database (no local Postgres in this environment); the SQL check is part of TASK-009.

### [x] TASK-004 — Types, constants and `src/lib/tbc-card.ts` with tests

Requirement references: FR-003, FR-004, FR-005, FR-006 validation, BR-004.

Evidence: `src/lib/tbc-card.test.ts` 31 tests (duration, phases, month generation for 6 and 9 months, stored overrides, resize, pick-up dates, regimen normalize/merge/resolve, display text, save parameters, restart validation, reminder text), all passing.

### [x] TASK-005 — Update and restart modals, screen card

Requirement references: FR-003 to FR-006, NFR-A11Y-001, NFR-RESP-001.

Expected file scope: `TbcControlCard.tsx`, `TbcUpdateModal.tsx`, `TbcRestartModal.tsx`.

Evidence: `npx tsc --noEmit` clean; build passes. Viewport check at 360/768/1024px not run here (needs a signed-in session with data); listed in TASK-009.

### [x] TASK-006 — Registration duration and active-card guard

Requirement references: FR-003 AC-003.1, FR-007.

Expected file scope: `NewTbcModal.tsx`.

Evidence: duration `Select` (default 6) and pre-insert active-card query; typecheck and build pass.

### [x] TASK-007 — Print card from data

Requirement references: FR-005 AC-005.2/AC-005.3, FR-008.

Expected file scope: `TbTreatmentCardPrint.tsx`.

Evidence: rows from `buildTbcMonths`, header "Evaluasi", `pageStyle` A4 portrait 10mm. One-page fit not printed here; listed in TASK-009.

### [x] TASK-008 — Page load and verification

Requirement references: AC-003.2, AC-006.3.

Expected file scope: `src/app/program-khusus/page.tsx`.

Verification commands:

```bash
npm test
npx tsc --noEmit
NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder npm run build
```

Evidence (2026-12-06): `npm test` 272 passed (17 files); `npx tsc --noEmit` clean; `npm run build` with placeholder public env compiled and generated 12 routes.

### [ ] TASK-009 — Staging verification (manual, owner)

1. Apply the migration in the staging SQL Editor; check that every existing card has `durasi_bulan = 6` and 6 month rows with empty `hasil_evaluasi`.
2. With a fictitious patient: register 9 months; set month 1 regimen RHZE with a dose; set month 3 evaluation Rontgen with a result; print and check one A4 page with 9 rows.
3. Restart with a reason: old card `Gagal` with reason under "Semua Riwayat", new card month 1, patient counted once in "Pasien Aktif" and on the dashboard.
4. Try a second registration for the same patient: refused.
5. Check 360, 768, 1024px: no horizontal page scroll, 44px targets.
6. Delete the fictitious rows.

## Deferred Work

- Database-level "one active card per patient" index, after checking production data for duplicates.
- Case type picker in the restart form (OQ-001).

## Blockers

| ID | Description | Owner | Affected tasks | Canonical artifact to resolve | Resolution |
|---|---|---|---|---|---|
| BLK-001 | Migration must be applied before deploy | Owner | TASK-009 | design.md section 13 | Pending |
