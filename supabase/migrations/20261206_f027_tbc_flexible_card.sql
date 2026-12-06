-- Migration: 20261206_f027_tbc_flexible_card.sql
-- Feature: F-027 Kartu Kontrol TBC Fleksibel (CR-07)
--
-- Additive and idempotent. Existing tbc_programs values (bulan_ke, status_tbc,
-- hasil_dahak_akhir, catatan) are not changed. The backfill only creates default month
-- rows (regimen by phase, planned sputum checks) and never writes an evaluation result.
-- Run in the Supabase SQL Editor, staging first, before deploying the app.

-- 1. Duration, restart link and restart reason on the card.
ALTER TABLE public.tbc_programs
  ADD COLUMN IF NOT EXISTS durasi_bulan SMALLINT NOT NULL DEFAULT 6,
  ADD COLUMN IF NOT EXISTS program_sebelumnya_id UUID REFERENCES public.tbc_programs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS alasan_mulai_ulang VARCHAR(500);

ALTER TABLE public.tbc_programs DROP CONSTRAINT IF EXISTS tbc_programs_durasi_bulan_check;
ALTER TABLE public.tbc_programs
  ADD CONSTRAINT tbc_programs_durasi_bulan_check CHECK (durasi_bulan BETWEEN 6 AND 9);

CREATE INDEX IF NOT EXISTS idx_tbc_programs_sebelumnya
  ON public.tbc_programs (program_sebelumnya_id)
  WHERE program_sebelumnya_id IS NOT NULL;

