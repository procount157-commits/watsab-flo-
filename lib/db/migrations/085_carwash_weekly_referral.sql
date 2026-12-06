-- Weekly follow-up day (-1 = by days) and the friends goal (0 = a gift per friend).
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS followup_dow smallint NOT NULL DEFAULT -1;
ALTER TABLE carwash_shops ADD COLUMN IF NOT EXISTS referral_goal smallint NOT NULL DEFAULT 0;
