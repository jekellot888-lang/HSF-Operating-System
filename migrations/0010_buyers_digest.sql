-- Buyers: the procuring entities (ministries, agencies, councils…) the companies bid to or that publish notices.
-- The list itself is derived from bids and notices; this table only holds what people add on top of a name:
-- a short mark, the kind, a website and an uploaded logo (kept in R2). Nothing here is pre-filled.
CREATE TABLE buyers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  short_name TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT '' CHECK (kind IN ('','ministry','agency','local','institution','other')),
  website TEXT NOT NULL DEFAULT '',
  logo_key TEXT,
  logo_type TEXT,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- The morning brief is one notification per person per day; its id is deterministic so it is written once.
CREATE INDEX notifications_kind ON notifications (user_id, kind, created_at);
