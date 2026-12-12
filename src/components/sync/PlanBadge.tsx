import type { UserInfo } from '../../../shared/api';
import { formatMedium, toDateStr } from '../../lib/dates';

const DAY = 86_400_000;

export function planText(user: UserInfo | null, now = Date.now()): string {
  if (!user) return 'Free';
  if (user.plan === 'premium' && user.premiumUntil && user.premiumUntil > now) {
    return `Premium until ${formatMedium(toDateStr(new Date(user.premiumUntil)))}`;
  }
  if (user.plan === 'trial' && user.trialEndsAt && user.trialEndsAt > now) {
    const days = Math.max(1, Math.ceil((user.trialEndsAt - now) / DAY));
    return `Trial · ${days} day${days === 1 ? '' : 's'} left`;
  }
  return 'Free';
}

export function PlanBadge({ user }: { user: UserInfo | null }) {
  const text = planText(user);
  const kind = text.startsWith('Premium') ? 'premium' : text.startsWith('Trial') ? 'trial' : 'free';
  return <span className={'plan-badge plan-' + kind}>{text}</span>;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}
