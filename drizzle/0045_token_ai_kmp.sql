-- Token AI KMP: saldo video (detik) digabung ke saldo token (1 token = Rp1). Nilai tidak berubah:
-- detik video yang sudah dibeli dikonversi dengan harga video per detik × kurs di Konfigurasi saat ini.
WITH cfg AS (
  SELECT
    ceil(
      coalesce((SELECT value::numeric FROM academy.system_config WHERE key = 'studio_fal_video_milli_usd_per_second'), 26)
      * coalesce((SELECT value::numeric FROM academy.system_config WHERE key = 'studio_usd_idr_rate'), 16500) / 1000
    )::int AS per_second
)
UPDATE academy.studio_rentals r
   SET ai_budget_rp = r.ai_budget_rp + r.video_seconds * cfg.per_second, video_seconds = 0
  FROM cfg
 WHERE r.video_seconds > 0;
--> statement-breakpoint
-- Token per Lapak untuk sewa berikutnya: anggaran teks & gambar lama + 30 detik video (bila Superadmin belum menetapkan sendiri).
INSERT INTO academy.system_config (key, value)
SELECT 'studio_ai_budget_rp',
       (coalesce((SELECT value::int FROM academy.system_config WHERE key = 'studio_ai_budget_rp'), 35000)
        + 30 * ceil(coalesce((SELECT value::numeric FROM academy.system_config WHERE key = 'studio_fal_video_milli_usd_per_second'), 26)
                    * coalesce((SELECT value::numeric FROM academy.system_config WHERE key = 'studio_usd_idr_rate'), 16500) / 1000))::text
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
 WHERE academy.system_config.value = '35000';
--> statement-breakpoint
DELETE FROM academy.system_config WHERE key = 'studio_video_seconds_per_month';
