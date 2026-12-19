import { useId, useMemo } from 'react';
import { Button } from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
  ChartMultipleColor,
  CheckmarkCircleRegular,
  ClockRegular,
  InfoRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { definitionKey, objectives, utc } from '../model';
import { exerciseEnd, expiredEvidence } from '../recoveryEvidence';
import type { Plan, Run } from '../types';

const minute = 60000;
type Sample = { at: number; ms: number };

function timeValue(ms: number, locale: string) {
  const [unit, divisor] =
    ms >= minute ? (['min', minute] as const) : ms >= 1000 ? (['s', 1000] as const) : (['ms', 1] as const);
  return `${(ms / divisor).toLocaleString(locale, { maximumFractionDigits: 1 })} ${unit}`;
}

// A point only became available when verification finished. Between completions its age
// increases with wall time; a late job with an older data timestamp cannot reset the curve.
function ageHistory(plan: Plan, runs: Run[], now: number, age?: number) {
  if (age === undefined) return [];
  const scope = definitionKey(plan);
  const linked = new Set(
    plan.notebooks
      .filter(
        (b) =>
          !b.restore && definitionKey({ ...plan, sources: b.sources, destination: b.destination }) === scope
      )
      .map((b) => b.id)
  );
  const completed = runs
    .flatMap((r) =>
      linked.has(r.book.id) && r.status === 'verified' && r.receipt && r.ended && !expiredEvidence(r, now)
        ? [{ at: Date.parse(r.ended), asOf: Date.parse(r.receipt.asOf) }]
        : []
    )
    .sort((a, b) => a.at - b.at);
  const samples: Sample[] = [];
  let current: number | undefined;
  for (const { at, asOf } of completed) {
    if (at > now || asOf > at || (current !== undefined && asOf <= current)) continue;
    if (current !== undefined) samples.push({ at, ms: at - current });
    samples.push({ at, ms: at - asOf });
    current = asOf;
  }
  if (current !== now - age) return [];
  samples.push({ at: now, ms: age });
  return samples.slice(-24);
}

