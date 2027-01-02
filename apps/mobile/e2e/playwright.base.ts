/** What both modes have in common. Each mode has its own config, because each needs its own build. */

import path from 'node:path';
import { devices, type PlaywrightTestConfig } from '@playwright/test';

export const APP_DIR = path.resolve(__dirname, '..');

// `npm run e2e:*` runs from apps/mobile, and the config says so for anything else.
export function config(mode: 'personal' | 'server', port: number, webServer: PlaywrightTestConfig['webServer']): PlaywrightTestConfig {
  return {
    testDir: path.join(__dirname, 'tests', mode),
    outputDir: path.join(__dirname, '.results', mode),
    timeout: 60_000,
    expect: { timeout: 10_000 },
    fullyParallel: true,
    forbidOnly: Boolean(process.env.CI),
    // A test that passes only sometimes is a fault to look at, so nothing is tried again.
    retries: 0,
    // Software drawing of the map takes a whole processor for each page.
    workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 2,
    reporter: [['list'], ['html', { open: 'never', outputFolder: path.join(__dirname, '.report', mode) }]],
    use: {
      ...devices['iPhone 15'],
      // The app's own screen is the whole phone; the preset leaves room for Safari's bars.
      viewport: { width: 393, height: 852 },
      defaultBrowserType: 'chromium',
      browserName: 'chromium',
      // Without a graphics card Chromium draws the map (WebGL) in software.
      launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
      baseURL: `http://127.0.0.1:${port}`,
      locale: 'en-US',
      timezoneId: 'America/Los_Angeles',
      trace: 'retain-on-failure',
      screenshot: 'only-on-failure',
    },
    webServer,
  };
}
