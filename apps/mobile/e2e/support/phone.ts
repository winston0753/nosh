/** What a test does to the phone around the app: its clock, connection, storage, alerts, notifications and links. */

import path from 'node:path';
import { expect, type Page, type Request, type Route } from '@playwright/test';
import { KEYS, type NotificationPermission, type ScheduledNotification, type ShownAlert } from '../web/bridge';

const SHOTS = path.resolve(__dirname, '../screenshots');
/** An iPhone 15: the Dynamic Island and the home indicator. */
const INSETS = { top: 59, topMax: 59, bottom: 34, bottomMax: 34, left: 0, right: 0 };
const OFFLINE = 'e2e.offline';
const API = '**/v1/**';

/** Which requests to the API: part of the path ('/responses') or a test of the whole address, and the method. */
export interface ApiCall {
  path: string | RegExp;
  method?: string;
}

export interface ApiAnswer {
  status: number;
  /** One of the API's own error codes; left out, the answer looks like that of something in between. */
  code?: string;
  /** How often; afterwards the real API answers again. Always, if left out. */
  times?: number;
}

export class Phone {
  /** Links that the app opened outside itself, in order. None is ever followed. */
  readonly opened: string[] = [];
  /** What went wrong in the page, or left this computer. A test fails at its end if this is not empty. */
  readonly faults: string[] = [];

  /** Requests to the API that the page waits for. */
  private readonly waiting = new Set<Request>();

  constructor(
    readonly page: Page,
    private readonly mode: string,
  ) {}

  /** Before the app opens. The `phone` fixture calls it. */
  async prepare(now: Date): Promise<void> {
    const { page } = this;
    const context = page.context();
    page.on('pageerror', (e) => this.faults.push(`Error in the page: ${e.stack ?? e.message}`));

    page.on('request', (r) => {
      if (r.isNavigationRequest()) this.waiting.clear(); // what the page before this one waited for
      else if (new URL(r.url()).pathname.startsWith('/v1/')) this.waiting.add(r);
    });
    page.on('requestfinished', (r) => this.waiting.delete(r));
    page.on('requestfailed', (r) => this.waiting.delete(r));

    // Nothing may leave this computer, whatever the app or a library tries.
    await context.route(
      (url) => url.hostname !== '127.0.0.1' && /^https?:$/.test(url.protocol),
      (route) => {
        this.faults.push(`Request to ${route.request().url()}`);
        return route.abort();
      },
    );
    await context.exposeFunction('noshE2EOpened', (url: string) => this.opened.push(url));
    await context.addInitScript((offline) => {
      window.open = (url) => {
        void (window as unknown as { noshE2EOpened: (u: string) => void }).noshE2EOpened(String(url));
        return null;
      };
      // Tells the local API what time it is on this page.
      const real = window.fetch;
      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        if (url.origin !== location.origin || !url.pathname.startsWith('/v1/')) return real(input, init);
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        headers.set('X-E2E-Now', String(Date.now()));
        return real(input, { ...init, headers });
      };
      Object.defineProperty(navigator, 'onLine', { get: () => sessionStorage.getItem(offline) === null });
    }, OFFLINE);

