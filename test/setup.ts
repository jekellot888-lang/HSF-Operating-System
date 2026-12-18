import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

// Fresh schema for every test file. Fixtures are synthetic: no company records are used in tests.
await applyD1Migrations((env as unknown as { DB: D1Database }).DB, (env as unknown as { TEST_MIGRATIONS: never }).TEST_MIGRATIONS);