function testHistory(runs: Run[], now: number, latest?: Run) {
  if (!latest?.receipt) return [];
  const { point, hash } = latest.receipt;
  return runs
    .flatMap((r) => {
      const test = r.book.restore;
      if (
        !test ||
        test.point !== point ||
        test.digest !== hash ||
        r.status !== 'verified' ||
        !r.receipt ||
        !r.ended
      )
        return [];
      if (expiredEvidence(r, now)) return [];
      const at = Date.parse(exerciseEnd(r)!);
      const ms = at - Date.parse(test.confirmedAt ?? r.started);
      return ms >= 0 && at <= now ? [{ at, ms }] : [];
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, 3)
    .reverse();
}

type Plot = {
  samples: Sample[];
  value: number;
  goal: number;
  label: string;
};

function ceiling({ value, goal, samples }: Plot) {
  const minutes = Math.max(1, value / minute, goal, ...samples.map((p) => p.ms / minute));
  const step = 10 ** Math.floor(Math.log10(minutes)) / 2;
  return Math.ceil((minutes * 1.25) / step) * step;
}

function AgePlot(props: Plot) {
  const { samples, goal, label } = props;
  const id = useId();
  const t = useWords();
  const limit = ceiling(props);
  const start = samples[0].at;
  const end = samples[samples.length - 1].at;
  const y = (ms: number) => 80 - (80 * ms) / (limit * minute);
  const threshold = y(goal * minute);
  const path = samples
    .map(({ at, ms }, index) => `${index ? 'L' : 'M'}${(360 * (at - start)) / (end - start)},${y(ms)}`)
    .join(' ');
  const format = new Intl.DateTimeFormat(t('en-GB', 'fr-FR'), {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    ...(end - start >= 86400000 ? { day: 'numeric', month: 'short' } : {}),
  });
  return (
    <div className="age-plot">
      <div className="plot-ticks" aria-hidden>
        <span>{limit.toLocaleString(t('en-US', 'fr-FR'))}</span>
        {goal > 0 && threshold > 14 && threshold < 66 ? (
          <b style={{ top: `${threshold * 1.25}%` }}>{goal}</b>
        ) : null}
        <span>0</span>
      </div>
      <svg viewBox="0 0 360 80" preserveAspectRatio="none" role="img" aria-label={label}>
        <desc>
          {t('Age since each verified copy became available.', 'Âge à partir de chaque vérification.')}{' '}
          {samples
            .filter((_, i) => i % 2 === 0)
            .map(
              ({ at, ms }) => `${utc(new Date(at).toISOString())} UTC: ${timeValue(ms, t('en-US', 'fr-FR'))}`
            )
            .join('; ')}
        </desc>
        <defs>
          <linearGradient id={id} x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".26" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".04" />
          </linearGradient>
          <clipPath id={`${id}-over`}>
            <rect width="360" height={threshold} />
          </clipPath>
        </defs>
        <path className="plot-guide" d="M0,0H360 M0,40H360 M0,80H360" />
        <path fill={`url(#${id})`} d={`${path} L360,80 H0 Z`} />
        <path className="plot-line" d={path} />
        {goal > 0 ? (
          <>
            <path className="plot-line excess" clipPath={`url(#${id}-over)`} d={path} />
            <path className="plot-target" d={`M0,${threshold}H360`} />
          </>
        ) : null}
        {samples.map(({ at, ms }, i) =>
          i % 2 === 0 || i === samples.length - 1 ? (
            <circle
              key={i}
              className={goal > 0 && ms > goal * minute ? 'excess' : undefined}
              cx={(360 * (at - start)) / (end - start)}
              cy={y(ms)}
              r={i === samples.length - 1 ? 4 : 3}
            >
              <title>
                {utc(new Date(at).toISOString())} UTC: {timeValue(ms, t('en-US', 'fr-FR'))}
              </title>
            </circle>
          ) : null
        )}
      </svg>
      <div className="plot-axis" aria-hidden>
        <span>{format.format(start)}</span>
        <span>{format.format(end)} UTC</span>
      </div>
    </div>
  );
}

function DurationPlot(props: Plot) {
  const { value, samples, goal, label } = props;
  const t = useWords();
  const locale = t('en-US', 'fr-FR');
  const limit = ceiling(props);
  const x = (ms: number) => (360 * ms) / (limit * minute);
  const target = x(goal * minute);
  const history = samples.slice(0, -1);
  return (
    <div className="duration-plot">
      <svg viewBox="0 0 360 80" preserveAspectRatio="none" role="img" aria-label={label}>
        <desc>
          {samples
            .map(({ at, ms }) => `${utc(new Date(at).toISOString())} UTC: ${timeValue(ms, locale)}`)
            .join('; ')}
        </desc>
        <path className="plot-guide" d="M0,8V80 M90,8V80 M180,8V80 M270,8V80 M360,8V80 M0,80H360" />
        {goal > 0 ? <rect className="plot-band" y="8" width={target} height="72" /> : null}
        {history.map(({ at, ms }, i) => (
          <rect key={i} className="past-test" y={12 + i * 14} rx="3" width={x(ms)} height="9">
            <title>
              {utc(new Date(at).toISOString())} UTC: {timeValue(ms, locale)}
            </title>
          </rect>
        ))}
        <rect className="current-test" y={history.length ? 48 : 33} width={x(value)} height="22" rx="4" />
        {goal > 0 ? <path className="plot-target" d={`M${target},4V80`} /> : null}
        <circle cx={x(value)} cy={history.length ? 59 : 44} r="4" />
      </svg>
      <div className="plot-axis" aria-hidden>
        <span>0</span>
        {target > 48 && target < 292 ? <b style={{ left: `${(100 * goal) / limit}%` }}>{goal}</b> : null}
        <span>{limit.toLocaleString(locale)} min</span>
      </div>
    </div>
  );
}

function Comparison({
  type,
  value,
  goal,
  run,
  samples,
  stale,
  incomplete,
}: {
  type: 'RPO' | 'RTO';
  value?: number;
  goal: number;
  run?: Run;
  incomplete?: Run;
  samples: Sample[];
  stale: boolean;
}) {
  const { show } = useEditor();
  const t = useWords();
  const locale = t('en-US', 'fr-FR');
  const point = type === 'RPO';
  const source = incomplete?.book.sources.find((_, i) => incomplete.receipt?.checks[i]?.ok === false);
  const title = point ? t('Recovery point age', 'Âge du point') : t('Restore test duration', 'Durée du test');
  const evidence = point ? run?.receipt?.asOf : run && exerciseEnd(run);
  const delta = value === undefined ? undefined : value - goal * minute;
  const measured = value == null ? t('Not measured', 'Non mesuré') : timeValue(value, locale);
  const target = goal ? `${t('Target', 'Cible')} ${goal} min` : t('Target not set', 'Cible non définie');
  const result = !goal
    ? t('Not defined', 'Non défini')
    : stale
      ? t('Stale evidence', 'Preuve ancienne')
      : delta === undefined
        ? t('No matching evidence', 'Aucune preuve correspondante')
        : delta === 0
          ? t('At target', 'Cible atteinte')
          : delta > 0
            ? `${timeValue(delta, locale)} ${t('over target', 'au-dessus de la cible')}`
            : `${timeValue(-delta, locale)} ${t('under target', 'sous la cible')}`;
  const unknown = stale || !goal || delta === undefined;
  const over = !unknown && delta > 0;
  const Icon = unknown
    ? stale
      ? ClockRegular
      : InfoRegular
    : over
      ? WarningRegular
      : CheckmarkCircleRegular;
  const label = `${type}: ${title}. ${measured}. ${target}. ${result}.`;
  const Plot =
    point && samples.length && samples[0].at < samples[samples.length - 1].at ? AgePlot : DurationPlot;
  return (
    <figure className={`comparison ${unknown ? 'unknown' : over ? 'over' : 'within'}`}>
      <figcaption>
        <h3>
          <strong>{type}</strong> {title}
        </h3>
        <div className="reading">
          <strong>{measured}</strong>
          <small className={goal ? 'target-key' : undefined}>{target}</small>
        </div>
        <div className="result">
          <Icon aria-hidden />
          {result}
        </div>
        {run && evidence ? (
          <div className="evidence-link">
            <button className="text-button" onClick={() => show({ kind: 'detail', run })}>
              {point ? t('Copy details', 'Détail de la copie') : t('Test report', 'Rapport de test')}
            </button>
            <time dateTime={evidence}>{utc(evidence)} UTC</time>
          </div>
        ) : null}
        {incomplete && source ? (
          <button
            className="source-issue text-button"
            title={`${source.lake.name}/${source.path}`}
            onClick={() => show({ kind: 'detail', run: incomplete })}
          >
            {t('Incomplete source', 'Source incomplète')} : {source.path.split('/').at(-1)}
          </button>
        ) : null}
      </figcaption>
      {value !== undefined ? (
        <Plot samples={samples} value={value} goal={goal} label={label} />
      ) : (
        <div className="plot-empty" role="img" aria-label={label}>
          {goal > 0 ? (
            <svg className="empty-target" viewBox="0 0 280 52" aria-hidden="true">
              <path d="M8 36H272M8 31V41M272 31V41" className="plot-guide" />
              <path d="M140 17V43" className="plot-target" />
              <text x="140" y="12" textAnchor="middle">
                {target}
              </text>
            </svg>
          ) : null}
          {run
            ? t('No current measurement', 'Aucune mesure actuelle')
            : point
              ? t('No verified copy', 'Aucune copie vérifiée')
              : t('No verified test for this copy', 'Aucun test vérifié pour cette copie')}
        </div>
      )}
    </figure>
  );
}

export default function RecoveryCharts() {
  const { plan, inventory, observedAt, refresh, refreshFailed, show, loading, busy, polling } = useEditor();
  const t = useWords();
  const measures = useMemo(() => {
    if (observedAt === undefined) return;
    const reading = objectives(plan, inventory.runs, observedAt);
    const scope = definitionKey(plan);
    const incomplete = inventory.runs.find(
      (r) =>
        !r.book.restore &&
        r.receipt &&
        ['partial', 'failed'].includes(r.status) &&
        (!reading.latest?.receipt || Date.parse(r.receipt.asOf) > Date.parse(reading.latest.receipt.asOf)) &&
        definitionKey({ ...plan, sources: r.book.sources, destination: r.book.destination }) === scope
    );
    return {
      ...reading,
      incomplete,
      ages: ageHistory(plan, inventory.runs, observedAt, reading.age),
      times: testHistory(inventory.runs, observedAt, reading.latest),
    };
  }, [plan, inventory.runs, observedAt]);
  const stale = refreshFailed || !!inventory.staleBooks?.length || !!inventory.problems.length;
  return (
    <>
      <div className="view-heading">
        <h2>{t('Executions', 'Exécutions')}</h2>
        <span className="muted">
          {t('Current plan, independent of filters', 'Plan actuel, hors filtres')}
        </span>
        <div className="actions">
          <small role="status">
            {observedAt === undefined
              ? t('No reading yet', 'Aucune mesure')
              : `${new Date(observedAt).toISOString().slice(0, 19).replace('T', ' ')} UTC`}
          </small>
          <Button
            appearance="subtle"
            icon={<ArrowClockwiseRegular />}
            disabled={busy || loading || polling}
            onClick={() => void refresh(true)}
          >
            {t('Refresh RPO/RTO', 'Actualiser RPO/RTO')}
          </Button>
          <Button icon={<ChartMultipleColor />} onClick={() => show({ kind: 'objectives' })}>
            {t('Recovery objectives', 'Objectifs de reprise')}
          </Button>
        </div>
      </div>
      {measures ? (
        <section
          className="recovery-charts"
          aria-label={t('Current plan objectives', 'Objectifs du plan actuel')}
        >
          <Comparison
            type="RPO"
            value={measures.age}
            goal={plan.rpo}
            run={measures.latest}
            incomplete={measures.incomplete}
            samples={measures.ages}
            stale={stale}
          />
          <Comparison
            type="RTO"
            value={measures.elapsed}
            goal={plan.rto}
            run={measures.exercise}
            samples={measures.times}
            stale={stale || !!measures.stale}
          />
        </section>
      ) : null}
    </>
  );
}
