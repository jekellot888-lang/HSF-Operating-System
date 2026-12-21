-- Deal tracking across the group, and connections for outside services and AI agents.

-- A deal is anything brought to a company or to the Chairman that could become business:
-- where it came from, where it stands, and the Chairman's call on it.
CREATE TABLE deals (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  counterpart TEXT NOT NULL DEFAULT '',          -- the other side of the deal
  source TEXT NOT NULL DEFAULT '',               -- who brought it in, or how it arrived
  came_in_on TEXT,
  value_minor INTEGER,                           -- NULL when no value is recorded
  currency TEXT NOT NULL DEFAULT 'UGX',
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new','talks','due_diligence','agreed','closed','dropped')),
  chairman_call TEXT NOT NULL DEFAULT 'waiting' CHECK (chairman_call IN ('waiting','taken','hold','declined')),
  chairman_note TEXT NOT NULL DEFAULT '',
  called_on TEXT,
  called_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  next_step TEXT NOT NULL DEFAULT '',
  owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX deals_company ON deals (company_id, chairman_call);

-- Connections record what is connected and where its key lives. The key itself is a Worker secret,
-- set with `wrangler secret put`; secret_name only names it. Nothing secret is ever stored here.
ALTER TABLE integrations ADD COLUMN kind TEXT NOT NULL DEFAULT 'service';
ALTER TABLE integrations ADD COLUMN provider TEXT NOT NULL DEFAULT '';
ALTER TABLE integrations ADD COLUMN base_url TEXT NOT NULL DEFAULT '';
ALTER TABLE integrations ADD COLUMN secret_name TEXT NOT NULL DEFAULT '';
ALTER TABLE integrations ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE integrations ADD COLUMN built_in INTEGER NOT NULL DEFAULT 0;
ALTER TABLE integrations ADD COLUMN created_by TEXT REFERENCES users(id) ON DELETE SET NULL;

UPDATE integrations SET built_in = 1, kind = 'mail'        WHERE id IN ('email', 'outlook');
UPDATE integrations SET built_in = 1, kind = 'procurement' WHERE id = 'egp';
INSERT OR IGNORE INTO integrations (id, name, status, kind, provider, secret_name, notes, built_in) VALUES
  ('gmail', 'Gmail tender intake', 'configured', 'mail', 'Google', 'GMAIL_REFRESH_TOKEN', 'Reads tender notices from the procurement inbox. Also needs GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET.', 1);
