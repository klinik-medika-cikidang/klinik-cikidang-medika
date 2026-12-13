---
id: F-025
title: "Batalkan Pembayaran"
status: draft
owner: Developer
created: "2026-12-06"
last_updated: "2026-12-06"
last_verified_commit: unverified
priority: P1
milestone: Change Request
billing: new feature (charged, client CR-05)
source_of_truth_for:
  - "Payment cancellation behavior on Loket & Kasir"
related:
  - "../../product/prd.md"
  - "../F-014-batal-antrean-pasien/requirements.md"
  - "../F-016-pasien-umum-bebas-biaya/requirements.md"
  - "../F-019-perbaikan-konsistensi-dashboard-kasir/requirements.md"
  - "../F-021-pencatatan-tanggal-bayar/requirements.md"
  - "../F-023-saldo-awal-laci-kasir/requirements.md"
supersedes: null
superseded_by: null
---

# Requirements: F-025 Batalkan Pembayaran

## 1. Summary

The owner can cancel a payment that the cashier already recorded for a visit (Lunas, or a partly paid Piutang). The visit and the patient stay. The visit goes back to the cashier queue, and staff then choose one of the existing paths: take the payment again with another method, make the visit free with Free 100% (F-016), or cancel the queue with Batal Antrean (F-014). The money that was cancelled leaves the cash books on the day of the cancellation, so reconciliations of earlier days do not change.

## 2. Problem

Current behavior:

- A payment recorded with the wrong method (for example Tunai when the patient transferred) cannot be corrected. The cashier panel refuses "Belum Bayar" for a visit that already received money (F-021 DEC-021-4).
- Batal Antrean is refused for a visit that already received money (`requiresFullPayoff`), because cancelling it would erase money that was counted in the drawer on the day it was received.
- The only workaround is a manual cash book entry, which leaves the visit, the receipt, and the reports out of step.

Expected outcome:

- The owner cancels the payment with a reason. The system records what was cancelled, who cancelled it, and when.
- The visit returns to "Menunggu Kasir" (Siap Bayar) and can be paid again, made free, or cancelled.
- Dashboard, Laporan, and Buku Kas agree on the money for every day, including the day of the cancellation.

## 3. Goals

- G-001: A wrongly recorded payment can be corrected without deleting any data.
- G-002: Cash books stay correct per day: the original payment day keeps its figures, the cancellation day shows the reduction.
- G-003: Only the `owner` role can cancel a payment, enforced in the database.

## 4. Non-Goals

- NG-001: Partial cancellation (cancelling only part of a payment, or only the payoff of a Piutang). The whole money received for the visit is cancelled.
- NG-002: Refund bookkeeping (cash returned to the patient as a separate expense). The cancellation itself reduces cash on the cancellation day.
- NG-003: Undoing a cancellation. A cancelled payment is taken again through the normal cashier flow.
- NG-004: Cancelling a visit that received no money (Ditanggung BPJS, Free 100%, open Piutang with nothing paid). Those visits already have Batal Antrean or the cashier panel.
- NG-005: A search for paid visits of earlier days on Loket & Kasir. The action is offered on the paid visits the Loket list already shows (see ASM-002).
- NG-006: Renumbering receipts.

## 5. Actors

### ACTOR-001 — Owner (`owner`)

dr. Ovan or dr. Neneng. The only role that may cancel a payment (client decision, WhatsApp 6 Dec 2026).

### ACTOR-002 — Dokter / Admin (`dokter_admin`)

Runs the daily cashier flow. Must not see or execute "Batalkan Pembayaran". After the owner cancels, this role continues the cashier flow (pay again, Free 100%, or Batal Antrean).

## 6. Preconditions

- PRE-001: The migration `20261206_f025_payment_cancellation.sql` is applied before the code is deployed, because Dashboard, Laporan, Buku Kas, and Loket read the new table.
- PRE-002: Each owner account carries `app_metadata.role = 'owner'` in Supabase Auth (set once by id after the migration, design section 13; never copied from the user-editable `user_metadata`).

## 7. Functional Requirements

### FR-001 — Batalkan Pembayaran action (Owner)

- **REQ-025-01.1**: WHILE the signed-in role is `owner`, WHEN a visit listed on Loket & Kasir has `status_pembayaran` Lunas or Piutang AND has received money (more than Rp 0), the system SHALL show a "Batalkan Pembayaran" action for that visit.
- **REQ-025-01.2**: WHILE the signed-in role is `dokter_admin`, the system SHALL NOT show the "Batalkan Pembayaran" action.
- **REQ-025-01.3**: WHEN the owner opens the action, the system SHALL show the patient, every amount that will be cancelled with its payment date and method, the total, and the date the reduction will be booked (today, WIB).
- **REQ-025-01.4**: The system SHALL require a reason of 5 to 500 characters before the cancellation can be confirmed.

Acceptance criteria:

