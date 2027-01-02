/** The calls: repeats, the time limit and how errors are sorted. */

import { NoshClient } from '../../api/client';
import { isRefusal, responseId, saveProblem, ServerApi, ServerError, sortError, TIMEOUT_MS } from '../api';
import { readServerSource } from '../serverMode';
import { AREA, FakeServer } from '../__fixtures__/fakeServer';

let server: FakeServer;
const KEY = '2026-01-05#lunch';
beforeEach(() => {
  jest.useFakeTimers();
  server = new FakeServer();
  server.install();
});
afterEach(() => jest.useRealTimers());

/** What a call ends in, with the clock running. */
async function settle<T>(work: Promise<T>, ms = 60_000): Promise<T | ServerError> {
  const end = work.catch((e: unknown) => sortError(e));
  await jest.advanceTimersByTimeAsync(ms);
  return end;
}

it('is off unless the build says server', () => {
  expect([undefined, '', 'phone', 'server', ' Server '].map(readServerSource)).toEqual([false, false, false, true, true]);
});

it('uses the client’s token, read for every request', async () => {
  let token = 'one';
  const api = new ServerApi(new NoshClient(async () => token));
  await settle(api.getOnboarding());
  token = 'two';
  await settle(api.getOnboarding());
  expect(server.calls.map((c) => c.user)).toEqual(['one', 'two']);
});

it('repeats after a dropped connection and while the server wakes up', async () => {
  server.faults = [
    { path: /onboarding/, how: 'offline' },
    { path: /onboarding/, how: { status: 503, body: {} } },
  ];
  expect(await settle(server.api().getOnboarding())).toMatchObject({ state: 'complete' });
  expect(globalThis.fetch).toHaveBeenCalledTimes(3);
});

it('gives up after three tries', async () => {
  server.offline = true;
  expect(await settle(server.api().getOnboarding())).toMatchObject({ kind: 'offline', code: 'network' });
  expect(globalThis.fetch).toHaveBeenCalledTimes(3);
});

it('waits 20 seconds and does not start again after that', async () => {
  server.faults = [{ path: /onboarding/, how: 'hang' }];
  let error: unknown = null;
  server.api().getOnboarding().catch((e: unknown) => {
    error = e;
  });
  await jest.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
  expect(error).toBeNull();
  await jest.advanceTimersByTimeAsync(1);
  expect(error).toMatchObject({ kind: 'offline', code: 'timeout' });
  await jest.advanceTimersByTimeAsync(60_000);
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
});

it('also stops waiting for a token that never comes', async () => {
  const api = new ServerApi(new NoshClient(() => new Promise<string>(() => undefined)));
  expect(await settle(api.getOnboarding())).toMatchObject({ code: 'timeout' });
});

it('takes a slow first answer', async () => {
  server.delay = 9000;
  expect(await settle(server.api().getOnboarding())).toMatchObject({ state: 'complete' });
});

it('stops when nobody is waiting any more', async () => {
  const stop = new AbortController();
  server.faults = [{ path: /onboarding/, how: 'hang' }];
  const end = settle(server.api().getOnboarding(stop.signal));
  stop.abort();
  expect(await end).toBeInstanceOf(ServerError);
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
});

it('sorts errors by what the app can do', () => {
  const kind = (code: string, status?: number) => sortError(Object.assign(new Error('x'), { code, status })).kind;
  expect(kind('unauthenticated', 401)).toBe('offline'); // the client had no token to send
  expect(kind('invalid_token', 401)).toBe('signed_out');
  expect(kind('proposal_stale', 409)).toBe('stale');
  expect(kind('conflict', 409)).toBe('stale');
  expect(kind('invalid_state_transition', 422)).toBe('stale');
  expect(kind('not_found', 404)).toBe('stale');
  expect(kind('validation_error', 422)).toBe('validation');
  expect(kind('internal', 500)).toBe('server');
  expect(sortError(new TypeError('Network request failed')).kind).toBe('offline');
  expect(sortError(undefined).kind).toBe('offline');
  for (const k of ['offline', 'signed_out', 'stale', 'validation', 'server'] as const) {
    expect(saveProblem(new ServerError(k, 'x', null, 'secret')).join(' ')).not.toMatch(/secret|undefined/);
  }
});

it('knows a refusal that a repeat cannot change from everything that may pass', () => {
  const of = (status: number | undefined, code?: string) => isRefusal(sortError(Object.assign(new Error('x'), { status, code })));
  for (const [status, code] of [[404, 'not_found'], [403, 'forbidden'], [409, 'conflict'], [422, 'validation_error'], [422, 'proposal_not_accepted'], [422, 'restaurant_proposal'], [422, 'invalid_state_transition']] as const)
    expect([code, of(status, code)]).toEqual([code, true]);
  // No code of Nosh's own: a proxy, or a server without the route.
  for (const [status, code] of [[undefined], [401], [403], [404], [408, 'x'], [429, 'rate_limited'], [500, 'internal_error'], [502], [503]] as const)
    expect([status, of(status, code)]).toEqual([status, false]);
});
it('sends an answer with the same id every time, so a lost reply is no second answer', async () => {
  const api = server.api();
  const s = await settle(api.openSession({ meal_window_key: KEY, area: AREA }));
  const id = (s as { current_proposal: { id: string } }).current_proposal.id;
  server.faults = [{ path: /responses/, how: 'lost' }];
  expect(await settle(api.respond(id, 'another'))).toMatchObject({ session_state: 'active' });
  const sent = server.sent('POST', /responses/);
  expect(sent.map((c) => c.body?.client_event_id)).toEqual([responseId(id, 'another'), responseId(id, 'another')]);
  expect(server.account().sessions[0].proposals.filter((p) => p.answer)).toHaveLength(1);
  expect(await settle(api.respond(id, 'go'))).toMatchObject({ kind: 'stale', code: 'conflict' });
});

it('reads every page of the journal', async () => {
  const pages = [Array.from({ length: 100 }, (_, i) => ({ id: `m${i}` })), [{ id: 'last' }]];
  server.faults = pages.map((body) => ({ path: /meals/, how: { status: 200, body } }));
  expect(await settle(server.api().listMeals())).toHaveLength(101);
  expect(server.calls.map((c) => c.path)).toEqual(['/v1/meals?limit=100', '/v1/meals?limit=100&cursor=m99']);
});
