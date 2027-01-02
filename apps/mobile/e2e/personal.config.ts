import { defineConfig } from '@playwright/test';
import { APP_DIR, config } from './playwright.base';

const PORT = 8150;

export default defineConfig(
  config('personal', PORT, { command: `node e2e/web/serve.mjs personal ${PORT}`, cwd: APP_DIR, url: `http://127.0.0.1:${PORT}`, reuseExistingServer: false }),
);
