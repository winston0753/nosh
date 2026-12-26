/** Loved dishes: one list, how a dish leaves it, and one way to count, for the payoff and for You (D073). */

import React from 'react';
import { Alert, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { pilotFixture as data } from '../__fixtures__/pilotFixture';
import { payoff, tally } from '../afterLunch/logic';
import {
  EVENTS_KEY, eventIds, EventStore, journal, lovedDishes, memoryStorage, sessionFor, tasteInputs, unloveDraft, type EventDraft, type NoshEvent,
} from '../events';
import YouSheet from '../home/YouSheet';
import { mapHistory } from '../map/mapDay';
import { PersonalProvider } from '../PersonalProvider';
import { rankLunch } from '../rank';
import { SETTINGS_KEY } from '../settings';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() } }));

const NOODLES = 10;
const BROTH = 11;
const TACOS = 13;
const FLATBREAD = 16;
const wk = (d: number) => `2026-12-${String(d).padStart(2, '0')}#lunch`;
const now = () => new Date(2026, 11, 20, 13, 0);

/** One lunch: Go, what was eaten, and whether it was enjoyed (undefined: not asked yet). */
function lunch(day: number, dishId: number | null, enjoyed?: boolean | null, name = dishId === null ? 'Grandma’s stew' : data.dishes[dishId].name): NoshEvent[] {
  const windowKey = wk(day);
  const at = `2026-12-${String(day).padStart(2, '0')}T21:00:00.000Z`;
  const pickId = dishId ?? NOODLES;
  return [
    {
      id: eventIds.go(windowKey), at, windowKey, type: 'response', action: 'go', dishId: pickId, restaurant: 'Alpha Kitchen',
      pick: { dishId: pickId, dishName: data.dishes[pickId].name, restaurant: 'Alpha Kitchen', address: '1 Example St', website: null, price: null, why: '', isNew: true, minute: 735 },
    },
    { id: eventIds.confirm(windowKey), at, windowKey, type: 'confirm', outcome: dishId === null ? 'ate_other' : 'ate_pick', dishId, dishName: name, restaurant: 'Alpha Kitchen', isNew: true, firstPick: true },
    ...(enjoyed === undefined ? [] : [{ id: eventIds.enjoy(windowKey), at, windowKey, type: 'enjoy' as const, enjoyed }]),
  ];
}
const logged = (draft: EventDraft | null) => ({ ...draft, at: now().toISOString() }) as NoshEvent;
const without = (events: NoshEvent[], id: number) => [...events, logged(unloveDraft(events, id))];
const ids = (seeds: number[], events: NoshEvent[]) => lovedDishes(seeds, events).map((d) => d.id);

describe('the loved list', () => {
  it('has the pins, then dishes enjoyed at lunch, each once', () => {
    const events = [...lunch(8, TACOS, true), ...lunch(9, NOODLES, true), ...lunch(10, BROTH, false), ...lunch(11, FLATBREAD, null), ...lunch(12, null, true), ...lunch(14, TACOS, true)];
    expect(lovedDishes([NOODLES], events)).toEqual([
      { id: NOODLES, name: null, pinned: true },
      { id: TACOS, name: 'Delta Taco Plate', pinned: false },
    ]);
  });

  it('is what the ranking calls liked', () => {
    const events = [...lunch(8, TACOS, true), ...lunch(9, BROTH, true)];
    expect(tasteInputs([NOODLES], events).liked).toEqual(ids([NOODLES], events));
    expect(mapHistory(events, [NOODLES]).loved).toEqual(ids([NOODLES], events));
  });
});

describe('taking an enjoyed dish off', () => {
  const events = [...lunch(8, TACOS, true), ...lunch(9, TACOS, true), ...lunch(10, BROTH, true)];
  const after = without(events, TACOS);

  it('adds one event and changes nothing before it; the journal and what was enjoyed stay', () => {
    expect(after.slice(0, -1)).toEqual(events);
    expect(after[after.length - 1]).toMatchObject({ id: `${wk(9)}:unlove:${TACOS}`, type: 'unlove', dishId: TACOS });
    expect(journal(after)).toEqual(journal(events));
    expect(sessionFor(after, wk(9))).toEqual(sessionFor(events, wk(9)));
    expect(ids([], after)).toEqual([BROTH]);
    expect(unloveDraft(after, TACOS)).toBeNull(); // there is nothing left to take off
  });

  it('ranks exactly as if the dish had been eaten but never loved', () => {
    const neverLoved = [...lunch(8, TACOS, null), ...lunch(9, TACOS, null), ...lunch(10, BROTH, true)];
    expect(tasteInputs([NOODLES], after)).toEqual(tasteInputs([NOODLES], neverLoved));
    const rank = (e: NoshEvent[]) => rankLunch(data, { day: 'mon', minute: 690, ...tasteInputs([NOODLES], e), skip: [], penalties: {} });
    expect(rank(after)).toEqual(rank(neverLoved));
    expect(rank(after)).not.toEqual(rank(events));
  });

  it('enjoying it again later puts it back, and it can be taken off again', () => {
    const again = [...after, ...lunch(15, TACOS, true)];
    expect(ids([], again)).toEqual([BROTH, TACOS]);
    const twice = without(again, TACOS);
    expect(ids([], twice)).toEqual([BROTH]);
    expect(new Set(twice.map((e) => e.id)).size).toBe(twice.length);
  });

  it('is saved once however often it is asked for', async () => {
    const store = new EventStore(memoryStorage({ [EVENTS_KEY]: JSON.stringify(events) }), EVENTS_KEY, now);
    const draft = unloveDraft(events, TACOS) as EventDraft;
    const saves = await Promise.all([store.append(draft), store.append(draft)]);
    expect(saves.map((s) => s.added)).toEqual([true, false]);
    expect(await store.load()).toHaveLength(events.length + 1);
  });
});

