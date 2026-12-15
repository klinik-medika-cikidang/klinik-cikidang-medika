---
id: F-027
title: "Kartu Kontrol TBC Fleksibel"
status: draft
owner: Developer
created: "2026-12-06"
last_updated: "2026-12-06"
last_verified_commit: unverified
priority: P2
milestone: Change Request (CR-07)
billing: "Part A (final statuses, print card initial result): fix against F-006, no charge. Part B (flexible card): CR-07, new feature."
source_of_truth_for:
  - "TBC control card duration, per-month regimen, dose and evaluation"
  - "TBC final outcome statuses and the restart flow"
related:
  - "../../product/prd.md"
  - "../F-006-program-khusus/requirements.md"
  - "../F-022-program-khusus-tampilan-aktif/requirements.md"
supersedes: null
superseded_by: null
---

# Requirements: Kartu Kontrol TBC Fleksibel

## 1. Summary

Doctors can run a TBC control card for 6 to 9 months, record the regimen, dose and evaluation of each month, and restart a failed treatment from month 1 while the old card stays in the history. The card also offers every final outcome that F-006 promised, and the printed TB 01 card no longer claims an initial sputum result that was never recorded.

## 2. Problem

Current behavior:

- The card is fixed at 6 months: 2 intensive months on 4FDC and 4 continuation months on 2FDC (`TbcControlCard.tsx`, `TbTreatmentCardPrint.tsx`).
- Evaluation is always sputum (BTA) in months 2, 5 and 6.
- There is no way to restart treatment; the only path is registering a second card by hand, which leaves two active cards for one patient.
- The status menu offers 4 values. F-006 FR-001.5 requires `Gagal`, `Mangkir (Drop-out)` and `Meninggal` as well.
- The print card prints "Awal Pengobatan: Positif" for every patient, although no initial result is stored.

Client message (CR-07, summarized): the control card can be repeated when treatment has problems, starting again at month 1; treatment can run up to 9 months; therapy is not always FDC, it can be RHZE, and the dose must be written; the drug pick-up schedule is fine; evaluation is not always sputum, it can be X-ray, a lab test or a physical examination; status and paraf are fine.

Expected outcome:

- One card per treatment episode, with its own duration, per-month regimen, dose and evaluation, and a linked history of restarts.

## 3. Goals

- G-001: The doctor sets the treatment duration per patient (6, 7, 8 or 9 months).
- G-002: Each month carries a regimen, a dose typed by the doctor, an evaluation type and an evaluation result.
- G-003: A failed treatment can restart at month 1 in one atomic step, without counting the patient twice.
- G-004: All final outcomes from F-006 FR-001.5 are available and leave the active list.
- G-005: The TB 01 print card shows 6 to 9 rows from the stored data and fits one A4 page.

## 4. Non-Goals

- NG-001: The system never calculates or suggests a dose. Dose is free text from the doctor.
- NG-002: No change to the status and paraf columns of the print card or to how "Sudah"/"Belum" is derived.
- NG-003: No change to the drug pick-up schedule computation, other than extending it to the chosen duration.
- NG-004: No integration with SITB or the BPJS P-Care API.
- NG-005: No backfill of evaluation results for existing cards.

## 5. Actors

### ACTOR-001 — Dokter / admin klinik (`owner`, `dokter_admin`)

Both roles can open `/program-khusus` today (`src/lib/auth/permissions.ts`) and can register, update, restart and print TBC cards. No role change.

## 6. Preconditions

- PRE-001: Migration `20261206_f027_tbc_flexible_card.sql` is applied before the app version that reads `durasi_bulan` and `tbc_program_months` is deployed.
- PRE-002: The patient exists in `patients`.

## 7. Functional Requirements

### Part A: fixes against F-006

### FR-001 — Final treatment outcomes

The system shall offer these statuses with a short description: `Dalam Pengobatan`, `Mangkir`, `Sembuh`, `Pengobatan Lengkap`, `Gagal`, `Putus Berobat` (shown as "Putus Berobat (Drop-out)"), `Meninggal`, `Pindah Berobat` (shown as "Pindah Berobat (Faskes Lain)") and `Ditutup` (shown as "Kartu Ditutup (Alasan Lain)"). The last two were added on 2026-12-15 from client feedback, see FR-009.

Acceptance criteria:

- AC-001.1: Given an active card, when the doctor opens the update form, then all 7 statuses are listed, each with a description.
- AC-001.2: Given a card set to `Gagal`, `Putus Berobat` or `Meninggal`, when Program Khusus loads in the "Pasien Aktif" view, then the card is not listed and is not counted as active or mangkir, on Program Khusus and on the dashboard.
- AC-001.3: Given the "Semua Riwayat" view, when the "Status Akhir" filter is chosen, then cards with any of the 5 final statuses are listed.
- AC-001.4: Given a card with a final status, then its badge uses a colour that is not the active or mangkir colour, and `Meninggal`, `Gagal` and `Putus Berobat` never show the success icon.

