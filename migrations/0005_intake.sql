CREATE TABLE watch_sources (
 source TEXT PRIMARY KEY, attempted TEXT NOT NULL, checked TEXT, state TEXT NOT NULL, scanned INTEGER NOT NULL DEFAULT 0,
 accepted INTEGER NOT NULL DEFAULT 0, detail TEXT NOT NULL DEFAULT ''
);
CREATE TABLE watch_notices (
 id TEXT PRIMARY KEY, source TEXT NOT NULL, source_key TEXT NOT NULL, title TEXT NOT NULL,
 buyer TEXT NOT NULL, url TEXT NOT NULL, deadline TEXT, published TEXT, category TEXT NOT NULL,
 private_company TEXT REFERENCES companies(id), seen TEXT NOT NULL, changed TEXT NOT NULL,
 UNIQUE(source,source_key)
);
CREATE TABLE watch_rules (
 company_id TEXT PRIMARY KEY REFERENCES companies(id), phrases TEXT NOT NULL, department TEXT NOT NULL REFERENCES roles(id)
);
CREATE TABLE watch_reviews (
 id TEXT PRIMARY KEY, notice_id TEXT NOT NULL REFERENCES watch_notices(id), company_id TEXT NOT NULL REFERENCES companies(id),
 department TEXT NOT NULL REFERENCES roles(id), reviewer TEXT REFERENCES users(id), due TEXT,
 reason TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'matched'
 CHECK(status IN ('matched','assigned','submitted','approved','rejected','returned','dismissed','tracked')),
 approval_id TEXT REFERENCES approvals(id), opportunity_id TEXT REFERENCES opportunities(id), version INTEGER NOT NULL DEFAULT 1,
 updated TEXT NOT NULL, UNIQUE(notice_id, company_id)
);
CREATE INDEX review_queue ON watch_reviews(company_id, status, due);
CREATE INDEX notice_date ON watch_notices(deadline,seen);
CREATE TABLE watch_lease (id INTEGER PRIMARY KEY, started TEXT NOT NULL);
CREATE TRIGGER review_decision AFTER UPDATE OF status ON approvals
WHEN NEW.related_type='watch' AND NEW.status IN ('approved','returned','rejected')
BEGIN
 UPDATE watch_reviews SET status=NEW.status,version=version+1,updated=NEW.decided_at
 WHERE id=NEW.related_id AND company_id=NEW.company_id AND approval_id=NEW.id AND status='submitted';
END;
