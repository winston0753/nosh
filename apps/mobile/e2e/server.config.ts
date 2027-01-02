import { defineConfig } from '@playwright/test';
import { APP_DIR, config } from './playwright.base';

const PORT = 8151;
const API_PORT = Number(process.env.E2E_API_PORT ?? 8152);
const API = `http://127.0.0.1:${API_PORT}`;

export default defineConfig(
  config('server', PORT, [
    // One that `npm run e2e:api -- start` left running is used as it is, which saves the preparation.
    {
      name: 'API', command: 'bash e2e/server/local-api.sh run', cwd: APP_DIR, url: `${API}/health/ready`, timeout: 180_000,
      reuseExistingServer: true, stdout: 'pipe', env: { E2E_API_PORT: String(API_PORT) },
    },
    { name: 'page', command: `node e2e/web/serve.mjs server ${PORT} ${API}`, cwd: APP_DIR, url: `http://127.0.0.1:${PORT}`, reuseExistingServer: false },
  ]),
);
