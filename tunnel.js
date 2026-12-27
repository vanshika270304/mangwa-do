// Opens a temporary public link to this laptop. The link changes every time this starts.
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const file = join(import.meta.dirname, 'data', 'public-url.txt');
mkdirSync(join(import.meta.dirname, 'data'), { recursive: true });
rmSync(file, { force: true });
const exe = 'C:/Program Files (x86)/cloudflared/cloudflared.exe';
const child = spawn(exe, ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:4320'], { stdio: ['ignore', 'ignore', 'pipe'] });
let log = '';
child.stderr.on('data', (d) => {
  log = (log + d).slice(-8000);
  const url = log.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0];
  if (url && url !== 'https://api.trycloudflare.com') { writeFileSync(file, url); console.log(url); log = ''; }
});
const stop = () => { rmSync(file, { force: true }); child.kill(); process.exit(); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
child.on('exit', (code) => { rmSync(file, { force: true }); console.log('Tunnel closed', code); process.exit(1); });