-- 2. One row per treatment month. A planned evaluation has jenis_evaluasi set and
-- hasil_evaluasi NULL until the doctor records the result.
CREATE TABLE IF NOT EXISTS public.tbc_program_months (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id UUID NOT NULL REFERENCES public.tbc_programs(id) ON DELETE CASCADE,
  bulan_ke SMALLINT NOT NULL CHECK (bulan_ke BETWEEN 1 AND 9),
  fase VARCHAR(20) NOT NULL CHECK (fase IN ('Intensif', 'Lanjutan')),
  regimen VARCHAR(60) NOT NULL CHECK (btrim(regimen) <> ''),
  dosis VARCHAR(120),
  jenis_evaluasi VARCHAR(30)
    CHECK (jenis_evaluasi IS NULL OR jenis_evaluasi IN ('Dahak BTA', 'Rontgen', 'Lab', 'Pemeriksaan Fisik')),
  hasil_evaluasi VARCHAR(200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_tbc_program_months_program_bulan UNIQUE (program_id, bulan_ke)
);

ALTER TABLE public.tbc_program_months ENABLE ROW LEVEL SECURITY;

-- Same baseline as tbc_programs (init migration). Tightening both to authenticated is a
-- project-wide change outside F-027.
DROP POLICY IF EXISTS "Akses penuh public untuk aplikasi klinik - tbc_program_months"
  ON public.tbc_program_months;
CREATE POLICY "Akses penuh public untuk aplikasi klinik - tbc_program_months"
  ON public.tbc_program_months FOR ALL TO authenticated USING (true) WITH CHECK (true);
-- Unlike the older tbc_programs policy, this new table of medical data is limited to signed-in staff; every app screen requires login.
REVOKE ALL ON public.tbc_program_months FROM anon;

-- 3. Default month rows: 4FDC in months 1-2, 2FDC afterwards; sputum check planned in
-- months 2, 5 and the last month, as the fixed 6-month card showed. Existing rows win.
CREATE OR REPLACE FUNCTION public.tbc_seed_months(p_program_id UUID, p_durasi INTEGER)
RETURNS VOID
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  INSERT INTO public.tbc_program_months (program_id, bulan_ke, fase, regimen, jenis_evaluasi)
  SELECT
    p_program_id,
    g.m,
    CASE WHEN g.m <= 2 THEN 'Intensif' ELSE 'Lanjutan' END,
    CASE WHEN g.m <= 2 THEN '4FDC' ELSE '2FDC' END,
    CASE WHEN g.m IN (2, 5) OR g.m = p_durasi THEN 'Dahak BTA' END
  FROM generate_series(1, p_durasi) AS g(m)
  ON CONFLICT (program_id, bulan_ke) DO NOTHING;
$$;

-- Every new card gets its month rows, whichever path inserted it.
CREATE OR REPLACE FUNCTION public.tbc_programs_seed_months_trg()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.tbc_seed_months(NEW.id, NEW.durasi_bulan);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tbc_programs_seed_months ON public.tbc_programs;
CREATE TRIGGER trg_tbc_programs_seed_months
  AFTER INSERT ON public.tbc_programs
  FOR EACH ROW
  EXECUTE FUNCTION public.tbc_programs_seed_months_trg();

-- 4. Save the card and its months in one transaction.
-- p_months: [{ "bulan_ke": 1, "regimen": "4FDC", "dosis": null,
--              "jenis_evaluasi": null, "hasil_evaluasi": null }, ...]
CREATE OR REPLACE FUNCTION public.tbc_save_card(
  p_program_id UUID,
  p_durasi_bulan INTEGER,
  p_bulan_ke INTEGER,
  p_fase_pengobatan TEXT,
  p_status_tbc TEXT,
  p_hasil_dahak_akhir TEXT,
  p_catatan TEXT,
  p_months JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF p_durasi_bulan IS NULL OR p_durasi_bulan NOT BETWEEN 6 AND 9 THEN
    RAISE EXCEPTION 'Durasi pengobatan harus 6 sampai 9 bulan.' USING ERRCODE = '22023';
  END IF;
  IF p_bulan_ke IS NULL OR p_bulan_ke NOT BETWEEN 1 AND p_durasi_bulan THEN
    RAISE EXCEPTION 'Bulan pengobatan harus antara 1 dan durasi pengobatan.' USING ERRCODE = '22023';
  END IF;
  IF p_fase_pengobatan IS NULL OR p_fase_pengobatan NOT IN ('Intensif', 'Lanjutan', 'Selesai') THEN
    RAISE EXCEPTION 'Fase pengobatan tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  IF p_status_tbc IS NULL OR p_status_tbc NOT IN (
    'Dalam Pengobatan', 'Mangkir', 'Sembuh', 'Pengobatan Lengkap', 'Gagal', 'Putus Berobat', 'Meninggal'
  ) THEN
    RAISE EXCEPTION 'Status pengobatan TBC tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  IF p_months IS NULL OR jsonb_typeof(p_months) <> 'array' THEN
    RAISE EXCEPTION 'Data bulan pengobatan tidak valid.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_months) AS m(bulan_ke INTEGER, jenis_evaluasi TEXT)
    WHERE m.bulan_ke IS NULL
       OR m.bulan_ke NOT BETWEEN 1 AND p_durasi_bulan
       OR (m.jenis_evaluasi IS NOT NULL
           AND m.jenis_evaluasi NOT IN ('Dahak BTA', 'Rontgen', 'Lab', 'Pemeriksaan Fisik'))
  ) OR (
    SELECT count(*) <> count(DISTINCT m.bulan_ke)
    FROM jsonb_to_recordset(p_months) AS m(bulan_ke INTEGER)
  ) THEN
    RAISE EXCEPTION 'Data bulan pengobatan tidak valid.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.tbc_programs
  SET durasi_bulan = p_durasi_bulan,
      bulan_ke = p_bulan_ke,
      fase_pengobatan = p_fase_pengobatan,
      status_tbc = p_status_tbc,
      hasil_dahak_akhir = p_hasil_dahak_akhir,
      catatan = nullif(btrim(coalesce(p_catatan, '')), '')
  WHERE id = p_program_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kartu TBC tidak ditemukan. Muat ulang halaman lalu coba lagi.' USING ERRCODE = 'P0002';
  END IF;

  -- The form warns before a lower duration drops the later months.
  DELETE FROM public.tbc_program_months
  WHERE program_id = p_program_id AND bulan_ke > p_durasi_bulan;

  INSERT INTO public.tbc_program_months
    (program_id, bulan_ke, fase, regimen, dosis, jenis_evaluasi, hasil_evaluasi)
  SELECT
    p_program_id,
    m.bulan_ke,
    CASE WHEN m.bulan_ke <= 2 THEN 'Intensif' ELSE 'Lanjutan' END,
    coalesce(nullif(btrim(m.regimen), ''), CASE WHEN m.bulan_ke <= 2 THEN '4FDC' ELSE '2FDC' END),
    nullif(btrim(m.dosis), ''),
    m.jenis_evaluasi,
    nullif(btrim(m.hasil_evaluasi), '')
  FROM jsonb_to_recordset(p_months)
    AS m(bulan_ke INTEGER, regimen TEXT, dosis TEXT, jenis_evaluasi TEXT, hasil_evaluasi TEXT)
  ON CONFLICT (program_id, bulan_ke) DO UPDATE
  SET fase = EXCLUDED.fase,
      regimen = EXCLUDED.regimen,
      dosis = EXCLUDED.dosis,
      jenis_evaluasi = EXCLUDED.jenis_evaluasi,
      hasil_evaluasi = EXCLUDED.hasil_evaluasi,
      updated_at = now();

  -- Months added by a longer duration but not sent by the form get the defaults.
  PERFORM public.tbc_seed_months(p_program_id, p_durasi_bulan);
