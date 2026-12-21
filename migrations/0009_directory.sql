-- The contacts pad: the suppliers, partners, distributors and others the group deals with.
-- An organisation has a profile, the people we speak to there, the portfolio companies that work with it,
-- and its catalogue (files kept in the DOCS R2 bucket; only their names and sizes are stored here).
CREATE TABLE parties (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('supplier','partner','distributor','client','advisor','other')),
  summary TEXT NOT NULL DEFAULT '',       -- the profile: who they are and what they do
  offers TEXT NOT NULL DEFAULT '',        -- products, brands or services they supply
  location TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Which portfolio companies work with an organisation. Visibility follows these links.
CREATE TABLE party_companies (
  party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  PRIMARY KEY (party_id, company_id)
);
CREATE INDEX party_companies_company ON party_companies (company_id);

CREATE TABLE party_people (
  id TEXT PRIMARY KEY,
  party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX party_people_party ON party_people (party_id);

CREATE TABLE party_files (
  id TEXT PRIMARY KEY,
  party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX party_files_party ON party_files (party_id);

-- The portfolio companies' own mailboxes. Domains sit on cPanel; mail runs on Microsoft 365 (Exchange).
-- A mailbox is checked through Microsoft Graph with an app registration whose keys are Worker secrets.
CREATE TABLE mailboxes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  address TEXT NOT NULL UNIQUE COLLATE NOCASE,
  purpose TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT 'exchange' CHECK (provider IN ('exchange','cpanel','google','other')),
  last_checked_at TEXT,
  last_status TEXT NOT NULL DEFAULT '',     -- 'ok' or a short reason it could not be reached
  unread_count INTEGER,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX mailboxes_company ON mailboxes (company_id);

INSERT OR IGNORE INTO integrations (id, name, status, kind, provider, secret_name, notes, built_in) VALUES
  ('exchange', 'Microsoft 365 mail (Exchange)', 'configured', 'mail', 'Microsoft', 'MS_GRAPH_CLIENT_SECRET', 'Reads the portfolio mailboxes through Microsoft Graph. Also needs MS_GRAPH_TENANT_ID and MS_GRAPH_CLIENT_ID.', 1);
