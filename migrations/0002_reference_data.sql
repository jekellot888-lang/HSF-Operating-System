-- Reference data that the application logic depends on. Safe for every environment.

INSERT INTO opportunity_stages (id, name, position, win_weight_bp, is_terminal) VALUES
  ('opp',  'Opportunity',     1, 1000, 0),
  ('prep', 'Bid preparation', 2, 2500, 0),
  ('sub',  'Submitted',       3, 4000, 0),
  ('eval', 'Evaluation',      4, 6000, 0),
  ('won',  'Awarded',         5, 10000, 1),
  ('lost', 'Lost',            6, 0, 1);

INSERT INTO opportunity_stage_transitions (from_stage, to_stage) VALUES
  ('opp','prep'), ('opp','lost'),
  ('prep','sub'), ('prep','opp'), ('prep','lost'),
  ('sub','eval'), ('sub','lost'),
  ('eval','won'), ('eval','lost');

INSERT INTO roles (id, name, description) VALUES
  ('chairman',    'Chairman / Executive',  'Group-wide visibility, executive reporting, major approvals, authorised financial access.'),
  ('sysadmin',    'System Administrator',  'User provisioning, configuration, logs and integrations. No financial visibility by default.'),
  ('finance',     'Finance',               'Budgets, payments, invoices, expenditure and reconciliation.'),
  ('bizdev',      'Business Development',  'Opportunity creation, follow-ups, proposal progress and commercial reporting.'),
  ('procurement', 'Procurement',           'Tender qualification, compliance checklists, deadlines and submissions.'),
  ('operations',  'Operations / Projects', 'Milestones, deliveries, implementation updates and issue management.'),
  ('staff',       'General Staff',         'Assigned tasks, permitted documents, progress updates and requests.');

INSERT INTO permissions (id, description) VALUES
  ('opportunity.view',   'See opportunities and their checklists'),
  ('opportunity.create', 'Create opportunities'),
  ('opportunity.edit',   'Edit opportunity fields and checklists'),
  ('opportunity.move',   'Move an opportunity between stages'),
  ('requirement.verify', 'Mark a checklist document verified or rejected'),
  ('task.view',          'See tasks and the action register'),
  ('task.create',        'Create tasks and matters'),
  ('task.edit',          'Update, assign and close tasks'),
  ('approval.view',      'See approval requests'),
  ('approval.request',   'Raise an approval request'),
  ('approval.decide',    'Approve, reject or return an approval request'),
  ('update.view',        'Read weekly updates'),
  ('update.submit',      'Submit a weekly update'),
  ('contract.view',      'See contracts and delivery status'),
  ('contract.edit',      'Create and edit contracts and milestones'),
  ('finance.view',       'See contract values, payments, budgets and obligations'),
  ('finance.edit',       'Record payments, expenditure and budgets'),
  ('finance.confirm',    'Confirm a recorded payment as received'),
  ('document.view',      'See and download permitted documents'),
  ('document.upload',    'Upload documents'),
  ('report.export',      'Export reports'),
  ('audit.view',         'Read the audit log'),
  ('user.admin',         'Invite, deactivate and assign roles to users'),
  ('system.admin',       'Configure workflows, automations and integrations');

-- Role → permission matrix (docs/PERMISSIONS.md is generated from the same list in src/shared/permissions.ts)
INSERT INTO role_permissions (role_id, permission_id) VALUES
  ('chairman','opportunity.view'), ('chairman','opportunity.move'), ('chairman','task.view'), ('chairman','task.create'), ('chairman','task.edit'),
  ('chairman','approval.view'), ('chairman','approval.request'), ('chairman','approval.decide'), ('chairman','update.view'),
  ('chairman','contract.view'), ('chairman','finance.view'), ('chairman','document.view'), ('chairman','report.export'), ('chairman','audit.view'),

  ('sysadmin','opportunity.view'), ('sysadmin','task.view'), ('sysadmin','approval.view'), ('sysadmin','update.view'),
  ('sysadmin','audit.view'), ('sysadmin','user.admin'), ('sysadmin','system.admin'),

  ('finance','opportunity.view'), ('finance','task.view'), ('finance','task.create'), ('finance','task.edit'),
  ('finance','approval.view'), ('finance','approval.request'), ('finance','update.view'), ('finance','update.submit'),
  ('finance','contract.view'), ('finance','contract.edit'), ('finance','finance.view'), ('finance','finance.edit'), ('finance','finance.confirm'),
  ('finance','document.view'), ('finance','document.upload'), ('finance','report.export'),

  ('bizdev','opportunity.view'), ('bizdev','opportunity.create'), ('bizdev','opportunity.edit'), ('bizdev','opportunity.move'),
  ('bizdev','task.view'), ('bizdev','task.create'), ('bizdev','task.edit'), ('bizdev','approval.view'), ('bizdev','approval.request'),
  ('bizdev','update.view'), ('bizdev','update.submit'), ('bizdev','contract.view'), ('bizdev','document.view'), ('bizdev','document.upload'), ('bizdev','report.export'),

  ('procurement','opportunity.view'), ('procurement','opportunity.create'), ('procurement','opportunity.edit'), ('procurement','opportunity.move'),
  ('procurement','requirement.verify'), ('procurement','task.view'), ('procurement','task.create'), ('procurement','task.edit'),
  ('procurement','approval.view'), ('procurement','approval.request'), ('procurement','update.view'), ('procurement','update.submit'),
  ('procurement','contract.view'), ('procurement','document.view'), ('procurement','document.upload'),

  ('operations','opportunity.view'), ('operations','task.view'), ('operations','task.create'), ('operations','task.edit'),
  ('operations','approval.view'), ('operations','approval.request'), ('operations','update.view'), ('operations','update.submit'),
  ('operations','contract.view'), ('operations','contract.edit'), ('operations','document.view'), ('operations','document.upload'),

  ('staff','opportunity.view'), ('staff','task.view'), ('staff','task.edit'), ('staff','approval.view'), ('staff','approval.request'),
  ('staff','update.view'), ('staff','update.submit'), ('staff','document.view');