- AC-001.1: Given an owner and a Lunas visit paid Rp 50.000 Tunai today, when the owner opens the action, then the modal lists "Tunai, Rp 50.000" with today's date and the total Rp 50.000.
- AC-001.2: Given a `dokter_admin`, when the Loket list shows the same visit, then no "Batalkan Pembayaran" control is rendered.
- AC-001.3: Given an empty reason or fewer than 5 characters, when the owner confirms, then the modal shows "Alasan pembatalan wajib diisi, minimal 5 karakter." and nothing is saved.

### FR-002 — Cancelling the payment

- **REQ-025-02.1**: WHEN the owner confirms, the system SHALL in one database transaction: (a) record a payment cancellation row with the visit, the cancelled amounts per original payment date and method, the reason, the user, the timestamp, and the WIB cancellation date; (b) set the visit to `status_pembayaran = 'Menunggu Kasir'`, `payment_state = 'Menunggu Pembayaran'`, and clear `jenis_pembayaran`, `piutang_nominal`, `piutang_note`, `tanggal_bayar`, `tanggal_pelunasan`, `nominal_pelunasan`, and `metode_pelunasan`.
- **REQ-025-02.2**: The system SHALL NOT delete the visit, the patient, or any related record. Bill columns (`biaya_periksa`, `pendapatan_lain`, `keterangan_pendapatan`) SHALL stay as they were.
- **REQ-025-02.3**: The cancellation date SHALL be the server's current date in Asia/Jakarta, not a date sent by the browser.
- **REQ-025-02.4**: IF the visit changed after the modal opened (status or received amount differs), THEN the system SHALL reject the cancellation with "Data pembayaran kunjungan ini baru saja berubah. Muat ulang antrean lalu coba lagi." and SHALL save nothing.
- **REQ-025-02.5**: IF the caller is not an owner, THEN the database SHALL reject the cancellation with "Hanya pemilik klinik yang dapat membatalkan pembayaran." regardless of what the browser shows.
- **REQ-025-02.6**: Payment cancellation rows SHALL be append-only for every client role: no update and no delete through the API.

Acceptance criteria:

- AC-002.1: Given a confirmed cancellation, when the Loket list reloads, then the visit shows "Siap Bayar" with a "Pembayaran dibatalkan" badge, and the cashier panel can settle it as a first payment.
- AC-002.2: Given a `dokter_admin` session calling the RPC directly, when it runs, then it fails with SQLSTATE `42501` and no row changes.
- AC-002.3: Given two owners cancelling the same payment at once, when the second confirm runs, then it fails with the stale message.

### FR-003 — Follow-up paths after cancelling

- **REQ-025-03.1**: AFTER a cancellation, the visit SHALL be settled by the existing cashier flow as a first payment on the day it is paid, with any method (F-021 rules apply unchanged).
- **REQ-025-03.2**: AFTER a cancellation, the existing Free 100% action (F-016) SHALL be available for an UMUM visit.
- **REQ-025-03.3**: AFTER a cancellation, the existing Batal Antrean action (F-014) SHALL be available, because the visit no longer holds received money.
- **REQ-025-03.4**: WHEN Batal Antrean is refused because a visit holds received money, the message SHALL tell the owner to cancel the payment first, and SHALL tell `dokter_admin` to ask the owner.

### FR-004 — Cash rules

- **REQ-025-04.1**: Each cancelled amount SHALL count as received on its original payment date with its original method, and SHALL count as a reduction of the same amount and method on the cancellation date.
- **REQ-025-04.2**: A Tunai amount cancelled SHALL reduce "Tunai Masuk Laci" in Buku Kas on the cancellation date. A Transfer amount SHALL reduce transfer income on the cancellation date and SHALL NOT touch the drawer (REQ-019-03.4).
- **REQ-025-04.3**: WHEN the payment is cancelled on the day it was received, the net for that day and method SHALL be zero.
- **REQ-025-04.4**: Figures of days before the cancellation date SHALL NOT change because of the cancellation (Buku Kas per date, Saldo Awal carry of F-023, Dashboard, Laporan).
- **REQ-025-04.5**: Dashboard "Pendapatan Kasir", tunai and transfer splits, finance trend, and drawer estimate; Laporan "Akumulasi Billing Kasir" and the Excel "Penerimaan Kasir" sheet; Buku Kas month and per-date drawer; and the Loket "Penerimaan Kasir" card SHALL all include the cancellation rule above, so they agree for the same range.
- **REQ-025-04.6**: The Excel "Penerimaan Kasir" sheet SHALL list a cancellation as a negative row on the cancellation date with the note "Pembatalan pembayaran", next to the original positive row on its payment date.
- **REQ-025-04.7**: Visit counts, morbidity, and program registers SHALL NOT change because of a payment cancellation.

### FR-005 — Kuitansi

