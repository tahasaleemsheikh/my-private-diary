import { PartyPopper } from 'lucide-react';
import type { Goal } from '../../lib/types';
import { goalProgress, goalReached, goalSaved } from '../../lib/wallets';

/**
 * Progress towards a savings goal. One hue (the chart blue); reaching the goal is said in words
 * with an icon, never by colour alone.
 */
export function GoalMeter({ goal, format, compact }: { goal: Goal; format: (minor: number) => string; compact?: boolean }) {
  const saved = Math.max(0, goalSaved(goal));
  const pct = goalProgress(goal);
  const reached = goalReached(goal);
  return (
    <div className={'goal-meter' + (compact ? ' compact' : '')}>
      <div className="goal-meter-head">
        <span className="num">
          <strong>{format(saved)}</strong> <span className="muted">of {format(goal.target)}</span>
        </span>
        <span className="num goal-pct">{Math.floor(Math.min(pct, 9.99) * 100)}%</span>
      </div>
      <div
        className="meter goal-track"
        role="progressbar"
        aria-label={`${goal.name}: saved`}
        aria-valuemin={0}
        aria-valuemax={goal.target}
        aria-valuenow={Math.min(saved, goal.target)}
        aria-valuetext={`${format(saved)} of ${format(goal.target)}`}
      >
        <span style={{ width: `${Math.min(100, pct * 100)}%` }} />
      </div>
      {reached && (
        <div className="goal-reached small">
          <PartyPopper size={15} aria-hidden="true" /> Goal reached!
        </div>
      )}
    </div>
  );
}
