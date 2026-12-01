// Orchestrates the "real phone" checks with ONE emulator instance:
//   emulators (auth, firestore, storage) → seed → production build (emulator config) → gzip static server
//   → layout checks (Playwright) and/or Lighthouse + bundle budgets.
// Usage: node e2e/run.ts [mobile] [perf]      (no args = both)
// Env: E2E_SKIP_BUILD=1 reuses e2e/.build, E2E_GREP / E2E_ARGS filter or extend the Playwright run, FIREBASE_CLI overrides the firebase command, CHROME_PATH a Chrome binary.
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE_URL, BUILD_DIR, BUILD_ENV, E2E_DIR, HOST, PORTS, PROJECT_ID, REPO_DIR, WEB_DIR } from './env.ts';
import { seed } from './seed.ts';

const args = process.argv.slice(2);
const suites = args.length ? args : ['mobile', 'perf'];
const children: ChildProcess[] = [];
const t0 = Date.now();
const log = (m: string) => console.log(`[e2e ${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);

function run(cmd: string, argv: string[], opts: { env?: Record<string, string>; cwd?: string; background?: boolean; quiet?: boolean } = {}): Promise<number> & { child: ChildProcess } {
  const child = spawn(cmd, argv, {
    cwd: opts.cwd ?? WEB_DIR,
    env: { ...process.env, ...opts.env },
    stdio: opts.quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    detached: !!opts.background, // own process group so we can kill the whole tree
  });
  let buf = '';
  if (opts.quiet) {
    child.stdout?.on('data', (d) => (buf += d));
    child.stderr?.on('data', (d) => (buf += d));
  }
  if (opts.background) children.push(child);
  const p = new Promise<number>((resolve) =>
    child.on('exit', (code) => {
      if (code && opts.quiet && !opts.background) console.error(buf.slice(-4000));
      resolve(code ?? 1);
    }),
  ) as Promise<number> & { child: ChildProcess };
  p.child = child;
  return p;
}

async function up(url: string, timeoutMs: number, what: string) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw new Error(`${what} did not start (${url})`);
}

function cleanup() {
  for (const c of children) {
    try {
      if (c.pid) process.kill(-c.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
  }
}
process.on('SIGINT', () => (cleanup(), process.exit(130)));
process.on('SIGTERM', () => (cleanup(), process.exit(143)));

async function main(): Promise<number> {
  // Emulator project dir: the repo's real Firestore rules + a test-only Storage rules file
  // (the repo storage.rules use firestore.exists() lookups which hang in the Storage emulator).
  const emuDir = join(E2E_DIR, '.emu');
  mkdirSync(emuDir, { recursive: true });
  copyFileSync(join(REPO_DIR, 'firestore.rules'), join(emuDir, 'firestore.rules'));
  copyFileSync(join(E2E_DIR, 'storage.test.rules'), join(emuDir, 'storage.rules'));
  writeFileSync(
    join(emuDir, 'firebase.json'),
    JSON.stringify({
      firestore: { rules: 'firestore.rules' },
      storage: { rules: 'storage.rules' },
      emulators: {
        auth: { port: PORTS.auth, host: HOST },
        firestore: { port: PORTS.firestore, host: HOST, websocketPort: PORTS.websocket },
        storage: { port: PORTS.storage, host: HOST },
        hub: { port: PORTS.hub, host: HOST },
        logging: { port: PORTS.logging, host: HOST },
        ui: { enabled: false },
        singleProjectMode: true,
      },
    }),
  );

  const reuse = await fetch(`http://${HOST}:${PORTS.firestore}/`).then(() => true, () => false);
  if (reuse) log('emulators already running – reusing them');
  else {
    const [cmd, ...pre] = (process.env.FIREBASE_CLI ?? 'npx -y firebase-tools@14').split(' ');
    log('starting emulators');
    const emu = run(cmd, [...pre, 'emulators:start', '--project', PROJECT_ID, '--only', 'auth,firestore,storage'], { cwd: emuDir, background: true, quiet: true });
    void emu.then((code) => code && log(`emulators exited with ${code}`));
  }

  const build =
    process.env.E2E_SKIP_BUILD && existsSync(join(BUILD_DIR, 'index.html'))
      ? Promise.resolve(0)
      : (log('building app (emulator config)'), run('npx', ['vite', 'build', '--manifest', '--outDir', BUILD_DIR, '--emptyOutDir', '--logLevel', 'warn'], { env: BUILD_ENV, quiet: true }));

  await Promise.all([up(`http://${HOST}:${PORTS.firestore}/`, 120_000, 'Firestore emulator'), up(`http://${HOST}:${PORTS.auth}/`, 120_000, 'Auth emulator'), up(`http://${HOST}:${PORTS.storage}/`, 120_000, 'Storage emulator')]);
  log('emulators up – seeding');
  await seed();
  if ((await build) !== 0) throw new Error('build failed');
  log('build ready – starting static server');
  run('node', ['e2e/serve.ts', BUILD_DIR, String(PORTS.preview)], { background: true, quiet: true });
  await up(BASE_URL, 30_000, 'static server');

  let failed = 0;
  if (suites.includes('mobile')) {
    log('layout checks (Playwright)');
    const code = await run('npx', ['playwright', 'test', '-c', 'e2e/playwright.config.ts', ...(process.env.E2E_GREP ? ['-g', process.env.E2E_GREP] : []), ...(process.env.E2E_ARGS ? process.env.E2E_ARGS.split(' ') : [])]);
    log(`layout checks ${code ? 'FAILED' : 'passed'}`);
    failed += code ? 1 : 0;
  }
  if (suites.includes('perf')) {
    log('bundle budget');
    const size = await run('node', ['e2e/bundle-size.ts', BUILD_DIR]);
    failed += size ? 1 : 0;
    log('Lighthouse (mobile, throttled)');
    const code = await run('node', ['e2e/perf.ts']);
    log(`performance ${code || size ? 'FAILED' : 'passed'}`);
    failed += code ? 1 : 0;
  }
  return failed ? 1 : 0;
}

main()
  .then((code) => {
    log(code ? 'FAILED' : 'all checks passed');
    cleanup();
    process.exit(code);
  })
  .catch((e) => {
    console.error(e);
    cleanup();
    process.exit(1);
  });
