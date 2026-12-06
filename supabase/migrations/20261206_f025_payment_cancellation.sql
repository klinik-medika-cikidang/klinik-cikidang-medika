-- Migration: 20261206_f025_payment_cancellation.sql
-- Feature: F-025 Batalkan Pembayaran (client CR-05)
-- Additive only: one append-only table, one nullable column on visits, two functions,
-- and a one-time copy of the owner role into app_metadata. No applied migration is edited
-- and no visit or cash_flows row is changed by this file.
--
-- Cash rule (REQ-025-04.1): each cancelled amount stays on its original payment date and
-- method and is reversed on tanggal_batal with the same method. The app derives both
-- events from the row, so days before the cancellation keep their figures.

CREATE TABLE IF NOT EXISTS public.payment_cancellations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- RESTRICT keeps the audit row even if someone tries to delete the visit.
  visit_id UUID NOT NULL REFERENCES public.visits(id) ON DELETE RESTRICT,
  tanggal_batal DATE NOT NULL,
  dibatalkan_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
  dibatalkan_oleh UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  -- Name at the time of cancelling, so the audit still reads after an account change.
  dibatalkan_oleh_nama TEXT,
  alasan TEXT NOT NULL CHECK (char_length(btrim(alasan)) BETWEEN 5 AND 500),
  status_asal VARCHAR(20) NOT NULL CHECK (status_asal IN ('Lunas', 'Piutang')),
  jenis_pasien VARCHAR(20),
  total_tagihan NUMERIC(15,2) NOT NULL CHECK (total_tagihan >= 0),
  piutang_asal NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (piutang_asal >= 0),
  tanggal_bayar DATE NOT NULL,
  metode_bayar VARCHAR(10) NOT NULL CHECK (metode_bayar IN ('Tunai', 'TF')),
  nominal_bayar NUMERIC(15,2) NOT NULL CHECK (nominal_bayar >= 0),
  tanggal_pelunasan DATE,
  metode_pelunasan VARCHAR(10) CHECK (metode_pelunasan IS NULL OR metode_pelunasan IN ('Tunai', 'TF')),
  nominal_pelunasan NUMERIC(15,2) CHECK (nominal_pelunasan IS NULL OR nominal_pelunasan > 0),
  total_dibatalkan NUMERIC(15,2) NOT NULL CHECK (total_dibatalkan > 0),
  CONSTRAINT chk_payment_cancellations_payoff_complete CHECK (
    (tanggal_pelunasan IS NULL AND metode_pelunasan IS NULL AND nominal_pelunasan IS NULL)
    OR (tanggal_pelunasan IS NOT NULL AND metode_pelunasan IS NOT NULL AND nominal_pelunasan IS NOT NULL)
  ),
  CONSTRAINT chk_payment_cancellations_total CHECK (
    total_dibatalkan = nominal_bayar + COALESCE(nominal_pelunasan, 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_payment_cancellations_visit_id ON public.payment_cancellations(visit_id);
CREATE INDEX IF NOT EXISTS idx_payment_cancellations_tanggal_batal ON public.payment_cancellations(tanggal_batal);
CREATE INDEX IF NOT EXISTS idx_payment_cancellations_tanggal_bayar ON public.payment_cancellations(tanggal_bayar);
CREATE INDEX IF NOT EXISTS idx_payment_cancellations_tanggal_pelunasan
  ON public.payment_cancellations(tanggal_pelunasan)
  WHERE tanggal_pelunasan IS NOT NULL;

-- Last time a payment of the visit was cancelled; drives the "Pembayaran dibatalkan" badge.
ALTER TABLE public.visits ADD COLUMN IF NOT EXISTS pembayaran_dibatalkan_pada TIMESTAMPTZ;

-- Append-only for every client role: staff may read (cash figures need the rows), and the
-- only writer is cancel_visit_payment below, which runs as the table owner.
ALTER TABLE public.payment_cancellations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.payment_cancellations FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.payment_cancellations FROM authenticated;
GRANT SELECT ON public.payment_cancellations TO authenticated;

DROP POLICY IF EXISTS "Baca terautentikasi - payment_cancellations" ON public.payment_cancellations;
CREATE POLICY "Baca terautentikasi - payment_cancellations"
  ON public.payment_cancellations FOR SELECT
  TO authenticated
  USING (true);

-- Owner check read from auth.users, not from the JWT or user_metadata: user_metadata can be
-- changed by the signed-in user, app_metadata only by the service role or SQL.
CREATE OR REPLACE FUNCTION public.is_clinic_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT lower(u.raw_app_meta_data ->> 'role') = 'owner' FROM auth.users u WHERE u.id = auth.uid()),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.is_clinic_owner() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_clinic_owner() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_clinic_owner() TO authenticated;

-- Cancels all money received for one visit (REQ-025-02.1). The amounts mirror
-- getVisitCashEvents in src/lib/cash-date.ts; p_expected_total is the total the owner saw,
-- so a drift between the two, or a payment made in between, is rejected instead of booked.
CREATE OR REPLACE FUNCTION public.cancel_visit_payment(
  p_visit_id UUID,
  p_alasan TEXT,
  p_expected_total NUMERIC
)
RETURNS public.payment_cancellations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_alasan TEXT := btrim(COALESCE(p_alasan, ''));
  v_visit public.visits%ROWTYPE;
  v_status TEXT;
  v_total NUMERIC(15,2);
  v_outstanding NUMERIC(15,2);
  v_received NUMERIC(15,2);
  v_later NUMERIC(15,2);
  v_first_method TEXT;
  v_payoff_method TEXT;
  v_actor_name TEXT;
  v_row public.payment_cancellations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesi login tidak ditemukan. Silakan masuk ulang.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_clinic_owner() THEN
    RAISE EXCEPTION 'Hanya pemilik klinik yang dapat membatalkan pembayaran.' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_alasan) < 5 THEN
    RAISE EXCEPTION 'Alasan pembatalan wajib diisi, minimal 5 karakter.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_alasan) > 500 THEN
    RAISE EXCEPTION 'Alasan pembatalan maksimal 500 karakter.' USING ERRCODE = '22023';
  END IF;

  -- The row lock serialises this with a cashier settle or a second cancel of the same visit.
  SELECT * INTO v_visit FROM public.visits WHERE id = p_visit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kunjungan tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  v_status := btrim(COALESCE(v_visit.status_pembayaran, ''));
  IF v_status NOT IN ('Lunas', 'Piutang') THEN
    RAISE EXCEPTION 'Kunjungan ini tidak memiliki pembayaran yang bisa dibatalkan.' USING ERRCODE = 'KC001';
  END IF;

  v_total := CASE WHEN v_visit.jenis_pasien = 'BPJS' THEN 0 ELSE COALESCE(v_visit.biaya_periksa, 0) END
    + COALESCE(v_visit.pendapatan_lain, 0);
  v_outstanding := CASE WHEN v_status = 'Piutang' THEN COALESCE(v_visit.piutang_nominal, 0) ELSE 0 END;
  v_received := GREATEST(0, v_total - v_outstanding);
  v_later := CASE
    WHEN v_visit.tanggal_pelunasan IS NOT NULL THEN LEAST(GREATEST(COALESCE(v_visit.nominal_pelunasan, 0), 0), v_received)
    ELSE 0
  END;

  IF v_received <= 0 THEN
    RAISE EXCEPTION 'Kunjungan ini tidak memiliki pembayaran yang bisa dibatalkan.' USING ERRCODE = 'KC001';
  END IF;
  IF p_expected_total IS NULL OR p_expected_total <> v_received THEN
    RAISE EXCEPTION 'Data pembayaran kunjungan ini baru saja berubah. Muat ulang antrean lalu coba lagi.'
      USING ERRCODE = 'KC002';
  END IF;

  -- Same reading as isTransferPayment: anything that is not TF or Transfer is cash.
  v_first_method := CASE
    WHEN upper(btrim(COALESCE(v_visit.jenis_pembayaran, ''))) IN ('TF', 'TRANSFER') THEN 'TF'
    ELSE 'Tunai'
  END;
  v_payoff_method := CASE
    WHEN upper(btrim(COALESCE(v_visit.metode_pelunasan, v_visit.jenis_pembayaran, ''))) IN ('TF', 'TRANSFER') THEN 'TF'
    ELSE 'Tunai'
  END;

  SELECT COALESCE(NULLIF(btrim(u.raw_user_meta_data ->> 'name'), ''), u.email)
    INTO v_actor_name
    FROM auth.users u
   WHERE u.id = v_uid;

  INSERT INTO public.payment_cancellations (
    visit_id, tanggal_batal, dibatalkan_oleh, dibatalkan_oleh_nama, alasan,
    status_asal, jenis_pasien, total_tagihan, piutang_asal,
    tanggal_bayar, metode_bayar, nominal_bayar,
    tanggal_pelunasan, metode_pelunasan, nominal_pelunasan,
    total_dibatalkan
  ) VALUES (
    v_visit.id,
    (now() AT TIME ZONE 'Asia/Jakarta')::date,
    v_uid,
    v_actor_name,
    v_alasan,
    v_status,
    v_visit.jenis_pasien,
    v_total,
    GREATEST(v_outstanding, 0),
    -- Rows settled before F-021 have no tanggal_bayar and were paid on the examination day.
    COALESCE(v_visit.tanggal_bayar, v_visit.tanggal_periksa),
    v_first_method,
    v_received - v_later,
    CASE WHEN v_later > 0 THEN v_visit.tanggal_pelunasan END,
    CASE WHEN v_later > 0 THEN v_payoff_method END,
    CASE WHEN v_later > 0 THEN v_later END,
    v_received
  )
  RETURNING * INTO v_row;

  -- Back to the cashier queue as an unpaid visit. The bill stays, so staff can take the
  -- payment again, make it free (F-016), or cancel the queue (F-014).
  UPDATE public.visits
     SET status_pembayaran = 'Menunggu Kasir',
         payment_state = 'Menunggu Pembayaran',
         jenis_pembayaran = NULL,
         piutang_nominal = 0,
         piutang_note = NULL,
         tanggal_bayar = NULL,
         tanggal_pelunasan = NULL,
         nominal_pelunasan = NULL,
         metode_pelunasan = NULL,
         pembayaran_dibatalkan_pada = v_row.dibatalkan_pada
   WHERE id = v_visit.id;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_visit_payment(UUID, TEXT, NUMERIC) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_visit_payment(UUID, TEXT, NUMERIC) FROM anon;
GRANT EXECUTE ON FUNCTION public.cancel_visit_payment(UUID, TEXT, NUMERIC) TO authenticated;

-- One-time bootstrap (PRE-002): accounts whose user_metadata role is owner today get the
-- same role in app_metadata, which is what is_clinic_owner reads. Run the preview query in
-- docs/specs/F-025-batalkan-pembayaran/design.md section 13 first and confirm it lists only
-- the owner accounts. Accounts that already have an app_metadata role are left alone.
UPDATE auth.users
   SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('role', 'owner')
 WHERE lower(raw_user_meta_data ->> 'role') = 'owner'
   AND (raw_app_meta_data ->> 'role') IS NULL;