describe('on You', () => {
  type Storage = ReturnType<typeof memoryStorage>;
  let screen: ReactTestRenderer | undefined;
  const calm = async () => {
    for (let i = 0; i < 6; i += 1) await act(async () => undefined);
  };
  const stored = (events: NoshEvent[], seeds: number[]) =>
    memoryStorage({ [SETTINGS_KEY]: JSON.stringify({ onboarded: true, seeds }), [EVENTS_KEY]: JSON.stringify(events) });
  async function you(storage: Storage): Promise<ReactTestRenderer> {
    await act(async () => {
      screen = create(
        <PersonalProvider data={{ ok: true, data }} storage={storage} clock={now}>
          <YouSheet bottom={12} previewed={false} />
        </PersonalProvider>,
      );
    });
    await calm();
    return screen as ReactTestRenderer;
  }
  const byId = (r: ReactTestRenderer, id: string) => r.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string')[0];
  const flat = (node: unknown): string =>
    Array.isArray(node) ? node.map(flat).join('') : React.isValidElement<{ children?: React.ReactNode }>(node) ? flat(node.props.children) : typeof node === 'string' ? node : '';
  const words = (r: ReactTestRenderer, id: string) => byId(r, id).findAllByType(Text).map((t) => flat(t.props.children));
  const saved = (s: Storage) => ({ events: JSON.parse(s.data[EVENTS_KEY]) as NoshEvent[], seeds: JSON.parse(s.data[SETTINGS_KEY]).seeds as number[] });
  /** Both taps in one go, before React has drawn anything. */
  const tap = async (r: ReactTestRenderer, list: string[]) => {
    const presses = list.map((id) => byId(r, id).props.onPress as () => void);
    await act(async () => presses.forEach((p) => p()));
    await calm();
  };
  afterEach(async () => {
    await act(async () => screen?.unmount());
    jest.restoreAllMocks();
  });

  it('shows both kinds in one list', async () => {
    const r = await you(stored([...lunch(8, TACOS, true), ...lunch(9, BROTH, false)], [NOODLES]));
    expect(words(r, `loved-${NOODLES}`)).toEqual(['Alpha Noodle Soup']);
    expect(words(r, `loved-${TACOS}`)).toEqual(['Delta Taco Plate', 'Enjoyed at lunch']);
    expect(byId(r, `loved-${BROTH}`)).toBeUndefined();
  });

  it('a double tap takes an enjoyed dish off once; its lunch stays', async () => {
    const before = lunch(8, TACOS, true);
    const storage = stored(before, [NOODLES]);
    const r = await you(storage);
    await tap(r, [`unlove-${TACOS}`, `unlove-${TACOS}`]);
    expect(byId(r, `loved-${TACOS}`)).toBeUndefined();
    expect(saved(storage).events.slice(0, 3)).toEqual(before);
    expect(saved(storage).events).toHaveLength(4);
    expect(saved(storage).seeds).toEqual([NOODLES]);
    expect(words(r, 'you-title')).toEqual(['1 lunch so far']);
  });

  it('a pin comes off the settings only; a dish that is both, off both', async () => {
    const storage = stored(lunch(8, TACOS, true), [NOODLES, TACOS]);
    const r = await you(storage);
    await tap(r, [`unlove-${NOODLES}`]);
    expect(saved(storage)).toMatchObject({ seeds: [TACOS] });
    expect(saved(storage).events).toHaveLength(3);
    await tap(r, [`unlove-${TACOS}`]);
    expect(saved(storage).seeds).toEqual([]);
    expect(saved(storage).events).toHaveLength(4);
    expect(byId(r, 'loved-list')).toBeUndefined();
  });

  it('says so when it cannot be saved, and keeps the dish', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const storage = stored(lunch(8, TACOS, true), []);
    const r = await you(storage);
    const { setItem } = storage;
    storage.setItem = async () => { throw new Error('disk full'); };
    await tap(r, [`unlove-${TACOS}`]);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(byId(r, `loved-${TACOS}`)).toBeDefined();
    storage.setItem = setItem;
    await tap(r, [`unlove-${TACOS}`]);
    expect(byId(r, `loved-${TACOS}`)).toBeUndefined();
  });

  const histories: [string, NoshEvent[], number[], number, number][] = [
    ['one lunch, no pins', lunch(8, TACOS, true), [], 1, 1],
    ['pins never eaten count', lunch(8, TACOS, true), [NOODLES, BROTH], 3, 3],
    ['a pin that was eaten counts once', lunch(8, NOODLES, true), [NOODLES, BROTH], 2, 2],
    ['the same dish twice', [...lunch(8, TACOS, true), ...lunch(9, TACOS, false)], [NOODLES], 2, 2],
    ['a typed dish has no country', [...lunch(8, null, true), ...lunch(9, TACOS, null)], [NOODLES], 3, 2],
    ['after a dish was taken off', without([...lunch(8, TACOS, true), ...lunch(9, BROTH, true)], TACOS), [NOODLES], 3, 3],
  ];
  it.each(histories)('counts what the payoff counts: %s', async (_name, events, seeds, dishes, countries) => {
    const last = journal(events)[0].windowKey;
    const paid = payoff(data, null, events, seeds, sessionFor(events, last));
    expect(paid).toMatchObject({ dishes, countries });
    expect(tally(data, events, seeds)).toMatchObject({ dishes, countries });
    const [counts] = words(await you(stored(events, seeds)), 'you-counts');
    expect(counts).toContain(`${dishes} ${dishes === 1 ? 'dish' : 'dishes'} tried · ${countries} ${countries === 1 ? 'country' : 'countries'} · `);
  });
});
