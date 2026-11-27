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

let ready: Promise<boolean> | null = null;

/** Once per process; a failure is not remembered, the next call tries again. */
export function ensureCarwashTables(): Promise<boolean> {
  ready ??= (async () => {
    for (const q of CARWASH_SQL) await db.execute(sql.raw(q));
    return true;
  })().catch((e) => {
    ready = null;
    logger.warn({ err: String(e?.message ?? e) }, "تعذّر إنشاء جداول المغسلة");
    return false;
  });
  return ready;
}
