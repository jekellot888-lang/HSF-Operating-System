CREATE TABLE IF NOT EXISTS notice_cache (source TEXT PRIMARY KEY, checked_at TEXT NOT NULL, payload TEXT NOT NULL);
CREATE UNIQUE INDEX ppda_once ON opportunities(company_id,source_url) WHERE substr(source_url,1,60) = 'https://gpp.ppda.go.ug/public/bid-invitations/tender-notice/';
