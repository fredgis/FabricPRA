import { objectives } from './model';
import type { Plan, Run } from './types';

export type TargetState = 'unset' | 'unknown' | 'expired' | 'met' | 'over';
export function assess(
  ms: number | undefined,
  minutes: number,
  stale = false
): { state: TargetState; deltaMs?: number } {
  if (!minutes) return { state: 'unset' };
  if (stale) return { state: 'expired' };
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return { state: 'unknown' };
  const deltaMs = ms - minutes * 60000;
  return { state: deltaMs > 0 ? 'over' : 'met', deltaMs };
}

export interface Incident {
  openedAt: number;
  acknowledgedAt?: number;
  resolvedAt?: number;
}
type Change = { incident?: Incident; event?: 'opened' | 'resolved' };
export function transition(previous: Incident | undefined, state: TargetState, now: number): Change {
  const active = previous && !previous.resolvedAt;
  if ((state === 'over' || state === 'expired') && !active)
    return { incident: { openedAt: now }, event: 'opened' };
  if (active && state === 'met')
    return { incident: { openedAt: previous.openedAt, resolvedAt: now }, event: 'resolved' };
  if (state === 'unset') return {};
  return { incident: previous };
}

export function evaluate(plan: Plan, runs: Run[], now: number) {
  const { age, elapsed, stale, latest, exercise } = objectives(plan, runs, now);
  return {
    rpo: { ...assess(age, plan.rpo), measuredMs: age, targetMinutes: plan.rpo },
    rto: { ...assess(elapsed, plan.rto, stale), measuredMs: elapsed, targetMinutes: plan.rto },
    latest,
    exercise,
  };
}
