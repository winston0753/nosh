/**
 * Builds the app for the browser tests: `node e2e/web/build.mjs personal` or `server`, into e2e/.dist/<mode>.
 * The same bundle as `expo export --platform web`, with the stand-ins of ./metro.js.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODES = {
  /** Everything on the phone (D051). */
  personal: {},
  /** The same screens with an account on the local API (D074), which the test server passes /v1 on to. */
  server: { EXPO_PUBLIC_NOSH_SOURCE: 'server', EXPO_PUBLIC_API_URL: '', EXPO_PUBLIC_PRIVACY_POLICY_URL: 'https://privacy.example/' },
};

const mode = process.argv[2];
if (!MODES[mode]) {
  console.error(`Usage: node e2e/web/build.mjs ${Object.keys(MODES).join('|')}`);
  process.exit(2);
}
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(app, 'e2e/.dist', mode);

// Nothing from this shell or from .env.local: a build for tests must not know a real server.
const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('EXPO_PUBLIC_') && name !== 'EAS_BUILD'));
const env = { ...inherited, EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', CI: '1', NOSH_E2E: '1', EXPO_PUBLIC_NOSH_MODE: 'personal', ...MODES[mode] };

rmSync(out, { recursive: true, force: true });
// --clear: the values of EXPO_PUBLIC_* are part of the compiled files that Metro would keep.
const { status } = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--clear', '--output-dir', out], { cwd: app, env, stdio: 'inherit' });
if (status !== 0) process.exit(status ?? 1);
cpSync(path.join(app, 'node_modules/canvaskit-wasm/bin/full/canvaskit.wasm'), path.join(out, 'canvaskit.wasm'));

// A phone's screen has one size, and a part of the app that is not a list never scrolls. In a browser, what the app
// keeps beside the screen (the other tabs, the next paintings) makes the page wider than the screen: phone emulation
// then zooms out and lays out sheets at that size. And `overflow: hidden` still scrolls when something inside gets the
// focus or is looked for, which puts two tabs on one picture. `clip` does neither.
const PAGE = `
    <style id="like-a-phone">
      html, body, #root { overflow: clip; max-width: 100vw; }
      [class*="css-view-"].r-overflow-1udh08x { overflow: clip !important; }
    </style>
  </head>`;
const index = path.join(out, 'index.html');
const html = readFileSync(index, 'utf8'); // fails here, not in every test, if there is no page
const phoneLike = html
  .replace(/<meta name="viewport"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1" />')
  .replace(/\n\s*<\/head>/, () => PAGE);
if (!phoneLike.includes('minimum-scale=1') || !phoneLike.includes('like-a-phone')) throw new Error('The page of the build is not what this script expects.');
writeFileSync(index, phoneLike);
