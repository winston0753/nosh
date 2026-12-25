/** On-device event log: append-only, idempotent, serialised, and the history derived from it. */

import {
  EVENTS_KEY,
  EventStore,
  eventIds,
  journal,
  memoryStorage,
  pendingConfirmations,
  restaurantVisits,
  sessionFor,
  type ConfirmInput,
  type KeyValueStorage,
  type PickSnapshot,
} from '../events';

const wk = (d: string) => `${d}#lunch`;
const pick = (dishId: number, dishName: string, restaurant: string): PickSnapshot => ({
  dishId, dishName, restaurant, address: '1 Example St', website: null, price: null, why: '', isNew: true, minute: 735,
});
const ate = (d: string, dishId: number | null, dishName: string, restaurant = 'Alpha Kitchen'): ConfirmInput => ({
  windowKey: wk(d), outcome: 'ate_pick', dishId, dishName, restaurant, pickDishId: dishId, pickWasFirst: true,
});

let tick = 0;
const clock = () => new Date(Date.UTC(2026, 11, 20, 20, 0, tick++)); // after every lunch answered here;

describe('idempotent appends', () => {
  it('a double tap (same event ID) records once', async () => {
    const storage = memoryStorage();
    const store = new EventStore(storage, EVENTS_KEY, clock);
    const draft = { id: eventIds.go(wk('2026-12-14')), type: 'response' as const, windowKey: wk('2026-12-14'),
      action: 'go' as const, dishId: 1, restaurant: 'R', pick: pick(1, 'A', 'R') };
    const [a, b] = await Promise.all([store.append(draft), store.append(draft)]);
    expect([a.added, b.added].sort()).toEqual([false, true]);
    expect(await store.load()).toHaveLength(1);
    expect(JSON.parse(storage.data[EVENTS_KEY])).toHaveLength(1);
  });

  it('concurrent appends with different IDs are all kept, in order', async () => {
    const store = new EventStore(memoryStorage(), EVENTS_KEY, clock);
    const w = wk('2026-12-14');
    await Promise.all(
      [0, 1, 2].map((i) =>
        store.append({ id: eventIds.another(w, 0, i, 'R'), type: 'response', windowKey: w, action: 'another',
          dishId: i, restaurant: 'R' }),
      ),
    );
    expect((await store.load()).map((e) => e.id)).toEqual([0, 1, 2].map((i) => eventIds.another(w, 0, i, 'R')));
  });

  it('a pass after "show passed dishes again" is a new event', () => {
    const w = wk('2026-12-14');
    expect(eventIds.another(w, 0, 1, 'R')).not.toBe(eventIds.another(w, 1, 1, 'R'));
  });

  it('persists across store instances (an app restart)', async () => {
    const storage = memoryStorage();
    await new EventStore(storage, EVENTS_KEY, clock).confirmMeal(ate('2026-12-10', 1, 'Dish one'), []);
    const reopened = new EventStore(storage, EVENTS_KEY, clock);
    const again = await reopened.confirmMeal(ate('2026-12-10', 2, 'Dish two'), []);
    expect(again.added).toBe(false);
    expect(again.confirm.dishName).toBe('Dish one');
    expect(await reopened.load()).toHaveLength(1);
  });

  it('a failed write records nothing and can be retried', async () => {
    const inner = memoryStorage();
    let fail = true;
    const flaky: KeyValueStorage = {
      ...inner,
      setItem: async (k, v) => {
        if (fail) throw new Error('disk full');
        await inner.setItem(k, v);
      },
    };
    const store = new EventStore(flaky, EVENTS_KEY, clock);
    await expect(store.confirmMeal(ate('2026-12-10', 1, 'Dish one'), [])).rejects.toThrow('disk full');
    expect(await store.load()).toHaveLength(0);
    fail = false;
    const retry = await store.confirmMeal(ate('2026-12-10', 1, 'Dish one'), []);
    expect(retry.added).toBe(true);
    expect(await store.load()).toHaveLength(1);
  });

  it('ignores a corrupt stored log rather than crashing', async () => {
    const store = new EventStore(memoryStorage({ [EVENTS_KEY]: '{not json' }), EVENTS_KEY, clock);
    expect(await store.load()).toEqual([]);
  });
});

