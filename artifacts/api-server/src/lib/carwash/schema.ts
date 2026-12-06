// ── Flow Car Wash: the tables ────────────────────────────────────────
// The car-wash entrance of Flow Hub (owner, 2026-11-27): the same accounts,
// the same WhatsApp numbers and the same server, plus a front-desk page at the
// wash that saves each customer and a follow-up ladder that brings them back.
// 082_carwash.sql runs the same text; carwash.test.ts compares the two.
// Nothing here alters an existing table except one nullable column on users.

import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

export const CARWASH_SQL = [
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS vertical varchar(20)`,
  `CREATE TABLE IF NOT EXISTS carwash_shops (
    user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    name varchar(120) NOT NULL DEFAULT '',
    kiosk_token varchar(40) NOT NULL UNIQUE,
    automation_on boolean NOT NULL DEFAULT true,
    welcome_tpl text NOT NULL,
    reminder_tpl text NOT NULL,
    offer1_tpl text NOT NULL,
    offer2_tpl text NOT NULL,
    referral_thanks_tpl text NOT NULL,
    reminder_days integer NOT NULL DEFAULT 5,
    offer1_days integer NOT NULL DEFAULT 14,
    offer2_days integer NOT NULL DEFAULT 21,
    offer1_label varchar(80) NOT NULL DEFAULT 'خصم 20%',
    offer2_label varchar(80) NOT NULL DEFAULT 'خصم 50% على الغسيل الخارجي',
    loyalty_every integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS carwash_customers (
    id serial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name varchar(120) NOT NULL DEFAULT '',
    phone varchar(20) NOT NULL,
    plate varchar(30) NOT NULL DEFAULT '',
    visits integer NOT NULL DEFAULT 0,
    first_visit_at timestamptz,
    last_visit_at timestamptz,
    stage integer NOT NULL DEFAULT 0,
    referral_code varchar(16) NOT NULL UNIQUE,
    referred_by integer REFERENCES carwash_customers(id) ON DELETE SET NULL,
    referral_rewarded boolean NOT NULL DEFAULT false,
    gift varchar(80),
    source varchar(20) NOT NULL DEFAULT 'kiosk',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, phone))`,
  `CREATE INDEX IF NOT EXISTS carwash_customers_due ON carwash_customers (user_id, stage, last_visit_at)`,
  `CREATE TABLE IF NOT EXISTS carwash_visits (
    id serial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    customer_id integer NOT NULL REFERENCES carwash_customers(id) ON DELETE CASCADE,
    plate varchar(30) NOT NULL DEFAULT '',
    offer varchar(80),
    at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS carwash_visits_user_at ON carwash_visits (user_id, at DESC)`,
  `CREATE TABLE IF NOT EXISTS carwash_messages (
    id serial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    customer_id integer REFERENCES carwash_customers(id) ON DELETE CASCADE,
    kind varchar(20) NOT NULL,
    status varchar(12) NOT NULL,
    detail text,
    at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS carwash_messages_user_at ON carwash_messages (user_id, at DESC)`,
  // The customers' own sign-up (a QR at the wash) and the coupons (owner, 2026-11-27).
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS join_token varchar(40)`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS signup_on boolean NOT NULL DEFAULT true`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS signup_offer_label varchar(80) NOT NULL DEFAULT 'خصم 10% على أول غسلة'`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS coupon_valid_days integer NOT NULL DEFAULT 14`,
  `CREATE UNIQUE INDEX IF NOT EXISTS carwash_shops_join_token ON carwash_shops (join_token) WHERE join_token IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS carwash_coupons (
    id serial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code varchar(24) NOT NULL,
    title varchar(80) NOT NULL,
    kind varchar(16) NOT NULL,
    customer_id integer REFERENCES carwash_customers(id) ON DELETE CASCADE,
    parent_id integer REFERENCES carwash_coupons(id) ON DELETE SET NULL,
    max_uses integer NOT NULL DEFAULT 1,
    used_count integer NOT NULL DEFAULT 0,
    expires_at timestamptz,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, code))`,
  `CREATE INDEX IF NOT EXISTS carwash_coupons_customer ON carwash_coupons (customer_id) WHERE customer_id IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS carwash_coupon_uses (
    id serial PRIMARY KEY,
    coupon_id integer NOT NULL REFERENCES carwash_coupons(id) ON DELETE CASCADE,
    customer_id integer REFERENCES carwash_customers(id) ON DELETE SET NULL,
    visit_id integer REFERENCES carwash_visits(id) ON DELETE SET NULL,
    at timestamptz NOT NULL DEFAULT now())`,
];

// Loyalty cards (owner, 2026-11-27): stamps toward a free wash, a card page per
// customer, member tiers with a standing perk, a double-stamp weekday, and a
// reminder before an earned free wash runs out. 083_carwash_loyalty.sql runs the same text.
export const LOYALTY_SQL = [
  `ALTER TABLE carwash_shops ALTER COLUMN loyalty_every SET DEFAULT 5`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS loyalty_reward_label varchar(80) NOT NULL DEFAULT 'غسلة مجانية'`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS loyalty_reward_days integer NOT NULL DEFAULT 60`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS double_stamp_dow integer NOT NULL DEFAULT -1`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tiers_on boolean NOT NULL DEFAULT true`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_silver integer NOT NULL DEFAULT 5`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_gold integer NOT NULL DEFAULT 12`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_vip integer NOT NULL DEFAULT 25`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_silver_perk varchar(80) NOT NULL DEFAULT 'خصم 5% على كل غسلة'`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_gold_perk varchar(80) NOT NULL DEFAULT 'خصم 10% على كل غسلة'`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS tier_vip_perk varchar(80) NOT NULL DEFAULT 'خصم 15% وأولوية في الدور'`,
  `ALTER TABLE carwash_customers ADD COLUMN IF NOT EXISTS stamps integer NOT NULL DEFAULT 0`,
  `ALTER TABLE carwash_customers ADD COLUMN IF NOT EXISTS rewards_earned integer NOT NULL DEFAULT 0`,
  `ALTER TABLE carwash_customers ADD COLUMN IF NOT EXISTS card_token varchar(24) DEFAULT substr(md5(random()::text || clock_timestamp()::text), 1, 18)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS carwash_customers_card ON carwash_customers (card_token) WHERE card_token IS NOT NULL`,
  `ALTER TABLE carwash_coupons ADD COLUMN IF NOT EXISTS reminded_at timestamptz`,
];

// Location and broadcasts (owner, 2026-12-03): the map link rides every message,
// and one message can go to every customer, one at a time under the firewall.
// 084_carwash_broadcast.sql runs the same text.
export const BROADCAST_SQL = [
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS map_url varchar(500) NOT NULL DEFAULT ''`,
  `CREATE TABLE IF NOT EXISTS carwash_broadcasts (id serial PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE, text text NOT NULL, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), done_at timestamptz)`,
  `CREATE INDEX IF NOT EXISTS carwash_broadcasts_user ON carwash_broadcasts (user_id, active)`,
];

// Weekly follow-up day and the friends goal (owner, 2026-12-06).
// 085_carwash_weekly_referral.sql runs the same text.
export const WEEKLY_SQL = [
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS followup_dow smallint NOT NULL DEFAULT -1`,
  `ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS referral_goal smallint NOT NULL DEFAULT 0`,
];

let ready: Promise<boolean> | null = null;

/** Once per process; a failure is not remembered, the next call tries again. */
export function ensureCarwashTables(): Promise<boolean> {
  ready ??= (async () => {
    for (const q of [...CARWASH_SQL, ...LOYALTY_SQL, ...BROADCAST_SQL, ...WEEKLY_SQL]) await db.execute(sql.raw(q));
    return true;
  })().catch((e) => {
    ready = null;
    logger.warn({ err: String(e?.message ?? e) }, "تعذّر إنشاء جداول المغسلة");
    return false;
  });
  return ready;
}
