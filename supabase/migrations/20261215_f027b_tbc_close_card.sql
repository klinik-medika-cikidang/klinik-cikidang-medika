-- Migration: 20261215_f027b_tbc_close_card.sql
-- Feature: F-027 follow-up (client feedback 14 Dec 2026 on the TBC control card)
--
-- Adds two final statuses, 'Pindah Berobat' (treatment continues at a Puskesmas or
-- another facility) and 'Ditutup' (card closed for another reason), and the column that
-- keeps the closing note. Additive: no existing row or value is changed.
-- tbc_save_card gains p_alasan_tutup with a default, so the app version released before
-- this migration keeps working until the new version is deployed.
-- Run in the Supabase SQL Editor, staging first, before deploying the app.

ALTER TABLE public.tbc_programs
  ADD COLUMN IF NOT EXISTS alasan_tutup VARCHAR(500);

-- The signature changes, so the old function is replaced rather than overloaded:
-- two overloads would make the PostgREST call ambiguous.
DROP FUNCTION IF EXISTS public.tbc_save_card(UUID, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT, JSONB);

CREATE OR REPLACE FUNCTION public.tbc_save_card(
  p_program_id UUID,
  p_durasi_bulan INTEGER,
  p_bulan_ke INTEGER,
  p_fase_pengobatan TEXT,
  p_status_tbc TEXT,
  p_hasil_dahak_akhir TEXT,
  p_catatan TEXT,
  p_months JSONB,
  p_alasan_tutup TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_alasan TEXT := nullif(btrim(regexp_replace(coalesce(p_alasan_tutup, ''), '\s+', ' ', 'g')), '');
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
    'Dalam Pengobatan', 'Mangkir', 'Sembuh', 'Pengobatan Lengkap', 'Gagal', 'Putus Berobat', 'Meninggal',
    'Pindah Berobat', 'Ditutup'
  ) THEN
    RAISE EXCEPTION 'Status pengobatan TBC tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  IF p_status_tbc = 'Ditutup' AND v_alasan IS NULL THEN
    RAISE EXCEPTION 'Alasan penutupan kartu wajib diisi.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_alasan) > 500 THEN
    RAISE EXCEPTION 'Keterangan penutupan kartu maksimal 500 karakter.' USING ERRCODE = '22023';
  END IF;
  -- The note belongs to a closed card only; reopening the card clears it.
  IF p_status_tbc NOT IN ('Pindah Berobat', 'Ditutup') THEN
    v_alasan := NULL;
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
      catatan = nullif(btrim(coalesce(p_catatan, '')), ''),
      alasan_tutup = v_alasan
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

REVOKE ALL ON FUNCTION public.tbc_save_card(UUID, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tbc_save_card(UUID, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