describe('confirmation and novelty', () => {
  it('marks a dish new only the first time, and never for a taste seed', async () => {
    const store = new EventStore(memoryStorage(), EVENTS_KEY, clock);
    const first = await store.confirmMeal(ate('2026-12-08', 1, 'Dish one'), [9]);
    expect(first.confirm.isNew).toBe(true);
    expect(first.confirm.firstPick).toBe(true);
    const repeat = await store.confirmMeal(ate('2026-12-09', 1, 'Dish one'), [9]);
    expect(repeat.confirm.isNew).toBe(false);
    const seed = await store.confirmMeal(ate('2026-12-10', 9, 'Seed dish'), [9]);
    expect(seed.confirm.isNew).toBe(false);
  });

  it('matches typed dish names case-insensitively', async () => {
    const store = new EventStore(memoryStorage(), EVENTS_KEY, clock);
    await store.confirmMeal({ ...ate('2026-12-08', null, 'Grandma Soup'), outcome: 'ate_other' }, []);
    const again = await store.confirmMeal({ ...ate('2026-12-09', null, '  grandma   soup '), outcome: 'ate_other' }, []);
    expect(again.confirm.isNew).toBe(false);
  });

  it('"I ate something else" is not a first-pick meal; "I didn\'t go" records no dish', async () => {
    const store = new EventStore(memoryStorage(), EVENTS_KEY, clock);
    const other = await store.confirmMeal({ ...ate('2026-12-08', 2, 'Other'), outcome: 'ate_other', pickDishId: 1 }, []);
    expect(other.confirm.firstPick).toBe(false);
    const none = await store.confirmMeal({ ...ate('2026-12-09', 1, 'Dish one'), outcome: 'didnt_go' }, []);
    expect(none.confirm).toMatchObject({ dishId: null, dishName: null, isNew: false, firstPick: false });
  });

  it('records tried and enjoyed separately, each once', async () => {
    const store = new EventStore(memoryStorage(), EVENTS_KEY, clock);
    const w = wk('2026-12-08');
    await store.confirmMeal(ate('2026-12-08', 1, 'Dish one'), []);
    expect(journal(await store.load())[0].enjoyed).toBeNull();
    await store.append({ id: eventIds.enjoy(w), type: 'enjoy', windowKey: w, enjoyed: true });
    const dup = await store.append({ id: eventIds.enjoy(w), type: 'enjoy', windowKey: w, enjoyed: false });
    expect(dup.added).toBe(false);
    expect(journal(await store.load())[0].enjoyed).toBe(true);
  });
});

describe('journal and restaurants', () => {
  it('lists dishes newest first and counts restaurant visits', async () => {
    const store = new EventStore(memoryStorage(), EVENTS_KEY, clock);
    await store.confirmMeal(ate('2026-12-01', 1, 'Dish one', 'Alpha Kitchen'), []);
    await store.confirmMeal(ate('2026-12-02', 2, 'Dish two', 'Beta Cafe'), []);
    await store.confirmMeal(ate('2026-12-03', 3, 'Dish three', 'Alpha Kitchen'), []);
    await store.confirmMeal({ ...ate('2026-12-04', 4, 'Dish four', 'Gamma Grill'), outcome: 'didnt_go' }, []);
    const events = await store.load();
    expect(journal(events).map((j) => j.dishName)).toEqual(['Dish three', 'Dish two', 'Dish one']);
    expect(restaurantVisits(events).map((v) => [v.restaurant, v.visits])).toEqual([
      ['Alpha Kitchen', 2],
      ['Beta Cafe', 1],
    ]);
  });

  it('asks again about an earlier Go that was never confirmed', async () => {
    const store = new EventStore(memoryStorage(), EVENTS_KEY, clock);
    for (const d of ['2026-12-08', '2026-12-09', '2026-12-10']) {
      await store.append({ id: eventIds.go(wk(d)), type: 'response', windowKey: wk(d), action: 'go', dishId: 1,
        restaurant: 'R', pick: pick(1, 'A', 'R') });
    }
    await store.confirmMeal(ate('2026-12-09', 1, 'A'), []);
    const events = await store.load();
    expect(pendingConfirmations(events, wk('2026-12-10'), clock()).map((s) => s.windowKey)).toEqual([wk('2026-12-08')]);
    expect(sessionFor(events, wk('2026-12-09')).confirm?.dishName).toBe('A');
  });

  it('records the delivery hand-off as its own event, once per choice', async () => {
    const store = new EventStore(memoryStorage(), EVENTS_KEY, clock);
    const w = wk('2026-12-10');
    const h = { id: eventIds.handoff(w, 'delivery', 'grubhub'), type: 'handoff' as const, windowKey: w,
      mode: 'delivery' as const, app: 'grubhub' as const };
    await store.append(h);
    await store.append(h);
    expect(sessionFor(await store.load(), w).handoffs).toHaveLength(1);
  });

  it('clear() erases everything', async () => {
    const storage = memoryStorage();
    const store = new EventStore(storage, EVENTS_KEY, clock);
    await store.confirmMeal(ate('2026-12-01', 1, 'Dish one'), []);
    await store.clear();
    expect(await store.load()).toEqual([]);
    expect(storage.data[EVENTS_KEY]).toBeUndefined();
  });
});
