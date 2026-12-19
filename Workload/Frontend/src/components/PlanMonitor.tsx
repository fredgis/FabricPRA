import { useEffect, useRef, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { AlertRegular, CheckmarkCircleRegular } from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { evaluate, transition, type Incident } from '../policy';
import {
  advanceInbox,
  acknowledge,
  claimDelivery,
  metrics,
  type Metric,
  type Alerts as Incidents,
  type Store,
} from '../alertInbox';
import { definitionKey, digest } from '../model';
import './policy.css';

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
    policyPlan: plan,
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
  const [warning, setWarning] = useState('');
  const inbox = useRef<Store>();
  const [acknowledging, setAcknowledging] = useState(false);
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
      show({ kind: 'objectives', monitored: true });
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
    void digest(`${actor}:${definitionKey(plan)}`).then(async (scope) => {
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
      const send = (metric: Metric, incident: Incident) => {
        const resolved = !!incident.resolvedAt;
        return gateway.notifyIncident?.(
          `${scope}-${metric}-${incident.resolvedAt ?? incident.openedAt}`,
          `FabricPRA · ${metric.toUpperCase()}`,
          resolved ? t('Back within target.') : t('Recovery objective breached. Review the evidence.'),
          resolved,
          t('Open plan')
        );
      };
      inbox.current = undefined;
      setWarning('');
      if (plan.sharedAlerts && gateway.alertInbox) {
        try {
          const remote = await gateway.alertInbox(plan);
          if (!active) return;
          const record = await advanceInbox(
            remote,
            { rpo: current.rpo.state, rto: current.rto.state },
            observedAt
          );
          if (!active) return;
          inbox.current = remote;
          setAlerts(record.alerts);
          for (const metric of metrics) {
            const entry = record.alerts[metric];
            if (
              active &&
              entry &&
              !entry.fabric &&
              !entry.acknowledgedAt &&
              (await claimDelivery(remote, metric, entry, 'fabric'))
            )
              await send(metric, entry)?.catch(() =>
                setWarning('The Fabric notification could not be shown. Check the incident below.')
              );
          }
          return;
        } catch {
          if (!active) return;
          setWarning(
            'Shared alerts are unavailable. Displaying local state only. Check Blob permissions and refresh.'
          );
        }
      }
      const next: Incidents = {};
      for (const metric of metrics) {
        const change = transition(store.alerts[metric], current[metric].state, observedAt);
        if (change.incident) next[metric] = change.incident;
        if (!change.event || !change.incident) continue;
        void send(metric, change.incident)?.catch(() => undefined);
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
      {warning ? (
        <div className="policy-alert" role="alert">
          {warning}
        </div>
      ) : null}
      {metrics.map((metric) => {
        const incident = alerts[metric];
        if (!incident || incident.acknowledgedAt) return null;
        const resolved = !!incident.resolvedAt;
        return (
          <div className={`policy-alert ${resolved ? 'resolved' : ''}`} role="status" key={metric}>
            {resolved ? <CheckmarkCircleRegular /> : <AlertRegular />}
            <b>{metric.toUpperCase()}</b>
            {resolved ? t('Back within target') : t('Recovery objective breached')}
            <Button
              size="small"
              appearance="subtle"
              onClick={() => show({ kind: 'objectives', monitored: true })}
            >
              {t('View evidence')}
            </Button>
            <Button
              size="small"
              disabled={acknowledging}
              onClick={() => {
                if (plan.sharedAlerts && inbox.current) {
                  setAcknowledging(true);
                  void acknowledge(inbox.current, metric, incident, Date.now())
                    .then((snapshot) => setAlerts(snapshot.alerts))
                    .catch(() =>
                      setWarning('Acknowledgement not confirmed. Refresh the incident before trying again.')
                    )
                    .finally(() => setAcknowledging(false));
                  return;
                }
                const next = { ...alerts, [metric]: { ...incident, acknowledgedAt: Date.now() } };
                previous.current.alerts = next;
                if (!gateway.demo) save(previous.current.key, next);
                setAlerts(next);
              }}
            >
              {resolved ? t('Dismiss recovery') : t('Acknowledge')}
            </Button>
          </div>
        );
      })}
    </>
  );
}