    const browser = await context.newCDPSession(page);
    await browser.send('Emulation.setSafeAreaInsetsOverride', { insets: INSETS });
    await page.clock.install({ time: now });
  }

  // --- The app

  /** Starts the app, or starts it again: everything in memory is gone, everything stored is still there. */
  async open(route = '/'): Promise<void> {
    await this.page.goto(route);
  }

  /** As if the app had just been installed. Opens it again. */
  async reinstall(): Promise<void> {
    await this.page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await this.open();
  }

  // --- The clock

  /** Lets time pass at once. A timer that would have rung several times rings once, like on a phone that slept. */
  async wait(seconds: number): Promise<void> {
    await this.page.clock.fastForward(seconds * 1000);
  }

  /**
   * Goes on to a later moment, and until the app has seen it: it looks at the clock every 30 seconds. Requests are
   * answered in real time, and the app gives up on one after 20 seconds of its own clock, so this goes in small steps
   * and lets the answers arrive in between.
   */
  async waitUntil(moment: Date): Promise<void> {
    const ms = moment.getTime() - (await this.page.evaluate(() => Date.now()));
    if (ms < 0) throw new Error(`It is past ${moment.toISOString()} already.`);
    await this.answered();
    await this.page.clock.fastForward(ms);
    for (let i = 0; i < 6; i += 1) {
      await this.answered();
      await this.page.clock.fastForward(5000);
    }
    await this.answered();
  }

  /** Until no request to the API is under way, for three seconds at most: a test may hold one back on purpose. */
  private async answered(): Promise<void> {
    const end = Date.now() + 3000;
    // The app sends the next request a moment after an answer, so one quiet look is not enough.
    for (let quiet = 0; quiet < 2 && Date.now() < end; ) {
      await new Promise((done) => setTimeout(done, 50));
      quiet = this.waiting.size ? 0 : quiet + 1;
    }
  }

  // --- The connection

  /** No request reaches the API. The app itself still opens: on a phone it is not downloaded. */
  async goOffline(): Promise<void> {
    await this.page.route(API, this.cut);
    await this.page.evaluate((key) => {
      sessionStorage.setItem(key, '1');
      window.dispatchEvent(new Event('offline'));
    }, OFFLINE);
  }

  async goOnline(): Promise<void> {
    await this.page.unroute(API, this.cut);
    await this.page.evaluate((key) => {
      sessionStorage.removeItem(key);
      window.dispatchEvent(new Event('online'));
    }, OFFLINE);
  }

  private readonly cut = (route: Route) => route.abort('internetdisconnected');

  /** Answers a request to the API with an error, in the API's place. */
  async failApi(call: ApiCall, { status, code, times }: ApiAnswer): Promise<void> {
    const body = code ? JSON.stringify({ code, message: 'Made up by the test.' }) : 'Made up by the test.';
    await this.on(call, (route) => route.fulfill({ status, contentType: code ? 'application/json' : 'text/plain', body }), times);
  }

  /** Lets a request to the API through only after this many real milliseconds. */
  async slowApi(call: ApiCall, ms: number, times?: number): Promise<void> {
    await this.on(call, async (route) => {
      await new Promise((done) => setTimeout(done, ms));
      await route.continue();
    }, times);
  }

  private on({ path: part, method }: ApiCall, answer: (route: Route) => Promise<void>, times?: number) {
    let left = times ?? Infinity;
    return this.page.route(API, (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      const hit = typeof part === 'string' ? pathname.includes(part) : part.test(request.url());
      if (!hit || (method && request.method() !== method) || left <= 0) return route.fallback();
      left -= 1;
      return answer(route);
    });
  }

  // --- Alerts, which iOS would show

  alerts(): Promise<ShownAlert[]> {
    return this.page.evaluate(() => window.noshE2E?.alerts ?? []);
  }

  /** Waits for an alert with this title and presses one of its buttons. Returns the alert. */
  async answerAlert(title: string | RegExp, button = 'OK'): Promise<ShownAlert> {
    const waiting = async () =>
      (await this.alerts()).find((a) => a.pressed === null && (typeof title === 'string' ? a.title === title : title.test(a.title)));
    await expect.poll(async () => (await waiting()) !== undefined, { message: `an alert "${title}"` }).toBe(true);
    const shown = (await waiting()) as ShownAlert;
    await this.page.evaluate(([id, text]) => window.noshE2E?.pressAlert?.(id, text), [shown.id, button] as const);
    return shown;
  }

  // --- Notifications

  /** What iOS's own question will be answered with; "granted" if a test says nothing. Call it while the app is open. */
  async answerNotificationsWith(answer: Exclude<NotificationPermission, 'undecided'>): Promise<void> {
    await this.page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEYS.answer, answer] as const);
  }

  /** What is scheduled, the next one first. */
  async notifications(): Promise<(ScheduledNotification & { when: string })[]> {
    const all: ScheduledNotification[] = JSON.parse((await this.page.evaluate((key) => localStorage.getItem(key), KEYS.scheduled)) ?? '[]');
    const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles', dateStyle: 'short', timeStyle: 'short' });
    return all.sort((a, b) => a.at - b.at).map((n) => ({ ...n, when: local.format(n.at) }));
  }

  async tapNotification(identifier: string): Promise<void> {
    await this.page.evaluate((id) => window.noshE2E?.tapNotification?.(id), identifier);
  }

  // --- Looking

  /** Saves e2e/screenshots/<mode>-<name>.png, once pictures, fonts and the map are there and nothing moves. */
  async shot(name: string): Promise<void> {
    await this.still();
    await this.page.screenshot({ path: path.join(SHOTS, `${this.mode}-${name}.png`), scale: 'css' });
  }

  /** Waits until two pictures of the screen, a moment apart, are the same. */
  async still(): Promise<void> {
    await this.page.evaluate(() => document.fonts.ready);
    let before = '';
    await expect
      .poll(
        async () => {
          const now = (await this.page.screenshot({ scale: 'css' })).toString('base64');
          const same = now === before;
          before = now;
          return same;
        },
        { message: 'the screen to stop moving', intervals: [300], timeout: 15_000 },
      )
      .toBe(true);
  }
}
