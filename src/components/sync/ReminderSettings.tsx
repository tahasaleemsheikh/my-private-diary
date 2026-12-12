import { useEffect, useRef, useState } from 'react';
import { BellOff } from 'lucide-react';
import { addDays, weekdayShort } from '../../lib/dates';
import { useDiary } from '../../lib/store';
import { errorMessage } from '../../lib/sync/api';
import { disableReminder, enableReminder, pushConfigured, pushSupported } from '../../lib/sync/push';
import { useSync } from '../../lib/sync/SyncProvider';
import { Switch, useToast } from '../ui';

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const DEFAULT_TIME = '21:00';

/** Day names for 0 = Sunday … 6 = Saturday (2023-01-01 was a Sunday). */
const dayName = (d: number) => weekdayShort(addDays('2023-01-01', d));

/** "Daily writing reminder" — delivered by the sync server as a notification. */
export function ReminderSettings() {
  const { settings, updateSettings } = useDiary();
  const { authedApi } = useSync();
  const toast = useToast();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const reminder = settings.reminder ?? { enabled: false, time: DEFAULT_TIME, days: ALL_DAYS };
  const [time, setTime] = useState(reminder.time);
  const [days, setDays] = useState<number[]>(reminder.days);
  const supported = pushSupported();
  const first = useRef(true);

  useEffect(() => {
    if (!authedApi || !supported) return;
    let alive = true;
    pushConfigured(authedApi)
      .then((ok) => alive && setConfigured(ok))
      .catch(() => alive && setConfigured(false));
    return () => {
      alive = false;
    };
  }, [authedApi, supported]);

  // When the time or days change while the reminder is on, tell the server (debounced).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!reminder.enabled || !authedApi || !days.length) return;
    const t = setTimeout(() => {
      enableReminder(authedApi, time, days)
        .then(() => updateSettings({ reminder: { enabled: true, time, days } }))
        .catch((e) => toast(errorMessage(e), { tone: 'error' }));
    }, 800);
    return () => clearTimeout(t);
  }, [time, days.join(',')]);

  if (!supported || configured === false) {
    return (
      <p className="small muted acc-note">
        <BellOff size={16} aria-hidden="true" />
        {supported
          ? 'Reminders are not set up on this server yet.'
          : 'This browser cannot show reminders. Install the app on Android or use Chrome / Edge.'}
      </p>
    );
  }

  async function toggle(on: boolean) {
    if (!authedApi || busy) return;
    setBusy(true);
    try {
      if (on) {
        if (!days.length) setDays(ALL_DAYS);
        const d = days.length ? days : ALL_DAYS;
        await enableReminder(authedApi, time, d);
        await updateSettings({ reminder: { enabled: true, time, days: d } });
        toast(`Reminder set for ${time}`);
      } else {
        await disableReminder(authedApi);
        await updateSettings({ reminder: { enabled: false, time, days } });
      }
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  function toggleDay(d: number) {
    setDays((xs) => (xs.includes(d) ? xs.filter((x) => x !== d) : [...xs, d].sort()));
  }

  const order = settings.weekStartsOn === 1 ? [1, 2, 3, 4, 5, 6, 0] : ALL_DAYS;

  return (
    <div className="acc-reminder" aria-busy={busy}>
      <div className="list-row set-switch">
        <Switch
          label="Daily writing reminder"
          description="A gentle notification. It never contains anything from your diary."
          checked={reminder.enabled}
          onChange={(v) => void toggle(v)}
        />
      </div>
      {reminder.enabled && (
        <div className="list-row acc-reminder-opts">
          <label className="field acc-time">
            <span className="field-label">Reminder time</span>
            <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value || DEFAULT_TIME)} />
          </label>
          <div className="row-wrap" role="group" aria-label="Reminder days">
            {order.map((d) => (
              <button
                key={d}
                type="button"
                className={'chip chip-btn acc-day' + (days.includes(d) ? ' chip-active' : '')}
                aria-pressed={days.includes(d)}
                onClick={() => toggleDay(d)}
              >
                {dayName(d)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
