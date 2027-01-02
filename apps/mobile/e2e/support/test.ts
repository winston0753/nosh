/** `test` and `expect` for every browser test. Import them from here, not from Playwright. */

import { test as base } from '@playwright/test';
import { BEFORE_LUNCH } from './clock';
import { Phone } from './phone';

export { expect } from '@playwright/test';

interface Options {
  /** When the test starts: `test.use({ now: at(TUESDAY, '13:30') })`. */
  now: Date;
}

export const test = base.extend<Options & { phone: Phone }>({
  now: [BEFORE_LUNCH, { option: true }],
  phone: async ({ page, now }, run, info) => {
    const mode = info.project.testDir.endsWith('server') ? 'server' : 'personal';
    const phone = new Phone(page, mode);
    await phone.prepare(now);
    await run(phone);
    base.expect(phone.faults, 'errors in the page, or requests that left this computer').toEqual([]);
  },
});
