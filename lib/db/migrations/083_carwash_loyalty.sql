-- ── Flow Car Wash: بطاقات الولاء (2026-11-27) ─────────────
-- النص نفسه في artifacts/api-server/src/lib/carwash/schema.ts (LOYALTY_SQL) ويُنفَّذ عند الإقلاع. يُعاد تشغيله بأمان.
ALTER TABLE carwash_shops ALTER COLUMN loyalty_every SET DEFAULT 5;
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS loyalty_reward_label varchar(80) NOT NULL DEFAULT 'غسلة مجانية';
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS loyalty_reward_days integer NOT NULL DEFAULT 60;
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS double_stamp_dow integer NOT NULL DEFAULT -1;
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tiers_on boolean NOT NULL DEFAULT true;
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_silver integer NOT NULL DEFAULT 5;
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_gold integer NOT NULL DEFAULT 12;
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_vip integer NOT NULL DEFAULT 25;
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_silver_perk varchar(80) NOT NULL DEFAULT 'خصم 5% على كل غسلة';
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_gold_perk varchar(80) NOT NULL DEFAULT 'خصم 10% على كل غسلة';
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_vip_perk varchar(80) NOT NULL DEFAULT 'خصم 15% وأولوية في الدور';
ALTER TABLE carwash_customers ADD COLUMN IF NOT EXISTS stamps integer NOT NULL DEFAULT 0;
ALTER TABLE carwash_customers ADD COLUMN IF NOT EXISTS rewards_earned integer NOT NULL DEFAULT 0;
ALTER TABLE carwash_customers ADD COLUMN IF NOT EXISTS card_token varchar(24) DEFAULT substr(md5(random()::text || clock_timestamp()::text), 1, 18);
CREATE UNIQUE INDEX IF NOT EXISTS carwash_customers_card ON carwash_customers (card_token) WHERE card_token IS NOT NULL;
ALTER TABLE carwash_coupons ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
