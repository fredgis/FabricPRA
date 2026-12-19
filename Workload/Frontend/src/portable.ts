import { normalize, validateSelection, uuid } from './model';
import type { Destination, Item, Plan, Source } from './types';

interface Portable {
  format: 'fabricpra/selection-1';
  lakes: string[];
  sources: { slot: string; path: string; kind: Source['kind'] }[];
  destination: Destination;
  rpo: number;
  rto: number;
  maxExerciseDays?: number;
  evidenceRetentionDays?: number;
}

export function exportTemplate(plan: Plan) {
  const destination = normalize(plan.destination);
  validateSelection({ ...plan, destination });
  const lakes = new Map(plan.sources.map((s) => [s.lake.id, s.lake.name]));
  const keys = Array.from(lakes.keys());
  const template: Portable = {
    format: 'fabricpra/selection-1',
    lakes: Array.from(lakes.values()),
    sources: plan.sources.map((s) => ({
      slot: String(keys.indexOf(s.lake.id) + 1),
      path: s.path,
      kind: s.kind,
    })),
    destination,
    rpo: plan.rpo,
    rto: plan.rto,
    maxExerciseDays: plan.maxExerciseDays,
    evidenceRetentionDays: plan.evidenceRetentionDays,
  };
  return JSON.stringify(template, null, 2);
}

export function parseTemplate(text: string): Portable {
  if (text.length > 512000) throw new Error('This template exceeds 500 KiB.');
  const value = JSON.parse(text) as Portable;
  if (
    value?.format !== 'fabricpra/selection-1' ||
    !Array.isArray(value.lakes) ||
    value.lakes.length < 1 ||
    value.lakes.length > 100 ||
    !value.lakes.every((n) => typeof n === 'string' && n.length > 0 && n.length < 512) ||
    !Array.isArray(value.sources) ||
    !value.destination ||
    ![value.rpo, value.rto].every((v) => Number.isSafeInteger(v) && v >= 0 && v <= 5256000) ||
    ![value.maxExerciseDays, value.evidenceRetentionDays].every(
      (v) => v === undefined || (Number.isSafeInteger(v) && v >= 1 && v <= 3650)
    )
  )
    throw new Error('Unsupported plan template.');
  const lakes = value.lakes.map((name) => ({ id: crypto.randomUUID(), name }));
  const sources = value.sources.map(({ slot, path, kind }) => {
    if (
      typeof slot !== 'string' ||
      !/^[1-9]\d{0,2}$/.test(slot) ||
      !lakes[Number(slot) - 1] ||
      typeof path !== 'string'
    )
      throw new Error('Invalid lakehouse or source.');
    return { lake: lakes[Number(slot) - 1], kind, path };
  });
  validateSelection({ sources, destination: normalize(value.destination) });
  return value;
}

export function bindTemplate(plan: Plan, template: Portable, binding: Record<string, Item>): Plan {
  const sources = template.sources.map(({ slot, path, kind }) => {
    const lake = binding[slot];
    if (!lake || !uuid.test(lake.id)) throw new Error('Choose a local lakehouse for each source.');
    return { lake: { id: lake.id, name: lake.name }, path, kind };
  });
  const selected = {
    ...plan,
    sources,
    destination: normalize(template.destination),
    rpo: template.rpo,
    rto: template.rto,
    maxExerciseDays: template.maxExerciseDays,
    evidenceRetentionDays: template.evidenceRetentionDays,
  };
  validateSelection(selected);
  return selected;
}
