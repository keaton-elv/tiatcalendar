-- Manual events created as a weekly repeat share a series_id.
ALTER TABLE events ADD COLUMN series_id TEXT;
CREATE INDEX events_series ON events(series_id);
