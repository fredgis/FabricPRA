import { useEffect, useRef, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { AlertRegular, CheckmarkCircleRegular } from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { evaluate, transition, type Incident } from '../policy';
import { definitionKey, digest } from '../model';
import './policy.css';

type Metric = 'rpo' | 'rto';
type Incidents = Partial<Record<Metric, Incident>>;
const metrics: Metric[] = ['rpo', 'rto'];

function save(key: string, incidents: Incidents) {
  try {
    localStorage.setItem(key, JSON.stringify(incidents));
  } catch {
    /* Embedded storage may be disabled. */
  }
}

export function PlanMonitor() {
  const {
    gateway,
    plan,
    inventory,
    observedAt,
    dirty,
    refreshFailed,
    loading,
    show,
    navigate,
    refresh,
    busy,
    polling,
  } = useEditor();
  const t = useWords();
  const [alerts, setAlerts] = useState<Incidents>({});
  const previous = useRef<{ key: string; alerts: Incidents }>({ key: '', alerts: {} });
  const opened = useRef(false);
  const actor = gateway.context.actor;
  const owner = actor && actor === plan.objectiveOwner;
  useEffect(() => {
    if (!owner || busy || loading || polling || dirty || gateway.context.canRead === false) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh(false, { background: true, includeSchedules: false });
    }, 60000);
    return () => clearInterval(timer);
  }, [owner, busy, loading, polling, dirty, gateway, refresh]);
  useEffect(() => {
    if (
      !opened.current &&
      !gateway.demo &&
      new URLSearchParams(location.search).get('view') === 'objectives'
    ) {
      opened.current = true;
      navigate('Executions');
      show({ kind: 'objectives' });
    }
  }, [gateway, navigate, show]);
  useEffect(() => {
    if (
      !owner ||
      dirty ||
      !observedAt ||
      refreshFailed ||
      loading ||
      inventory.problems.length ||
      gateway.context.canRead === false
    )
      return;
    let active = true;
    void digest(`${actor}:${definitionKey(plan)}`).then((scope) => {
      if (!active) return;
      const key = `fabricpra:thresholds:1:${scope}`;
      const store = previous.current;
      if (store.key !== key) {
        store.key = key;
        store.alerts = {};
        if (!gateway.demo)
          try {
            const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
            if (saved && typeof saved === 'object') store.alerts = saved;
          } catch {
            /* Use the in-memory state. */
          }
      }
      const current = evaluate(plan, inventory.runs, observedAt);
      const next: Incidents = {};
      for (const metric of metrics) {
        const change = transition(store.alerts[metric], current[metric].state, observedAt);
        if (change.incident) next[metric] = change.incident;
        if (!change.event || !change.incident) continue;
        const resolved = change.event === 'resolved';
        const title = `FabricPRA · ${metric.toUpperCase()}`;
        const message = resolved
          ? t('Back within target.', 'Retour dans la cible.')
          : t(
              'Recovery objective breached. Review the evidence.',
              'Objectif dépassé. Consultez les preuves de reprise.'
            );
        void gateway
          .notifyIncident?.(
            `${scope}-${metric}-${change.incident.openedAt}`,
            title,
            message,
            resolved,
            t('Open plan', 'Ouvrir le plan')
          )
          .catch(() => undefined);
      }
      store.alerts = next;
      if (!gateway.demo) save(key, next);
      setAlerts(next);
    });
    return () => {
      active = false;
    };
  }, [actor, owner, dirty, observedAt, refreshFailed, loading, inventory, plan, gateway, t]);
  if (!owner || dirty || gateway.context.canRead === false) return null;
  return (
    <>
      {metrics.map((metric) => {
        const incident = alerts[metric];
        if (!incident || incident.acknowledgedAt) return null;
        const resolved = !!incident.resolvedAt;
        return (
          <div className={`policy-alert ${resolved ? 'resolved' : ''}`} role="status" key={metric}>
            {resolved ? <CheckmarkCircleRegular /> : <AlertRegular />}
            <b>{metric.toUpperCase()}</b>
            {resolved
              ? t('Back within target', 'Retour dans la cible')
              : t('Recovery objective breached', 'Objectif dépassé')}
            <Button size="small" appearance="subtle" onClick={() => show({ kind: 'objectives' })}>
              {t('View evidence', 'Voir les preuves')}
            </Button>
            <Button
              size="small"
              onClick={() => {
                const next = { ...alerts, [metric]: { ...incident, acknowledgedAt: Date.now() } };
                previous.current.alerts = next;
                if (!gateway.demo) save(previous.current.key, next);
                setAlerts(next);
              }}
            >
              {resolved
                ? t('Dismiss recovery', 'Masquer le retour à la normale')
                : t('Acknowledge', 'Acquitter')}
            </Button>
          </div>
        );
      })}
    </>
  );
}
