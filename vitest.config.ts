import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers';
import { defineConfig } from 'vitest/config';

// Tests run inside the real Workers runtime against an isolated, in-memory D1 database.
export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      main: './src/worker/index.ts',
      miniflare: {
        compatibilityDate: '2026-08-01',
        compatibilityFlags: ['nodejs_compat'],
        d1Databases: ['DB'],
        r2Buckets: ['DOCS'],
        bindings: { ENVIRONMENT: 'local', DEV_AUTH: '1', TEST_MIGRATIONS: await readD1Migrations('./migrations') },
      },
    }),
  ],
  test: { include: ['test/**/*.test.ts'], setupFiles: ['./test/setup.ts'] },
}));
