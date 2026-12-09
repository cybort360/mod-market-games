// Development: rebuilds the client bundle on change and restarts the server on change.
import { spawn } from 'node:child_process';

const procs = [
  spawn(process.execPath, ['scripts/build-client.ts', '--watch'], { stdio: 'inherit' }),
  spawn(process.execPath, ['--watch-path=src', 'src/server/main.ts'], { stdio: 'inherit', env: { ...process.env, NODE_ENV: process.env.NODE_ENV ?? 'development' } }),
];
const stop = () => { for (const p of procs) p.kill('SIGTERM'); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => { if (code) { console.error(`dev process exited with ${code}`); stop(); } });