-- Default document requirements per procurement type (Uganda public procurement context). Editable configuration:
-- a new opportunity copies the matching rows as 'required', and each row can be set to 'not_required'.
INSERT INTO requirement_templates (id, procurement_type, category, name, sort_order) VALUES
  ('rt-c-inc',  'all', 'company', 'Certificate of incorporation', 10),
  ('rt-c-tl',   'all', 'company', 'Trading licence', 20),
  ('rt-c-tax',  'all', 'company', 'URA tax clearance', 30),
  ('rt-c-nssf', 'all', 'company', 'NSSF clearance', 40),
  ('rt-c-ppda', 'all', 'company', 'PPDA register of providers', 50),
  ('rt-c-acc',  'all', 'company', 'Audited accounts (3 yrs)', 60),
  ('rt-t-sec',  'all', 'tender',  'Bid security', 110),
  ('rt-t-sub',  'all', 'tender',  'Bid submission sheet', 120),
  ('rt-t-poa',  'all', 'tender',  'Power of attorney', 130),
  ('rt-t-prc',  'all', 'tender',  'Price schedule', 140),
  ('rt-s-spec', 'supplies', 'tender', 'Specs compliance sheet', 210),
  ('rt-s-mfr',  'supplies', 'tender', 'Manufacturer authorisation', 220),
  ('rt-s-del',  'supplies', 'tender', 'Delivery schedule', 230),
  ('rt-w-meth', 'works', 'tender', 'Method statement', 210),
  ('rt-w-eqp',  'works', 'tender', 'Equipment list', 220),
  ('rt-w-cvs',  'works', 'tender', 'Key staff CVs', 230),
  ('rt-w-site', 'works', 'tender', 'Site visit certificate', 240),
  ('rt-k-tech', 'consult', 'tender', 'Technical proposal', 210),
  ('rt-k-cvs',  'consult', 'tender', 'Key expert CVs', 220),
  ('rt-k-meth', 'consult', 'tender', 'Methodology & work plan', 230),
  ('rt-k-refs', 'consult', 'tender', 'Firm references', 240),
  ('rt-v-tech', 'services', 'tender', 'Technical proposal', 210),
  ('rt-v-staf', 'services', 'tender', 'Staffing plan', 220),
  ('rt-v-refs', 'services', 'tender', 'Service references', 230);

-- Automations are specified here and stay disabled until each one is built, tested and switched on (Phase 4).
INSERT INTO automation_rules (id, name, trigger, schedule, enabled, owner_role) VALUES
  ('new-opportunity',     'New opportunity: reference, checklist, notify', 'event:opportunity.created', '', 1, 'procurement'),
  ('deadline-monitor',    'Deadline monitoring and escalation',            'cron', '0 4 * * *', 0, 'procurement'),
  ('approval-routing',    'Approval routing',                              'event:approval.submitted', '', 0, 'chairman'),
  ('overdue-tasks',       'Overdue task reminders',                        'cron', '0 4 * * *', 0, 'operations'),
  ('weekly-exec-report',  'Weekly executive report',                       'cron', '0 14 * * 5', 0, 'chairman'),
  ('budget-alerts',       'Budget threshold alerts',                       'cron', '0 4 * * *', 0, 'finance'),
  ('document-expiry',     'Document expiry alerts',                        'cron', '0 4 * * *', 0, 'procurement'),
  ('procurement-followup','Procurement follow-ups',                        'cron', '0 4 * * 1', 0, 'bizdev');

INSERT INTO integrations (id, name, status) VALUES
  ('email',   'Transactional email provider', 'not_configured'),
  ('egp',     'Uganda eGP tender discovery',  'not_configured'),
  ('outlook', 'Microsoft 365 calendar',       'not_configured');
