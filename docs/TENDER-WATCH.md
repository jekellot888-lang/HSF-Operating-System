# Tender watch • local and hosted operation

## Start and verify

Use npm run db:migrate:local on existing installations. Keep the local app on loopback. Run npm run dev -- --host 127.0.0.1 --port 5173. The local Vite process checks sources at startup and every hour while running, even if no browser tab is open. Staging and production have an hourly Worker trigger at minute 10. They require deployment and their own migrated D1 database. No background checks run on a sleeping PC.

Under Tender watch, check the last successful time in Kampala for each source. Check now is available to procurement, business development and system administration. Scans have a one-minute manual cooldown. PPDA responses can be cached for one hour. A failed source keeps its prior items. Stale is shown if the last success was over two hours ago.

## Coverage

- PPDA uses the Government Procurement Portal's open bid invitations for the current financial year. The calendar day is retained. Confirm the exact closing time with the buyer.
- Daily Monitor and New Vision use Google News RSS search limited to each publisher domain, up to the most recent 30 days of indexed headlines. This is discovery only. Ads in print editions, PDFs, paywalled articles and non-indexed notices may be missed. Generic headlines such as BID NOTICE need manual verification. The shortlist is filtered by tender language before applying company keywords.
- eGP 2.0 uses supplier notification email. Its site terms at https://egp.go.ug/egp/help-and-support/terms-of-use prohibit automated extraction without written authorisation. The app does not log in to the portal, collect supplier passwords or submit bids.

## Connect a Gmail supplier inbox

1. Enable eGP notifications for the intended supplier and verify delivery. Use a dedicated account. Confirm the exact sender and the company the messages belong to. This connector supports one company per mailbox.
2. An authorised Google administrator should enable the Gmail API, create an OAuth client and grant offline access to the supplier mailbox with https://www.googleapis.com/auth/gmail.readonly. Keep all credentials outside source control and chat.
3. Set GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REFRESH_TOKEN as Worker secrets. For local development use the ignored .dev.vars file in the project root. Set EGP_SENDERS to a comma-separated allowlist of verified, exact sender addresses and EGP_COMPANY to the database company id. The local demo's HSF id is co-hsf. Confirm the id separately on hosted environments.
4. Restart the local server or deploy the configured Worker. Use Check now. Verify a known alert against the portal and the expected company in the queue. An empty result is not evidence of correct delivery.

The connector reads the latest 30 sender-matched messages in 14 days. It reports partial coverage when more exist. Sender and Google DMARC checks are required. Each message is treated as one notice. Only supported labelled fields are extracted. The original message body, attachments and personalised links are not stored. A digest with many tenders, scanned ads or a change in the mail template requires additional parsing. Validate the first real samples before relying on the feed.

## Review and approval

1. Procurement or Business Development selects Alert rules, a company and a department. Replace the suggested phrases with agreed keywords. Phrases match whole words in the title or buyer. Blank rules suppress keyword matches. Supplier alerts also route to their subscribed company. Existing review records remain in the queue.
2. A match creates an in-app alert for the department, procurement, business development and oversight where provisioned. Source identifiers suppress repeated imports per company. Separate publishers may still describe the same bid. Check the original reference before proceeding.
3. Assign an active reviewer within the company and department and set a due date. The reviewer confirms details, adds a recommendation and requests an independent decision, or passes with a reason.
4. An authorised approver approves, returns with comments or rejects. Procurement or Business Development can create one linked opportunity from the approved review. The normal opportunity checklist and ownership workflow then apply. Verify subsequent changes with the buyer.

Notifications are in-app. No external email or push messages are sent. Tests use synthetic records in temporary D1 storage.
