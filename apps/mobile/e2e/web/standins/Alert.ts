/** `Alert` shows nothing in react-native-web. This one writes the alert down and waits for the test to press a button. */

import type { AlertButton } from 'react-native';
import { offer, type ShownAlert } from '../bridge';

const alerts: ShownAlert[] = [];
const waiting = new Map<number, AlertButton[]>();
offer({
  alerts,
  pressAlert(id, text) {
    const shown = alerts.find((a) => a.id === id);
    const button = waiting.get(id)?.find((b) => (b.text ?? 'OK') === text);
    if (!shown || !button) throw new Error(`No waiting alert ${id} with a button "${text}".`);
    waiting.delete(id);
    shown.pressed = text;
    button.onPress?.();
  },
});

export default class Alert {
  static alert(title: string, message?: string, buttons?: AlertButton[]): void {
    const all = buttons?.length ? buttons : [{ text: 'OK' }];
    const id = alerts.length + 1;
    waiting.set(id, all);
    alerts.push({ id, title, message: message ?? '', buttons: all.map((b) => ({ text: b.text ?? 'OK', style: b.style })), pressed: null });
  }
}