END;
$$;

-- 5. Restart from month 1: close the active card as Gagal with the reason and open a
-- linked card for the same patient, case type and OAT category. Returns the new id.
CREATE OR REPLACE FUNCTION public.tbc_restart_card(
  p_program_id UUID,
  p_tanggal_mulai DATE,
  p_durasi_bulan INTEGER,
  p_alasan TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_old public.tbc_programs%ROWTYPE;
  v_alasan TEXT := btrim(regexp_replace(coalesce(p_alasan, ''), '\s+', ' ', 'g'));
  v_new_id UUID;
BEGIN
  IF v_alasan = '' THEN
    RAISE EXCEPTION 'Alasan mulai ulang wajib diisi.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_alasan) > 500 THEN
    RAISE EXCEPTION 'Alasan mulai ulang maksimal 500 karakter.' USING ERRCODE = '22023';
  END IF;
  IF p_durasi_bulan IS NULL OR p_durasi_bulan NOT BETWEEN 6 AND 9 THEN
    RAISE EXCEPTION 'Durasi pengobatan harus 6 sampai 9 bulan.' USING ERRCODE = '22023';
  END IF;
  IF p_tanggal_mulai IS NULL THEN
    RAISE EXCEPTION 'Tanggal mulai baru wajib diisi.' USING ERRCODE = '22023';
  END IF;

  -- The row lock makes a double submit wait, then fail the active check below.
  SELECT * INTO v_old FROM public.tbc_programs WHERE id = p_program_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kartu TBC tidak ditemukan. Muat ulang halaman lalu coba lagi.' USING ERRCODE = 'P0002';
  END IF;
  IF v_old.status_tbc NOT IN ('Dalam Pengobatan', 'Mangkir') THEN
    RAISE EXCEPTION 'Kartu ini sudah tidak aktif, jadi tidak bisa dimulai ulang. Muat ulang halaman.'
      USING ERRCODE = '55000';
  END IF;
  IF p_tanggal_mulai < v_old.tanggal_mulai THEN
    RAISE EXCEPTION 'Tanggal mulai baru tidak boleh sebelum tanggal mulai kartu lama.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.tbc_programs
  SET status_tbc = 'Gagal',
      alasan_mulai_ulang = v_alasan
  WHERE id = v_old.id;

  INSERT INTO public.tbc_programs (
    pasien_id, tanggal_mulai, tipe_pasien, kategori_oat, fase_pengobatan, bulan_ke,
    hasil_dahak_akhir, status_tbc, durasi_bulan, program_sebelumnya_id
  )
  VALUES (
    v_old.pasien_id, p_tanggal_mulai, v_old.tipe_pasien, v_old.kategori_oat, 'Intensif', 1,
    'Belum Periksa', 'Dalam Pengobatan', p_durasi_bulan, v_old.id
  )
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$$;

-- 6. Execution rights: signed-in staff only. Supabase grants new functions to anon by
-- default, so anon is revoked explicitly.
REVOKE ALL ON FUNCTION public.tbc_seed_months(UUID, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tbc_save_card(UUID, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tbc_restart_card(UUID, DATE, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tbc_seed_months(UUID, INTEGER) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.tbc_save_card(UUID, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.tbc_restart_card(UUID, DATE, INTEGER, TEXT) TO authenticated, service_role;

-- 7. Backfill: default month rows for every existing card. Safe to re-run.
DO $$
BEGIN
  PERFORM public.tbc_seed_months(p.id, p.durasi_bulan) FROM public.tbc_programs p;
END;
$$;
