import { useMemo } from 'react';
import { useEditor } from '../context/WorkloadContext';
import { buildInsights } from '../insights';

export function useInsights() {
  const { basePlan, inventory, observedAt, refreshFailed } = useEditor();
  const view = useMemo(
    () => buildInsights(basePlan, inventory, observedAt ?? 0),
    [basePlan, inventory, observedAt]
  );
  return { view, incomplete: refreshFailed || view.incomplete };
}
