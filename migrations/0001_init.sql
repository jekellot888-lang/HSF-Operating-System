-- HSF Group OS · initial schema
-- Conventions: ids are TEXT (UUID); timestamps are ISO-8601 UTC TEXT; dates are 'YYYY-MM-DD' TEXT;
-- money is INTEGER minor units plus an ISO currency code (UGX has no minor unit, USD/EUR use cents).
-- Every business record carries company_id: that column is the visibility scope enforced by the API.

-- ───────────────────────── organisation ─────────────────────────
CREATE TABLE organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE COLLATE NOCASE,            -- NULL for placeholder people who cannot sign in yet
  name TEXT NOT NULL,
  short_name TEXT NOT NULL DEFAULT '',
  initials TEXT NOT NULL DEFAULT '',
  job_title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('placeholder','invited','active','deactivated')),
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  capacity INTEGER NOT NULL DEFAULT 5,
  last_seen_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deactivated_at TEXT
);

CREATE TABLE companies (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  mark TEXT NOT NULL,
  descriptor TEXT NOT NULL DEFAULT '',
  accent TEXT NOT NULL DEFAULT '#EA6868',
  -- ownership is configuration to be verified, never assumed from the prototype
  relationship TEXT NOT NULL DEFAULT 'unverified' CHECK (relationship IN ('group_company','affiliate','unverified')),
  ownership_verified_at TEXT,
  ownership_verified_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending','archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- External organisations (JV partners, funders, implementing partners). Never a company, never a login.
CREATE TABLE external_partners (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'partner',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE departments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  UNIQUE (company_id, name)
);

-- ───────────────────────── access control ─────────────────────────
CREATE TABLE roles (
  id TEXT PRIMARY KEY,               -- slug: chairman, sysadmin, finance, bizdev, procurement, operations, staff
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE permissions (
  id TEXT PRIMARY KEY,               -- slug: resource.action
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- A user may hold several roles. company_id NULL means the role applies across every company in the group.
CREATE TABLE memberships (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id TEXT REFERENCES companies(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX memberships_unique ON memberships (user_id, ifnull(company_id,''), role_id);
CREATE INDEX memberships_user ON memberships (user_id);

-- ───────────────────────── opportunities & procurement ─────────────────────────
CREATE TABLE opportunity_stages (
  id TEXT PRIMARY KEY,               -- opp, prep, sub, eval, won, lost
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  win_weight_bp INTEGER NOT NULL DEFAULT 0,    -- basis points used for the weighted pipeline
  is_terminal INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE opportunity_stage_transitions (
  from_stage TEXT NOT NULL REFERENCES opportunity_stages(id),
  to_stage TEXT NOT NULL REFERENCES opportunity_stages(id),
  PRIMARY KEY (from_stage, to_stage)
);

CREATE TABLE opportunities (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  code TEXT NOT NULL UNIQUE,                    -- human reference, e.g. HSF-OPP-0007
  title TEXT NOT NULL,
  entity_name TEXT NOT NULL,                    -- procuring entity / client
  procurement_ref TEXT NOT NULL DEFAULT '',
  estimated_value_minor INTEGER,                -- NULL = not recorded (never guessed)
  currency TEXT NOT NULL DEFAULT 'UGX',
  source TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  published_on TEXT,
  deadline_on TEXT,                             -- submission deadline (business date, Africa/Kampala)
  owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  location TEXT NOT NULL DEFAULT '',
  stage_id TEXT NOT NULL DEFAULT 'opp' REFERENCES opportunity_stages(id),
  eval_step TEXT NOT NULL DEFAULT '' CHECK (eval_step IN ('','prelim','tech','fin','cc')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  procurement_type TEXT NOT NULL DEFAULT 'supplies' CHECK (procurement_type IN ('supplies','works','consult','services')),
  method TEXT NOT NULL DEFAULT 'UNK',
  funding TEXT NOT NULL DEFAULT 'GoU',
  prebid_on TEXT,
  evaluation_days INTEGER NOT NULL DEFAULT 20,
  qualification_status TEXT NOT NULL DEFAULT 'unassessed' CHECK (qualification_status IN ('unassessed','qualified','not_qualified')),
  -- tender discovery is a separate, controlled flow: only 'active' rows are in the pipeline
  discovery_status TEXT NOT NULL DEFAULT 'active' CHECK (discovery_status IN ('discovered','verified','rejected','active')),
  submitted INTEGER CHECK (submitted IN (0,1)),  -- NULL = not reported
  notes TEXT NOT NULL DEFAULT '',
  next_action TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT '',
  outcome_reason TEXT NOT NULL DEFAULT '',
  data_status TEXT NOT NULL DEFAULT 'verified' CHECK (data_status IN ('verified','unverified','demo')),
  version INTEGER NOT NULL DEFAULT 1,           -- optimistic concurrency
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX opportunities_company_stage ON opportunities (company_id, stage_id);
CREATE INDEX opportunities_deadline ON opportunities (deadline_on);
CREATE INDEX opportunities_owner ON opportunities (owner_user_id);

CREATE TABLE opportunity_collaborators (
  opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (opportunity_id, user_id)
);

CREATE TABLE opportunity_stage_history (
  id TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  from_stage TEXT REFERENCES opportunity_stages(id),
  to_stage TEXT NOT NULL REFERENCES opportunity_stages(id),
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX stage_history_opp ON opportunity_stage_history (opportunity_id, at);

-- Which documents each procurement type normally asks for. Configuration, editable; copied per opportunity.
CREATE TABLE requirement_templates (
  id TEXT PRIMARY KEY,
  procurement_type TEXT NOT NULL,     -- 'all' or a procurement_type
  category TEXT NOT NULL CHECK (category IN ('company','tender')),
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- Per-opportunity checklist. Nothing here is ever ticked automatically by a stage change.
CREATE TABLE procurement_requirements (
  id TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'tender' CHECK (category IN ('company','tender')),
  status TEXT NOT NULL DEFAULT 'required'
    CHECK (status IN ('not_required','required','missing','uploaded','under_review','verified','rejected','expired')),
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  expires_on TEXT,
  note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX requirements_opp ON procurement_requirements (opportunity_id);

-- Points found while loading records that a person must confirm ("Data to confirm" in the prototype).
CREATE TABLE data_quality_flags (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  note TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolution TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX dq_entity ON data_quality_flags (entity_type, entity_id);

-- ───────────────────────── contracts & finance ─────────────────────────
CREATE TABLE contracts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  opportunity_id TEXT REFERENCES opportunities(id) ON DELETE SET NULL,
  reference TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  client_name TEXT NOT NULL,
  value_minor INTEGER,                 -- signed value; NULL until an authorised user enters it
  currency TEXT NOT NULL DEFAULT 'UGX',
  start_on TEXT,
  end_on TEXT,
  manager_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  location TEXT NOT NULL DEFAULT '',
  retention_bp INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','completed','terminated')),
  data_status TEXT NOT NULL DEFAULT 'verified' CHECK (data_status IN ('verified','unverified','demo')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX contracts_company ON contracts (company_id);

CREATE TABLE contract_milestones (
  id TEXT PRIMARY KEY,
  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_on TEXT,
  amount_minor INTEGER,                -- expected instalment; an expectation, never cash
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','due','delivered','accepted')),
  completed_on TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX milestones_contract ON contract_milestones (contract_id);

CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE RESTRICT,
  milestone_id TEXT REFERENCES contract_milestones(id) ON DELETE SET NULL,
  number TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  issued_on TEXT NOT NULL,
  due_on TEXT,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('draft','issued','part_paid','paid','void')),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (company_id, number)
);

-- Money actually received. Counts as cash only once Finance has confirmed it against evidence.
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE RESTRICT,
  invoice_id TEXT REFERENCES invoices(id) ON DELETE SET NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  received_on TEXT NOT NULL,
  evidence_ref TEXT NOT NULL DEFAULT '',          -- bank reference / receipt number
  evidence_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded','confirmed','rejected')),
  note TEXT NOT NULL DEFAULT '',
  recorded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  confirmed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at TEXT
);
CREATE INDEX payments_contract ON payments (contract_id);

CREATE TABLE budgets (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  contract_id TEXT REFERENCES contracts(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'UGX',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','closed')),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Expenditure, commitments and pending obligations. Management reporting, not a ledger of record.
CREATE TABLE financial_transactions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('expense','income','commitment','obligation')),
  category TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  contract_id TEXT REFERENCES contracts(id) ON DELETE SET NULL,
  budget_id TEXT REFERENCES budgets(id) ON DELETE SET NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'UGX',
  occurred_on TEXT,
  due_on TEXT,
  payee TEXT NOT NULL DEFAULT '',
  owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','paid','void')),
  approval_status TEXT NOT NULL DEFAULT 'not_required' CHECK (approval_status IN ('not_required','pending','approved','rejected')),
  evidence_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT '',
  data_status TEXT NOT NULL DEFAULT 'verified' CHECK (data_status IN ('verified','unverified','demo')),
  recorded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX fin_company_kind ON financial_transactions (company_id, kind, status);

-- Conversion is explicit: a rate, its date and where it came from. Stored as a decimal string.
CREATE TABLE exchange_rates (
  id TEXT PRIMARY KEY,
  base_currency TEXT NOT NULL,
  quote_currency TEXT NOT NULL,
  rate TEXT NOT NULL,
  as_of TEXT NOT NULL,
  source TEXT NOT NULL,
  entered_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (base_currency, quote_currency, as_of)
);

-- ───────────────────────── projects, tasks, approvals ─────────────────────────
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES companies(id) ON DELETE RESTRICT,   -- NULL = whole group
  title TEXT NOT NULL,
  why TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'idea' CHECK (stage IN ('idea','scoping','building','pilot','live')),
  lead_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  next_step TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Tasks double as the action register: every pending operational matter has an owner, a date and a history.
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Task',
  counterpart TEXT NOT NULL DEFAULT '',          -- client / external party
  related_type TEXT NOT NULL DEFAULT '',
  related_id TEXT NOT NULL DEFAULT '',
  owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  owner_label TEXT NOT NULL DEFAULT '',          -- named in a report but not yet a person in the system
  priority TEXT NOT NULL DEFAULT 'watch' CHECK (priority IN ('routine','watch','critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','waiting','blocked','closed')),
  opened_on TEXT NOT NULL,
  due_on TEXT,
  closed_on TEXT,
  requires_approval INTEGER NOT NULL DEFAULT 0,
  gap_note TEXT NOT NULL DEFAULT '',
  data_status TEXT NOT NULL DEFAULT 'verified' CHECK (data_status IN ('verified','unverified','demo')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX tasks_company_status ON tasks (company_id, status);
CREATE INDEX tasks_owner ON tasks (owner_user_id);
CREATE INDEX tasks_due ON tasks (due_on);

CREATE TABLE task_assignments (            -- assignment history, including reassignment
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','collaborator')),
  assigned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  assigned_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  unassigned_at TEXT
);
CREATE INDEX task_assignments_task ON task_assignments (task_id);

CREATE TABLE task_dependencies (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  depends_on_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, depends_on_task_id)
);

CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  author_label TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  on_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX comments_entity ON comments (entity_type, entity_id, created_at);

CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  decision_type TEXT NOT NULL DEFAULT 'operational'
    CHECK (decision_type IN ('bid_no_bid','proposal_submission','budget','expenditure','contract_change','milestone','operational')),
  supporting_info TEXT NOT NULL DEFAULT '',
  related_type TEXT NOT NULL DEFAULT '',
  related_id TEXT NOT NULL DEFAULT '',
  requester_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  requester_label TEXT NOT NULL DEFAULT '',
  approver_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','under_review','approved','rejected','returned')),
  decision_comment TEXT NOT NULL DEFAULT '',
  decided_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  raised_on TEXT,
  due_on TEXT,
  submitted_at TEXT,
  decided_at TEXT,
  idempotency_key TEXT UNIQUE,                   -- a retried decision can never be applied twice
  data_status TEXT NOT NULL DEFAULT 'verified' CHECK (data_status IN ('verified','unverified','demo')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX approvals_company_status ON approvals (company_id, status);

-- A named request from an executive with the questions it asked (the "drone dossier" pattern).
CREATE TABLE executive_requests (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  requester_label TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  asks_json TEXT NOT NULL DEFAULT '[]',
  source_json TEXT NOT NULL DEFAULT '{}',        -- the originating message, kept for reference
  answered_at TEXT,
  data_status TEXT NOT NULL DEFAULT 'verified' CHECK (data_status IN ('verified','unverified','demo'))
);

CREATE TABLE executive_request_items (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES executive_requests(id) ON DELETE CASCADE,
  counterpart TEXT NOT NULL,
  opportunity_id TEXT REFERENCES opportunities(id) ON DELETE SET NULL,
  submission TEXT NOT NULL DEFAULT '',
  current_status TEXT NOT NULL DEFAULT '',
  responses TEXT NOT NULL DEFAULT '',
  outstanding TEXT NOT NULL DEFAULT '',
  next_steps TEXT NOT NULL DEFAULT '',
  owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE weekly_updates (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  period_label TEXT NOT NULL,
  period_end TEXT NOT NULL,
  author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  author_label TEXT NOT NULL DEFAULT '',
  progress TEXT NOT NULL DEFAULT '',
  issues TEXT NOT NULL DEFAULT '',
  next_steps TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'form' CHECK (source IN ('form','report','email')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX updates_company ON weekly_updates (company_id, period_end);

-- ───────────────────────── documents (metadata here, bytes in a private R2 bucket) ─────────────────────────
CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'general',
  related_type TEXT NOT NULL DEFAULT '',
  related_id TEXT NOT NULL DEFAULT '',
  confidentiality TEXT NOT NULL DEFAULT 'company' CHECK (confidentiality IN ('company','finance','executive')),
  current_version_id TEXT,
  retention_until TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
);
CREATE INDEX documents_company ON documents (company_id);
CREATE INDEX documents_related ON documents (related_type, related_id);

CREATE TABLE document_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  scan_status TEXT NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending','clean','infected','skipped')),
  issued_on TEXT,
  expires_on TEXT,
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ───────────────────────── notifications, activity, audit ─────────────────────────
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id TEXT REFERENCES companies(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  related_type TEXT NOT NULL DEFAULT '',
  related_id TEXT NOT NULL DEFAULT '',
  read_at TEXT,
  email_status TEXT NOT NULL DEFAULT 'not_sent' CHECK (email_status IN ('not_sent','queued','sent','failed','skipped')),
  email_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX notifications_user ON notifications (user_id, read_at);

CREATE TABLE notification_preferences (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  in_app INTEGER NOT NULL DEFAULT 1,
  email INTEGER NOT NULL DEFAULT 1,
  digest INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, kind)
);

-- Human-readable stream shown in the dashboard. seq gives every client a cheap "has anything changed" cursor.
CREATE TABLE activity_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_label TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'bid',
  origin TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','automation','import')),
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX activity_company_at ON activity_events (company_id, at);

-- Append-only record of every change: who, what, before and after. The API never updates or deletes rows here.
CREATE TABLE audit_logs (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  reason TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','automation','import')),
  request_id TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX audit_entity ON audit_logs (entity_type, entity_id, seq);
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;
CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;

-- ───────────────────────── automation & integrations ─────────────────────────
CREATE TABLE automation_rules (
  id TEXT PRIMARY KEY,                -- slug
  name TEXT NOT NULL,
  trigger TEXT NOT NULL,
  schedule TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  owner_role TEXT NOT NULL DEFAULT 'sysadmin',
  config_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE automation_runs (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL UNIQUE,          -- rule + period: a retry cannot act twice
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','succeeded','failed','skipped')),
  attempt INTEGER NOT NULL DEFAULT 1,
  summary_json TEXT NOT NULL DEFAULT '{}',
  error TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT
);

CREATE TABLE integrations (
  id TEXT PRIMARY KEY,                -- slug: email, egp, outlook
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_configured' CHECK (status IN ('not_configured','configured','disabled','error')),
  config_json TEXT NOT NULL DEFAULT '{}',          -- never secrets: those live in Worker secrets
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Used inside write batches: inserting ok = 0 violates the CHECK and rolls the whole batch back.
-- This is how optimistic-concurrency and "decide once" guards are made atomic on D1.
CREATE TABLE write_guards (ok INTEGER NOT NULL CHECK (ok = 1));