### FR-002 — Neutral initial evaluation on the print card

The system shall not print a fixed initial sputum result.

Acceptance criteria:

- AC-002.1: Given any card, when the TB 01 card is printed and month 1 has no evaluation recorded, then the evaluation cell of month 1 reads "Awal pengobatan" in neutral text.

### Part B: CR-07

### FR-003 — Treatment duration per patient

The system shall let the doctor choose 6, 7, 8 or 9 months when registering and when updating a card. The default is 6.

Acceptance criteria:

- AC-003.1: Given a new registration, when no duration is changed, then the card is saved with 6 months.
- AC-003.2: Given a card with 9 months, then the screen card, the update form, the print card and the WhatsApp reminder all use 9 months.
- AC-003.3: Given a card at month 8 of 9, when the doctor lowers the duration to 7, then the current month is clamped to 7 and the form warns that data recorded for later months will be removed on save.
- AC-003.4: Given a card, then months 1 and 2 are the intensive phase and months 3 to the chosen duration are the continuation phase. When the current month equals the duration, the stored phase is `Selesai`.

### FR-004 — Regimen and dose per month

The system shall store, per month, a regimen and a dose.

Acceptance criteria:

- AC-004.1: Given a month, when the doctor opens the regimen list, then 4FDC, 2FDC, RHZE, RHZ and RH are offered, plus regimens already used on the same card, and a new regimen can be typed and added.
- AC-004.2: Given a typed regimen that matches an existing option ignoring case and spacing, then the existing spelling is saved.
- AC-004.3: Given a month without a stored row, then the regimen defaults to 4FDC in months 1 and 2 and to 2FDC afterwards, so existing cards look unchanged.
- AC-004.4: Given a dose, then it is saved exactly as typed after trimming and collapsing spaces, capped at its length limit. No dose is computed.

### FR-005 — Evaluation per month

The system shall store, per month, an evaluation type (`Dahak BTA`, `Rontgen`, `Lab`, `Pemeriksaan Fisik`, or none) and a free-text result.

Acceptance criteria:

- AC-005.1: Given a new card, then months 2, 5 and the last month are pre-planned as `Dahak BTA` with no result, matching the previous fixed schedule. The doctor can change or clear each.
- AC-005.2: Given an evaluation with a result, then the print card shows "type: result". Given a planned evaluation without a result, it shows the type with "belum ada hasil".
- AC-005.3: The print column header reads "Evaluasi".
- AC-005.4: The last sputum result (`hasil_dahak_akhir`) keeps being editable and shown on the screen card and the print card.

### FR-006 — Restart from month 1

The system shall let the doctor restart an active card.

Acceptance criteria:

- AC-006.1: Given an active card (`Dalam Pengobatan` or `Mangkir`), when the doctor confirms "Mulai Ulang dari Bulan 1" with a reason and a new start date, then in one transaction the old card is set to `Gagal` with the reason stored, and a new card starts at month 1 with the same patient, case type and OAT category, the chosen duration, and a link to the old card.
- AC-006.2: Given the reason is empty or the new start date is before the old start date, then nothing is saved and an Indonesian message explains why.
- AC-006.3: Given the restart succeeded, then the "Pasien Aktif" view and the dashboard count the patient once, and the old card is visible under "Semua Riwayat" with its reason.
- AC-006.4: Given the card is no longer active (changed elsewhere), when the restart is submitted, then the database refuses it and the message says the card is no longer active.

### FR-007 — One active card per patient at registration

The system shall refuse a new registration for a patient who already has an active card and point the user to the restart action.

Acceptance criteria:

- AC-007.1: Given a patient with an active card, when a new card is registered, then nothing is saved and the message names the restart action.

### FR-008 — Print card layout

Acceptance criteria:

- AC-008.1: Given a card of 6 to 9 months, then the print card renders one row per month from the stored data and fits one A4 portrait page.
- AC-008.2: The status ("Sudah"/"Belum") and paraf columns behave as before.

### FR-009 — Close a card for a transfer or another reason (client feedback 2026-12-15)

Client message: "Kurang RHZ", "pasien berobat di tempat lain (puskesmas)", "close jika pindah ke pkm lain, atau alasan lain".

The system shall offer RHZ as a suggested regimen, and two closing statuses: `Pindah Berobat` with an optional follow-up facility note, and `Ditutup` with a required reason. The note is stored in `tbc_programs.alasan_tutup` (max 500 characters), shown on the card and on the print card, and cleared when the card returns to a non-closing status.

Acceptance criteria:

