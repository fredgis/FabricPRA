import { objectives } from './model';
import type { Plan, Run } from './types';

export function recoveryReport(plan: Plan, runs: Run[], now: number, demo: boolean) {
  const { age, elapsed, stale, latest, exercise } = objectives(plan, runs, now);
  return {
    demo,
    asOf: new Date(now).toISOString(),
    policy: {
      rpoMinutes: plan.rpo,
      rtoMinutes: plan.rto,
      maxExerciseDays: plan.maxExerciseDays ?? 30,
      retentionDays: plan.evidenceRetentionDays ?? 90,
      timeZone: 'UTC',
    },
    varianceMs: {
      rpo: age === undefined || !plan.rpo ? null : age - plan.rpo * 60000,
      rto: elapsed === undefined || !plan.rto ? null : elapsed - plan.rto * 60000,
    },
    exerciseExpired: stale,
    scope: plan.sources.map((s) => s.path),
    ageMs: age ?? null,
    restoreMs: elapsed ?? null,
    backup: latest?.receipt ?? null,
    exercise: exercise?.receipt ?? null,
    exclusions: 'Workspace, roles, reports, semantic models and connections',
  };
}
