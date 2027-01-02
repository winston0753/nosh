/** Journal rows and settings, shared by the You tab and their own screens. */

import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';
import AreaSheet from '../area/AreaSheet';
import PrivacyPolicyLink from '../../components/PrivacyPolicyLink';
import DishVisual from '../components/DishVisual';
import { Button, Heading, Tag } from '../components/Ui';
import { lovedDishes, type JournalEntry, type LovedDish } from '../events';
import { knownLimits, LIMITS, PRICES, type FoodLimit, type Limits } from '../limits';
import { mapTestEnabled } from '../mapTest/enabled';
import { cancelCheckIns, syncReminder } from '../notifications';
import { usePersonal } from '../PersonalProvider';
import { useAccount } from '../source';
import { saveProblem } from '../../server/api';
import type { Account } from '../../server/ServerContext';
import { AccountLeave, AccountLimits, ABOUT, withMapCredit } from '../../server/AccountSettings';
import { formatReminderTime, shiftReminder, type ReminderSettings } from '../reminder';
import DishCut from './DishCut';
import { Check, Cross } from './icons';
import { INK, ORANGE, RED_TEXT, RULE, SHEET, SOFT } from '../taste/theme';
import Txt from '../taste/Txt';

function dateLabel(windowKey: string): string {
  const [y, m, d] = windowKey.split('#')[0].split('-').map(Number);
  return new Date(y, m - 1, d, 12).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function JournalRows({ entries }: { entries: readonly JournalEntry[] }) {
  const { data } = usePersonal();
  return entries.map((e) => {
    const dish = data.ok && e.dishId !== null ? data.data.dishes[e.dishId] : undefined;
    return (
      <View key={e.windowKey} style={styles.row}>
        <DishVisual dishId={e.dishId} name={e.dishName} country={dish?.country ?? '?'} size="small" />
        <View style={styles.rowText}>
          <Txt w="bold" style={styles.name}>
            {e.dishName}
          </Txt>
          <Txt style={styles.meta}>
            {e.restaurant} · {dateLabel(e.windowKey)}
          </Txt>
          <View style={styles.tags}>
            {e.isNew && <Tag label="New to you" highlight />}
            {e.enjoyed === true && <Tag label="Enjoyed" />}
            {e.enjoyed === false && <Tag label="Not for me" />}
            {e.outcome === 'ate_other' && <Tag label="Instead of the pick" />}
            {e.kept && <Tag label="Not sent yet" />}
          </View>
        </View>
      </View>
    );
  });
}

/** Where data comes from.  An address in the line opens: OpenStreetMap's terms ask for a working link. */
function Credit({ line }: { line: string }) {
  const address = /(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?:\/[\w/-]*)?$/.exec(line)?.[0];
  if (!address) return <Txt style={styles.hint}>{line}</Txt>;
  const open = () => Linking.openURL(address.startsWith('http') ? address : `https://${address}`).catch(() => undefined);
  return (
    <Pressable onPress={open} accessibilityRole="link" accessibilityLabel={line} style={styles.credit} testID="credit">
      <Txt style={styles.hint}>
        {line.slice(0, -address.length)}
        <Txt style={[styles.hint, styles.address]}>{address}</Txt>
      </Txt>
    </Pressable>
  );
}

/** Every loved dish, pinned or enjoyed at lunch, each with a button to take it off.  An account can only take off pins (D074). */
function LovedList({ account }: { account: Account | null }) {
  const { data, settings, events, removeLoved } = usePersonal();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const dishes = data.ok ? data.data.dishes : {};
  const loved = lovedDishes(settings.seeds, events);
  const remove = async ({ id }: LovedDish) => {
    if (saving.current) return; // one at a time, also for a double tap
    saving.current = true;
    setBusy(true);
    try {
      await removeLoved(id);
    } catch (e) {
      if (account) Alert.alert(...saveProblem(e));
      else Alert.alert('Could not save', 'Nothing was lost. Please try again.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  if (account && !account.settings.foodLimits) return <Txt style={styles.body}>{account.settings.error ? 'Your dishes could not be loaded.' : 'One moment.'}</Txt>;
  if (!loved.length) return <Txt style={styles.body}>None yet; picks lean on what is popular.</Txt>;
  return (
    <View testID="loved-list">
      {loved.map((d) => {
        const dish = dishes[d.id];
        const name = dish?.name ?? d.name ?? `Dish ${d.id}`;
        return (
          <View key={d.id} style={styles.loved} testID={`loved-${d.id}`}>
            <DishCut dishId={d.id} label={name} size={44} shadow={RULE} />
            <View style={styles.rowText}>
              <Txt w="bold" numberOfLines={2} style={styles.name}>
                {name}
              </Txt>
              {!d.pinned && <Txt style={styles.hint}>Enjoyed at lunch</Txt>}
            </View>
            {(d.pinned || !account) && (
              <Pressable
                onPress={() => remove(d)}
                disabled={busy}
                style={styles.remove}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${name} from dishes you love`}
                testID={`unlove-${d.id}`}
              >
                <Cross color={SOFT} />
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
}

/** One choice of a few: small words on cream, with an orange edge and a check when it is on. */
function Choice({ label, on, role, spoken, testID, onPress }: {
  label: string; on: boolean; role: 'checkbox' | 'radio'; spoken?: string; testID: string; onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.choice, on && styles.chosen]}
      accessibilityRole={role}
      accessibilityLabel={spoken ?? label}
      accessibilityState={{ checked: on }}
      testID={testID}
    >
      <Txt w={on ? 'bold' : 'medium'} style={styles.choiceText}>
        {label}
      </Txt>
      {on && (
        <View style={styles.tick}>
          <Check color="#ffffff" size={12} />
        </View>
      )}
    </Pressable>
  );
}

/** What to leave out of every pick, and the most a dish may cost (D077).  Off until chosen. */
function LimitChoices() {
  const { data, settings, updateSettings } = usePersonal();
  const { food, price } = settings.limits;
  // Two quick taps: the second builds on the first, not on what is still being saved.
  const wanted = useRef<Limits>(settings.limits);
  useEffect(() => {
    wanted.current = settings.limits;
  }, [settings.limits]);
  const save = (next: Limits) => {
    const was = settings.limits;
    wanted.current = next;
    updateSettings({ limits: next }).catch(() => {
      wanted.current = was;
      Alert.alert('Could not save', 'Please try again.');
    });
  };
  const toggle = (id: FoodLimit) => {
    const now = wanted.current;
    const has = now.food.includes(id);
    save({ ...now, food: LIMITS.map((l) => l.id).filter((l) => (l === id ? !has : now.food.includes(l))) });
  };
  const known = data.ok ? knownLimits(data.data) : [];
  // One chosen in another build stays here, so that it can be taken off.
  const foods = LIMITS.filter((l) => known.includes(l) || food.includes(l.id));
  const blind = foods.some((l) => !known.includes(l));
  return (
    <>
      {foods.length > 0 && (
        <>
          <Heading>Anything you don’t eat?</Heading>
          <View style={styles.choices} testID="food-limits">
            {foods.map(({ id, label, note }) => (
              <Choice
                key={id}
                label={label}
                spoken={note ? `${label}, ${note.toLowerCase()}` : label}
                on={food.includes(id)}
                role="checkbox"
                testID={`limit-${id}`}
                onPress={() => toggle(id)}
              />
            ))}
          </View>
          {blind && <Txt style={styles.body}>This build’s dishes aren’t marked for what you chose, so Nosh has no picks.</Txt>}
          <Txt style={styles.hint}>
            Nosh uses dish descriptions to guess. It can be wrong, so check with the restaurant if it matters.
          </Txt>
        </>
      )}
      <Heading>Most a dish may cost</Heading>
      <View style={styles.choices} accessibilityRole="radiogroup" testID="price-limits">
        {PRICES.map((p) => (
          <Choice
            key={String(p)}
            label={p === null ? 'Any price' : `$${p}`}
            on={price === p}
            role="radio"
            testID={`price-${p ?? 'any'}`}
            onPress={() => save({ ...wanted.current, price: p })}
          />
        ))}
      </View>
      <Txt style={styles.hint}>The menu price, before tax and tip. With a limit, dishes without a listed price are left out.</Txt>
    </>
  );
}

/** `previewed`: the onboarding preview has just ended. */
export function SettingsContent({ previewed = false }: { previewed?: boolean }) {
  const { data, area, elsewhere, locationOff, settings, updateSettings, eraseAll } = usePersonal();
  const [choosingArea, setChoosingArea] = useState(false);
  const [busy, setBusy] = useState(false);
  const account = useAccount();
  const r = settings.reminder;

  const saveReminder = async (next: ReminderSettings, askPermission: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await updateSettings({ reminder: next });
      const ok = await syncReminder(next, askPermission);
      if (!ok && next.enabled) {
        await updateSettings({ reminder: { ...next, enabled: false } });
        Alert.alert(
          'Notifications are off',
          'Allow notifications for Nosh in iOS Settings, then turn the reminder on again.',
        );
      }
    } catch {
      Alert.alert('Could not update the reminder', 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const erase = () =>
    Alert.alert(
      'Erase Nosh data on this phone',
      'This removes your dishes, journal and settings from this phone. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Erase',
          style: 'destructive',
          onPress: async () => {
            await syncReminder({ ...r, enabled: false }, false).catch(() => undefined);
            await cancelCheckIns().catch(() => undefined);
            await eraseAll();
            router.replace('/personal/onboarding');
          },
        },
      ],
    );

  const [time, half] = formatReminderTime(r).split(' ');

  return (
    <>
      <View style={styles.between}>
        <Heading>Lunch nudge</Heading>
        <Switch
          value={r.enabled}
          disabled={busy}
          onValueChange={(v) => saveReminder({ ...r, enabled: v }, v)}
          trackColor={{ true: ORANGE }}
          accessibilityLabel="Lunch nudge on weekdays"
          testID="reminder"
        />
      </View>
      <View style={styles.between}>
        <Txt w="display" allowFontScaling={false} style={[styles.time, !r.enabled && styles.off]}>
          {time}
          <Txt w="display" allowFontScaling={false} style={styles.half}>{` ${half}`}</Txt>
        </Txt>
        <View style={styles.steps}>
          <Step sign="−" label="15 minutes earlier" disabled={busy} onPress={() => saveReminder(shiftReminder(r, -15), false)} />
          <Step sign="+" label="15 minutes later" disabled={busy} onPress={() => saveReminder(shiftReminder(r, 15), false)} />
        </View>
      </View>
      <Txt style={styles.hint}>
        A notification from this phone, Monday to Friday, in the phone’s own time zone. It names that lunch’s pick{account ? ' once Nosh has it' : ''}.
      </Txt>

      {!account && (
        <View style={[styles.between, styles.gapAbove]}>
          <View style={styles.grow}>
            <Txt w="bold" style={styles.label}>
              Ask how lunch was
            </Txt>
            <Txt style={styles.hint}>One notification, an hour after a lunch you slid to go for. It needs notifications to be on for Nosh in iOS Settings.</Txt>
          </View>
          <Switch
            value={settings.askAfter}
            disabled={busy}
            onValueChange={(v) => {
              updateSettings({ askAfter: v }).catch(() => Alert.alert('Could not save', 'Please try again.'));
            }}
            trackColor={{ true: ORANGE }}
            accessibilityLabel="Ask how lunch was"
            testID="ask-after"
          />
        </View>
      )}

      <View style={[styles.between, styles.gapAbove]}>
        <View style={styles.grow}>
          <Txt w="bold" style={styles.label}>
            Turn over the pick at lunch
          </Txt>
          <Txt style={styles.hint}>Each lunch’s pick starts face down until you turn it over.</Txt>
        </View>
        <Switch
          value={settings.revealPick}
          disabled={busy}
          onValueChange={(v) => {
            updateSettings({ revealPick: v }).catch(() => Alert.alert('Could not save', 'Please try again.'));
          }}
          trackColor={{ true: ORANGE }}
          accessibilityLabel="Turn over the pick at lunch"
          testID="reveal-pick"
        />
      </View>

      {account ? <AccountLimits account={account} /> : <LimitChoices />}

      <Heading>Where you eat lunch</Heading>
      <Txt style={styles.body} testID="area-name">
        {`${area.name}${settings.area.follow && !locationOff ? ', from your location' : ''}`}
      </Txt>
      {elsewhere !== null && <Txt style={styles.hint}>{`No dishes ${elsewhere} yet.`}</Txt>}
      {locationOff && <Txt style={styles.hint}>Location is off for Nosh in iOS Settings, so this no longer follows you.</Txt>}
      <Button label="Change area" onPress={() => setChoosingArea(true)} testID="change-area" />
      <AreaSheet visible={choosingArea} onClose={() => setChoosingArea(false)} />

      <Heading>Dishes you love</Heading>
      <LovedList account={account} />
      <Txt style={styles.hint}>
        Dishes you say you enjoyed after lunch are added automatically{account ? ' and stay here. Pinned dishes can be removed.' : '. Removing one keeps its lunches in your journal.'}
      </Txt>
      <Button
        label="Change pinned dishes"
        disabled={account !== null && !account.settings.foodLimits}
        onPress={() => router.push({ pathname: '/personal/onboarding', params: { mode: 'edit' } })}
      />

      <Heading>About this build</Heading>
      <Txt style={styles.body}>
        {account ? '' : 'Personal build. '}{data.ok ? `Data from ${data.data.built}. ` : ''}Menus come from restaurants’
        own websites and from delivery apps, whose prices can be higher. Dish matches are generated, and AI agents have
        reviewed only some, so check the menu before you go. {account ? ABOUT : 'Everything you do in Nosh stays on this phone; there is no account and no server.'}
      </Txt>
      {data.ok && (account ? withMapCredit(data.data.credits) : data.data.credits)?.map((line) => (
        <Credit key={line} line={line} />
      ))}
      <PrivacyPolicyLink textStyle={styles.link} />
      {account ? (
        <AccountLeave account={account} />
      ) : (
        <Pressable onPress={erase} accessibilityRole="button" style={styles.erase} testID="erase">
          <Txt w="bold" style={styles.eraseText}>
            Erase Nosh data on this phone
          </Txt>
        </Pressable>
      )}

      {mapTestEnabled && (
        <>
          <Heading>Developer</Heading>
          <Button label="Map test" onPress={() => router.push('/personal/map-test')} />
          <Txt style={styles.hint}>A trial of the new map, only in your own builds. It saves nothing.</Txt>
          {/* The preview has no account to show. */}
          {!account && (
            <>
              <Button
                label="Replay onboarding"
                onPress={() => router.push({ pathname: '/personal/onboarding', params: { mode: 'preview' } })}
                testID="replay-onboarding"
              />
              <Txt w={previewed ? 'bold' : 'medium'} style={[styles.hint, previewed && { color: INK }]} accessibilityLiveRegion="polite" testID="preview-note">
                {previewed ? 'Preview only. Nothing was saved.' : 'The first-run screens, from the start. It changes nothing and asks for nothing.'}
              </Txt>
            </>
          )}
        </>
      )}
    </>
  );
}

function Step({ sign, label, disabled, onPress }: { sign: string; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} style={styles.step}>
      <Txt w="semibold" allowFontScaling={false} style={styles.sign}>
        {sign}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: RULE },
  rowText: { flex: 1, gap: 2 },
  name: { fontSize: 16, color: INK },
  meta: { fontSize: 14, color: SOFT },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  body: { fontSize: 15, lineHeight: 21, color: INK },
  hint: { fontSize: 13.5, lineHeight: 18, color: SOFT },
  label: { fontSize: 16, color: INK },
  credit: { minHeight: 44, justifyContent: 'center' },
  address: { textDecorationLine: 'underline' },
  link: { fontSize: 15, color: INK, textDecorationLine: 'underline', paddingVertical: 8 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 14 },
  gapAbove: { marginTop: 10 },
  grow: { flex: 1, gap: 2 },
  time: { fontSize: 50, lineHeight: 56, letterSpacing: -1.5, color: INK },
  off: { opacity: 0.45 },
  half: { fontSize: 22, letterSpacing: 0 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 4 },
  choice: {
    minHeight: 44, borderRadius: 22, borderWidth: 2, borderColor: RULE, backgroundColor: SHEET, flexDirection: 'row', alignItems: 'center',
    gap: 8, paddingHorizontal: 14,
  },
  chosen: { borderColor: ORANGE },
  choiceText: { fontSize: 15.5, color: INK },
  tick: { width: 20, height: 20, borderRadius: 10, backgroundColor: ORANGE, alignItems: 'center', justifyContent: 'center' },
  steps: { flexDirection: 'row', gap: 8 },
  step: {
    width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: INK, backgroundColor: SHEET, alignItems: 'center',
    justifyContent: 'center',
  },
  sign: { fontSize: 24, lineHeight: 28, color: INK },
  loved: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderBottomWidth: 1, borderBottomColor: RULE },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  erase: { minHeight: 44, justifyContent: 'center' },
  eraseText: { fontSize: 15, color: RED_TEXT },
});
