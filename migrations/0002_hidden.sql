-- Admins can hide events that never need gallery staff, one at a time or by title.
ALTER TABLE events ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;

-- Titles (lowercased, trimmed) whose Luma events are hidden automatically, now and on every future sync.
CREATE TABLE hidden_titles (
  title TEXT PRIMARY KEY,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
