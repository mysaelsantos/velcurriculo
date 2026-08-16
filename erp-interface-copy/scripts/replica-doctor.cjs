const { spawnSync } = require('node:child_process');
const path = require('node:path');

const script = path.join(__dirname, 'replica-preflight.cjs');
const result = spawnSync(process.execPath, [script, ...process.argv.slice(2)], {
  cwd: process.cwd(),
  stdio: 'inherit',
});

process.exit(result.status || 0);
