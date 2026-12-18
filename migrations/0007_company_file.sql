-- HSF Group OS · company file
-- A standing record per company: who it is, how to reach it, and whether it can bid.
-- Bid checklists (procurement_requirements) are per tender; this is per company and outlives any tender.
-- House rule carried from the prototype: a status is 'on_file' only when evidence is named. Blank is a real state.

CREATE TABLE company_profiles (
  company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  legal_name TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'operating' CHECK (stage IN ('operating','establishing','proposed')),
  sector TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  sector_licence TEXT NOT NULL DEFAULT '',
  next_step TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  office TEXT NOT NULL DEFAULT '',
  socials TEXT NOT NULL DEFAULT '',
  on_file_json TEXT NOT NULL DEFAULT '[]',       -- what exists and can be checked today
  open_points_json TEXT NOT NULL DEFAULT '[]',   -- facts still to confirm, shown as blanks
  source TEXT NOT NULL DEFAULT '',               -- where these facts were taken from
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- The bid-ready kit. Configuration: every company is measured against the same list.
CREATE TABLE compliance_items (
  id TEXT PRIMARY KEY,
  grp TEXT NOT NULL CHECK (grp IN ('Legal','Tax','Bidding','Identity','Presence')),
  label TEXT NOT NULL,
  short_label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE company_compliance (
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES compliance_items(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'not_on_file' CHECK (status IN ('on_file','in_progress','not_on_file','not_required')),
  evidence TEXT NOT NULL DEFAULT '',    -- required in practice for 'on_file': where the proof is
  note TEXT NOT NULL DEFAULT '',
  expires_on TEXT,                      -- tax clearance, trading licence, PPDA registration all lapse
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (company_id, item_id)
);
CREATE INDEX company_compliance_item ON company_compliance (item_id);

INSERT INTO compliance_items (id, grp, label, short_label, sort_order) VALUES
  ('ursb',    'Legal',    'URSB certificate of incorporation',              'URSB',      1),
  ('memarts', 'Legal',    'Memorandum & Articles, directors'' particulars', 'M&A',       2),
  ('trade',   'Legal',    'Trading licence (KCCA / local government)',      'Trade lic', 3),
  ('tin',     'Tax',      'URA TIN',                                        'TIN',       4),
  ('taxclr',  'Tax',      'URA tax clearance (current year)',               'Tax clr',   5),
  ('nssf',    'Tax',      'NSSF registration & clearance',                  'NSSF',      6),
  ('ppda',    'Bidding',  'PPDA Register of Providers',                     'PPDA',      7),
  ('sector',  'Bidding',  'Sector licence',                                 'Sector lic',8),
  ('accts',   'Bidding',  'Audited accounts & bank reference',              'Accts',     9),
  ('profile', 'Identity', 'Company profile & brand guide',                  'Profile',  10),
  ('web',     'Presence', 'Website on own domain',                          'Web',      11),
  ('email',   'Presence', 'Domain email addresses',                         'Email',    12),
  ('phone',   'Presence', 'Published phone line',                           'Phone',    13),
  ('office',  'Presence', 'Physical office address',                        'Office',   14),
  ('social',  'Presence', 'Social media accounts',                          'Social',   15);
