// Recreates the local database with the demonstration data. Works on Windows, macOS and Linux.
import { rmSync } from 'node:fs';
import { execSync } from 'node:child_process';
rmSync('.wrangler/state', { recursive: true, force: true });
const run = (cmd) => execSync(cmd, { stdio: 'inherit' });
run('npx wrangler d1 migrations apply DB --local');
run('npx wrangler d1 execute DB --local --file=seed/demo.sql');
console.log('\nLocal database ready. Run: npm run dev');
