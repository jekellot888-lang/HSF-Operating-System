ALTER TABLE watch_reviews ADD COLUMN confirmed_buyer TEXT;
ALTER TABLE watch_reviews ADD COLUMN confirmed_deadline TEXT;
CREATE INDEX watch_notice_source ON watch_notices(source, changed);
CREATE TRIGGER tracked_notice_guard BEFORE INSERT ON opportunities
WHEN NEW.source_url!='' AND EXISTS (
 SELECT 1 FROM watch_reviews r JOIN watch_notices n ON n.id=r.notice_id
 WHERE r.company_id=NEW.company_id AND n.url=NEW.source_url AND n.source!='eGP 2.0' AND r.status NOT IN ('approved')
)
BEGIN SELECT RAISE(ABORT,'notice requires approved review'); END;