- **REQ-025-05.1**: The Kuitansi action SHALL NOT be offered for a visit whose payment was cancelled until it is paid again.
- **REQ-025-05.2**: IF the receipt view is opened for a visit that is not settled, THEN it SHALL NOT print "STATUS: LUNAS"; it SHALL print "STATUS: BELUM LUNAS".
- **REQ-025-05.3**: The cancellation modal SHALL state that a receipt already printed for the cancelled payment is no longer valid.

## 8. Business Rules

- BR-001: Only `owner` may cancel a payment. The database decides, using `app_metadata.role` in Supabase Auth, which users cannot edit themselves.
- BR-002: A cancellation always covers all money received for the visit at that moment (first payment and payoff together).
- BR-003: Cancelled money is reversed on the cancellation date, never on the original date.
- BR-004: Nothing is deleted. The cancellation row is the audit record.

## 9. Validation Rules

| ID | Input | Rule | Error behavior |
|---|---|---|---|
| VAL-001 | Alasan | Trimmed length 5 to 500 | "Alasan pembatalan wajib diisi, minimal 5 karakter." / "Alasan pembatalan maksimal 500 karakter." |
| VAL-002 | Visit status | Lunas or Piutang with received money above Rp 0 | "Kunjungan ini tidak memiliki pembayaran yang bisa dibatalkan." |
| VAL-003 | Received amount | Equals the amount shown in the modal | Stale message (REQ-025-02.4) |
| VAL-004 | Role | `app_metadata.role = 'owner'` | "Hanya pemilik klinik yang dapat membatalkan pembayaran." |

## 10. States and Transitions

| State | Meaning | Allowed transitions by this feature |
|---|---|---|
| `Lunas` (money received) | Paid in full | `Menunggu Kasir` via Batalkan Pembayaran |
| `Piutang` (money received) | Partly paid | `Menunggu Kasir` via Batalkan Pembayaran |
| `Menunggu Kasir` after cancel | Waiting for the cashier again | `Lunas` / `Piutang` (cashier), `Lunas` free (F-016), `Batal` (F-014) |

Any other source state is rejected (VAL-002).

## 11. Error and Empty States

- ERR-001: When the RPC fails, the modal stays open and shows the Indonesian message mapped from the error code; the visit is not changed.
- ERR-002: When the cancellation rows cannot be loaded on Dashboard, Laporan, or Buku Kas, the page shows its load error instead of a figure without cancellations. On Loket the queue stays usable and a warning says the "Penerimaan Kasir" card is incomplete, as for the existing cash query there.
- ERR-003: When the network fails during confirm, the owner can retry; the stale check prevents a double cancellation.

## 12. Non-Functional Requirements

- NFR-SEC-001: The RPC is `SECURITY DEFINER` with an explicit owner check and an empty `search_path`; `anon` cannot execute it.
- NFR-SEC-002: No patient data is logged by the new code.
- NFR-REL-001: The cancellation row and the visit reset are written atomically.
- NFR-A11Y-001: The modal and the action are reachable by keyboard with visible focus, touch targets at least 44x44px, WCAG AA contrast.
- NFR-RESP-001: The action and the modal work without horizontal page scroll at 360px, 768px, and 1024px+.

## 13. Non-Regression Invariants

1. **INV-025-1**: With no cancellation rows, every cash figure SHALL equal its value before this change.
2. **INV-025-2**: The migration SHALL be additive (one table, one nullable visit column, two functions) and SHALL NOT edit applied migrations.
3. **INV-025-3**: F-021 settle rules (DEC-021-2 to DEC-021-4) SHALL apply unchanged to a visit whose payment was cancelled; it is settled as a first payment.

## 14. Dependencies

- DEP-001: F-021 payment date columns and `getVisitCashEvents`.
- DEP-002: F-023 drawer opening carry (`loadDrawerOpening`).
- DEP-003: F-014 Batal Antrean and F-016 Free 100% for the follow-up paths.

## 15. Assumptions

- ASM-001: The clinic has two owner accounts whose `user_metadata.role` is `owner` today; the migration copies that to `app_metadata.role`.
- ASM-002: Loket & Kasir lists today's examinations, carried-over unpaid or Piutang visits, and (added here) visits that received money today. A Lunas visit paid on an earlier day is not listed and cannot be cancelled from the screen in this version.

## 16. Open Questions

| ID | Question | Owner | Blocking? | Resolution |
|---|---|---|---|---|
| OQ-001 | Should the owner be able to find and cancel a Lunas payment from an earlier day (for example from Laporan)? | Client | No | Pending; post-MVP option |
| OQ-002 | Should direct updates of `visits` by `dokter_admin` be restricted in RLS? Today every client can update any visit (init policy), which is outside this feature. | Developer / Client | No | Pending; recorded as R-025-1 in design.md |

## 17. Approval

- Product owner: Pemilik Klinik (CR-05)
- Status: scope approved by the client; spec draft awaiting developer review
- Approved date: 2026-12-06 (owner-only rule)
- Notes: Billing per client estimate.
