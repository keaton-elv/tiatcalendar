-- What a person put on their last time sheet, so the next one is already filled in. Only they see it.
-- Payment details are deliberately not here: they stay in the person's browser.
CREATE TABLE timesheet_details (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name TEXT,
  rate_cents INTEGER,
  last_from TEXT, -- YYYY-MM-DD period of the last sheet copied or printed
  last_to TEXT,
  updated_at TEXT NOT NULL
);
