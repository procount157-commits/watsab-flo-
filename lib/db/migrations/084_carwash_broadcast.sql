-- ── Flow Car Wash: رابط الموقع والرسائل الجماعية (2026-12-03) ─────────────
-- النص نفسه في artifacts/api-server/src/lib/carwash/schema.ts (BROADCAST_SQL) ويُنفَّذ عند الإقلاع. يُعاد تشغيله بأمان.
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS map_url varchar(500) NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS carwash_broadcasts (id serial PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE, text text NOT NULL, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), done_at timestamptz);
CREATE INDEX IF NOT EXISTS carwash_broadcasts_user ON carwash_broadcasts (user_id, active);
