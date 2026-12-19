import { useId, useMemo } from 'react';
import { Button, Select } from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
  ArrowDownloadRegular,
  CheckmarkCircleRegular,
  ClockRegular,
  InfoRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { definitionKey, displayDuration as timeValue, objectives, utc } from '../model';
import { exerciseEnd, expiredEvidence } from '../recoveryEvidence';
import { recoveryReport } from '../recoveryReport';
import { saveFile } from './common';
import type { Plan, Run } from '../types';

const minute = 60000;
type Sample = { at: number; ms: number };

// A point only became available when verification finished. Between completions its age
// increases with wall time; a late job with an older data timestamp cannot reset the curve.
function ageHistory(plan: Plan, runs: Run[], now: number, age?: number) {
  if (age === undefined) return [];
  const scope = definitionKey(plan);
  const linked = new Set(
    [...plan.notebooks, ...(plan.previousNotebooks ?? [])]
      .filter(
        (b) =>
          !b.restore && definitionKey({ ...plan, sources: b.sources, destination: b.destination }) === scope
      )
      .map((b) => `${b.id}/${b.signature}`)
  );
  const completed = runs
    .flatMap((r) =>
      linked.has(`${r.book.id}/${r.book.signature}`) &&
      r.status === 'verified' &&
      r.receipt &&
      r.ended &&
      !expiredEvidence(r, now)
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
  const format = new Intl.DateTimeFormat(t('en-GB'), {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    ...(end - start >= 86400000 ? { day: 'numeric', month: 'short' } : {}),
  });
  return (
    <div className="age-plot">
      <div className="plot-ticks" aria-hidden>
        <span>{timeValue(limit * minute, t('en-US'))}</span>
        {goal > 0 && threshold > 14 && threshold < 66 ? (
          <b style={{ top: `${threshold * 1.25}%` }}>{timeValue(goal * minute, t('en-US'))}</b>
        ) : null}
        <span>0</span>
      </div>
      <svg viewBox="0 0 360 80" preserveAspectRatio="none" role="img" aria-label={label}>
        <desc>
          {t('Age since each verified copy became available.')}{' '}
          {samples
            .filter((_, i) => i % 2 === 0)
            .map(({ at, ms }) => `${utc(new Date(at).toISOString())} UTC: ${timeValue(ms, t('en-US'))}`)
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
                {utc(new Date(at).toISOString())} UTC: {timeValue(ms, t('en-US'))}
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
  const locale = t('en-US');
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
        {target > 48 && target < 245 ? (
          <b style={{ left: `${(100 * goal) / limit}%` }}>{timeValue(goal * minute, locale)}</b>
        ) : null}
        <span>{timeValue(limit * minute, locale)}</span>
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
  const { show, trends } = useEditor();
  const t = useWords();
  const locale = t('en-US');
  const point = type === 'RPO';
  const source = incomplete?.book.sources.find((_, i) => incomplete.receipt?.checks[i]?.ok === false);
  const title = point ? t('Recovery point age') : t('Recovery test');
  const evidence = point ? run?.receipt?.asOf : run && exerciseEnd(run);
  const delta = value === undefined ? undefined : value - goal * minute;
  const measured = value == null ? t('Not measured') : timeValue(value, locale);
  const target = goal ? `${t('Target')} ${timeValue(goal * minute, locale)}` : t('Target not set');
  const result = !goal
    ? t('Not defined')
    : stale
      ? t('Stale evidence')
      : delta === undefined
        ? t('No matching evidence')
        : delta === 0
          ? t('At target')
          : delta > 0
            ? `${timeValue(delta, locale)} ${t('over target')}`
            : `${timeValue(-delta, locale)} ${t('under target')}`;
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
  const span = 1.5 * Math.max(value ?? 0, goal * minute, 1);
  const limit = (100 * goal * minute) / span;
  const Plot =
    point && samples.length && samples[0].at < samples[samples.length - 1].at ? AgePlot : DurationPlot;
  return (
    <figure className={`comparison ${unknown ? 'unknown' : over ? 'over' : 'within'}`} title={label}>
      <figcaption>
        <h3>
          {incomplete && source ? (
            <button
              className="alert-cause"
              aria-label={`${t('Incomplete source')}: ${source.path}`}
              title={`${source.lake.name}/${source.path}`}
              onClick={() => show({ kind: 'detail', run: incomplete })}
            >
              <Icon aria-hidden />
            </button>
          ) : (
            <Icon aria-hidden />
          )}
          {title} ({type})
        </h3>
        {run && evidence ? (
          <button
            className="evidence-link"
            title={`${utc(evidence)} UTC`}
            onClick={() => show({ kind: 'detail', run })}
          >
            {point ? `${t('Verified point')} ${utc(evidence).slice(11)} UTC` : t('Last exercise')}
          </button>
        ) : null}
      </figcaption>
      <div
        className={`goal-reading ${value === undefined ? 'plot-empty' : ''}`}
        role="img"
        aria-label={label}
      >
        <strong>{measured}</strong>
        <div className="bar-track">
          {value !== undefined ? (
            <div className="bar-value" style={{ width: `${(100 * value) / span}%` }} />
          ) : null}
          {goal > 0 ? <i className="plot-target" style={{ left: `${limit}%` }} /> : null}
          <span style={{ left: `clamp(64px, ${goal ? limit : 50}%, calc(100% - 64px))` }}>
            {goal ? `${t('Target')}: ${timeValue(goal * minute, locale)}` : target}
          </span>
        </div>
      </div>
      <small className={unknown || delta === 0 ? 'goal-message' : 'sr-only'}>
        {result}
        {value === undefined && !stale && goal
          ? ` · ${point ? t('No verified copy') : t('No test for this copy')}`
          : ''}
      </small>
      {trends && value !== undefined ? (
        <Plot samples={samples} value={value} goal={goal} label={label} />
      ) : null}
    </figure>
  );
}

export default function RecoveryCharts() {
  const {
    recovery,
    setScope,
    inventory,
    refresh,
    refreshFailed,
    show,
    loading,
    busy,
    dirty,
    gateway,
    writable,
  } = useEditor();
  const t = useWords();
  const { plan, book, books, monitored, fallback, runs, at: observedAt, held } = recovery;
  const name = (b: (typeof books)[number]) => inventory.available.find((i) => i.id === b.id)?.name ?? b.name;
  const measures = useMemo(() => {
    if (observedAt === undefined) return;
    const reading = objectives(plan, runs, observedAt);
    const scope = definitionKey(plan);
    const incomplete = runs.find(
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
      ages: ageHistory(plan, runs, observedAt, reading.age),
      times: testHistory(runs, observedAt, reading.latest),
    };
  }, [plan, runs, observedAt]);
  const stale = refreshFailed || !!inventory.staleBooks?.length || !!inventory.problems.length;
  const lakes = [...new Set(plan.sources.map((s) => s.lake.name))];
  const context = lakes.length === 1 ? lakes[0] : `${lakes.length} ${t('lakehouses')}`;
  const when =
    observedAt &&
    new Intl.DateTimeFormat(t('en-US'), {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(observedAt);
  return (
    <section className="recovery-charts" aria-label={t('Current plan objectives')}>
      <div className="goal-heading">
        <h2>
          <button onClick={() => show({ kind: 'objectives' })}>{t('Recovery objectives')}</button>
        </h2>
        <div className="objective-scope">
          {books.length ? (
            <Select
              size="small"
              aria-label={t('Recovery scope')}
              value={book?.id ?? 'saved'}
              title={book ? `${name(book)} · ${book.id}` : t('Saved selection')}
              onChange={(_, d) => setScope(d.value)}
            >
              {!monitored ? <option value="saved">{t('Saved selection')}</option> : null}
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {name(b)} · {b.sources.length} {t('sources')}
                  {b.id === monitored?.id ? ` · ${t('Monitored')}` : ''}
                </option>
              ))}
            </Select>
          ) : null}
          <small role="status" title={t('History filters do not change these measurements.')}>
            {held ? t('Previous reading') : context} &nbsp; / &nbsp;{' '}
            {when ? `${when} UTC` : t('No reading yet')}
          </small>
        </div>
        <div className="actions">
          <Button
            appearance="subtle"
            icon={<ArrowClockwiseRegular />}
            disabled={busy || loading}
            onClick={() => void refresh(true)}
            title={t('Refresh RPO/RTO')}
            aria-label={t('Refresh RPO/RTO')}
          />
          {writable ? (
            <Button appearance="subtle" onClick={() => show({ kind: 'alerts' })}>
              {t('Manage alerts')}
            </Button>
          ) : null}
          <Button
            className="export-report"
            appearance="primary"
            icon={<ArrowDownloadRegular />}
            disabled={!observedAt || loading || busy || dirty || stale}
            onClick={() =>
              saveFile(
                'FabricPRA-recovery.json',
                JSON.stringify(recoveryReport(plan, runs, observedAt!, gateway.demo), null, 2)
              )
            }
          >
            {t('Export report')}
          </Button>
        </div>
      </div>
      {fallback && monitored ? (
        <p className="scope-note" role="status">
          <InfoRegular aria-hidden />
          {t('No verified copy for')} {name(monitored)}.{' '}
          {t('Showing the most recent verified backup instead.')}
        </p>
      ) : null}
      {measures ? (
        <div className="goal-pair">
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
        </div>
      ) : null}
    </section>
  );
}
