// One-step start: checks Node, installs packages when needed, then runs the dev server.
// Used by `npm start` and the start-* files in the project folder. Only Node built-ins may be
// imported here, because it runs before anything is installed.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const URL_ = 'http://localhost:5173/';
const VITE = `${ROOT}node_modules/vite/bin/vite.js`;
/** Copy of the package-lock.json that was last installed, so an update triggers a reinstall. */
const INSTALLED = `${ROOT}node_modules/.tsukue-lock.json`;

function fail(msg) {
  console.error(`\n${msg}\n`);
  process.exit(1);
}

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 12)) {
  fail(`Tsukue needs Node.js 22.12 or newer, and this computer has ${process.versions.node}.\nInstall the current LTS version from https://nodejs.org and try again.`);
}

/** The page already being served on our port, or null if nothing answers. */
async function running() {
  try {
    return await (await fetch(URL_, { signal: AbortSignal.timeout(3000) })).text();
  } catch {
    return null;
  }
}

const page = await running();
if (page != null) {
  if (page.includes('<title>Tsukue')) {
    console.log(`\nTsukue is already running. Open ${URL_} in your browser.\n`);
    process.exit(0);
  }
  fail('Another program is using port 5173, which Tsukue needs. Close it and try again.');
}

const lock = readFileSync(`${ROOT}package-lock.json`, 'utf8');
if (!existsSync(VITE) || !existsSync(INSTALLED) || readFileSync(INSTALLED, 'utf8') !== lock) {
  console.log('\nInstalling packages. This happens the first time and after some updates…\n');
  // npm is a .cmd file on Windows, which Node only runs through a shell.
  const res = spawnSync('npm ci --no-audit --no-fund', { cwd: ROOT, stdio: 'inherit', shell: true });
  if (res.status !== 0) fail('Installing packages failed. Check your internet connection and try again.');
  writeFileSync(INSTALLED, lock);
}

console.log(`\nStarting Tsukue at ${URL_}\nKeep this window open while you use it. Press Ctrl+C or close the window to stop.\n`);
const server = spawn(process.execPath, [VITE], { cwd: ROOT, stdio: 'inherit' });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => server.kill(sig));
server.on('exit', (code) => process.exit(code ?? 0));