- AC-009.1: Given the regimen list, then RHZ is offered between RHZE and RH.
- AC-009.2: Given `Ditutup` with a blank reason, when the card is saved, then the form and `tbc_save_card` reject it with "Alasan penutupan kartu wajib diisi."
- AC-009.3: Given a card saved as `Pindah Berobat` or `Ditutup`, then it leaves "Pasien Aktif", is not counted as mangkir, and shows its status and note in "Semua Riwayat" and on the print card.

## 8. Business Rules

- BR-001: `Mangkir` is an active state: the patient missed a control but can return. `Putus Berobat` is the final drop-out outcome. F-006 FR-001.5 names it "Mangkir (Drop-out)"; the stored value differs on purpose so that F-022 does not count a drop-out as active (see design.md section 1).
- BR-002: Active statuses: `Dalam Pengobatan`, `Mangkir`. Final statuses: `Sembuh`, `Pengobatan Lengkap`, `Gagal`, `Putus Berobat`, `Meninggal`, `Pindah Berobat`, `Ditutup`.
- BR-003: A card is overdue (mangkir) when its status is `Mangkir`, or its status is `Dalam Pengobatan` and more calendar months have passed since the start than the current month number. Final statuses are never overdue.
- BR-004: Drug pick-up date of month N = start date plus N - 1 calendar months.
- BR-005: A restarted card closes as `Gagal`, the only outcome that matches "treatment had problems, start again".

## 9. Validation Rules

| ID | Input | Rule | Error behavior |
|---|---|---|---|
| VAL-001 | Durasi | One of 6, 7, 8, 9 | Database rejects; form only offers valid values |
| VAL-002 | Bulan ke | 1 to durasi | Form clamps; database rejects |
| VAL-003 | Regimen | Not empty after trim, max 60 characters | Empty falls back to the phase default |
| VAL-004 | Dosis | Max 120 characters, optional | Capped in the form |
| VAL-005 | Hasil evaluasi | Max 200 characters, optional | Capped in the form |
| VAL-006 | Alasan mulai ulang | Required, max 500 characters | "Alasan mulai ulang wajib diisi." |
| VAL-007 | Tanggal mulai baru | Required, not before the old start date | "Tanggal mulai baru tidak boleh sebelum tanggal mulai kartu lama." |
| VAL-008 | Status | One of the 7 statuses | Database rejects |

## 10. States and Transitions

| State | Meaning | Allowed transitions |
|---|---|---|
| `Dalam Pengobatan` | Under treatment | any status; restart (closes as `Gagal`) |
| `Mangkir` | Missed control, still reachable | any status; restart |
| `Sembuh`, `Pengobatan Lengkap`, `Gagal`, `Putus Berobat`, `Meninggal`, `Pindah Berobat`, `Ditutup` | Final outcome | status can still be corrected in the update form (unchanged F-006 behavior); restart not offered |

## 11. Error and Empty States

- ERR-001: When a save or restart fails, the form stays open, shows the Indonesian message and keeps the typed values.
- ERR-002: When a card has no month rows (registered before the migration ran, or not yet saved), the defaults of FR-004.3 and FR-005.1 are shown.
- ERR-003: When Program Khusus fails to load, the existing error banner is shown.

## 12. Non-Functional Requirements

- NFR-SEC-001: The new table has RLS enabled with the same policy as `tbc_programs`. The RPCs run as the caller (security invoker), so RLS applies.
- NFR-REL-001: Restart and save are each one database transaction.
- NFR-A11Y-001: Form controls use the `src/components/ui` primitives, have labels, keyboard access and 44px targets.
- NFR-RESP-001: Screen card and forms work at 360, 768 and 1024px without horizontal page scroll.
- NFR-PRIV-001: No patient data in logs, tests, docs or commits.

## 13. Dependencies

- DEP-001: F-006 (TBC register), F-022 (active definition), F-015 (creatable Select pattern).

## 14. Assumptions

- ASM-001: Months 1 and 2 are always the intensive phase, whatever the duration. The client did not ask for a longer intensive phase.
- ASM-002: "Bisa diulang" means a new card linked to the old one, not erasing the old months.

## 15. Open Questions

| ID | Question | Owner | Blocking? | Resolution |
|---|---|---|---|---|
| OQ-001 | Should a restarted card get a different case type (for example `Kambuh`)? | dr. Ovan | No | Same type kept for now (client did not ask); a type picker in the restart form is a post-MVP option |
| OQ-002 | Intensive phase longer than 2 months for some regimens? | dr. Ovan | No | Out of scope; fixed at 2 months |

## 16. Approval

- Product owner: dr. Ovan / dr. Neneng (via intermediary)
- Status: draft
- Approved date: pending
- Notes: Part A is a fix against F-006 and carries no charge.
