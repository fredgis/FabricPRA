import { useMemo, useState, useSyncExternalStore } from 'react';
import { CloudArrowUpRegular, TimerRegular } from '@fluentui/react-icons';
import { useEditor, useWords } from '../context/WorkloadContext';
import { displayDuration, duration, keyOf, utc } from '../model';
import { sourceLabel, type Insights } from '../insights';
import { bytes, states } from './common';
import { SourceIcon } from './OneLakeTreeBrowser';

export const backupFilters = {
  all: 'All outcomes',
  verified: 'Verified',
  partial: 'Partial',
  failed: 'Failed',
  active: 'In progress',
  unverified: 'Unverified',
  cancelled: 'Cancelled',
  expired: 'Expired',
};
export const tableFilters = {
  all: 'All tables',
  covered: 'Verified copy',
  onTime: 'Within RPO',
  overdue: 'Over RPO',
  missing: 'No verified copy',
  tested: 'Restore tested',
  untested: 'Not tested',
};
export type Explore = (mode: 'backup' | 'table', filter: string) => void;

function Legend({
  label,
  tone,
  value,
  onClick,
}: {
  label: string;
  tone: string;
  value: string;
  onClick: () => void;
}) {
  return (
    <button className="ins-legend" onClick={onClick}>
      <i className={`ins-tone ${tone}`} aria-hidden />
      <span>{label}</span>
      <b>{value}</b>
    </button>
  );
}

export function Outcomes({ view, explore }: { view: Insights; explore: Explore }) {
  const t = useWords();
  const { finished, rate, successful, active } = view.summary;
  const partial = view.backups.filter((b) => b.run.status === 'partial').length;
  const parts = [
    ['verified', successful, 0],
    ['partial', partial, successful],
    ['failed', finished - successful - partial, successful + partial],
  ] as const;
  const percent = rate == null ? t('N/A') : `${rate.toLocaleString(t('en-US'))}%`;
  const result = `${successful} ${t('of')} ${finished} ${t('assessed')}`;
  return (
    <section className="ins-outcomes">
      <h3>{t('Backup outcomes')}</h3>
      <div className="ins-key-chart">
        <div className="ins-ring" role="img" aria-label={`${percent} ${t('verified')}, ${result}`}>
          <svg viewBox="0 0 140 140" aria-hidden>
            <circle className="ins-rail" cx="70" cy="70" r="59" strokeWidth="17" />
            {parts.map(([key, n, start]) =>
              n ? (
                <circle
                  key={key}
                  className={`ins-tone ${key}`}
                  cx="70"
                  cy="70"
                  r="59"
                  strokeWidth="17"
                  stroke="currentColor"
                  pathLength="100"
                  strokeDasharray={`${Math.max(0.01, (100 * n) / finished - (n === finished ? 0 : 0.65))} 100`}
                  strokeDashoffset={(-100 * start) / finished}
                  transform="rotate(-90 70 70)"
                />
              ) : null
            )}
          </svg>
          <div>
            <strong>{percent}</strong>
            <small>{t('verified')}</small>
          </div>
        </div>
        <div className="ins-keys">
          {parts.map(([key, n]) => (
            <Legend
              key={key}
              tone={key}
              label={t(backupFilters[key])}
              value={String(n)}
              onClick={() => explore('backup', key)}
            />
          ))}
          <Legend
            tone="running"
            label={t('In progress')}
            value={String(active)}
            onClick={() => explore('backup', 'active')}
          />
        </div>
      </div>
      <small>
        {result} · {t('Backups only')}
      </small>
    </section>
  );
}

export function Coverage({ view, explore }: { view: Insights; explore: Explore }) {
  const t = useWords();
  const { basePlan } = useEditor();
  const n = view.tables.length;
  const series = [
    ['covered', view.tables.filter((row) => row.latest).length, 'verified'],
    ['onTime', basePlan.rpo ? view.tables.filter((row) => row.withinRpo).length : null, 'on-time'],
    ['tested', view.tables.filter((row) => row.latest?.backup.test).length, 'tested'],
  ] as const;
  return (
    <section className="ins-coverage">
      <h3>{t('Delta table coverage')}</h3>
      {n ? (
        <>
          <div className="ins-key-chart">
            <div className="ins-ring ins-orbits" aria-hidden>
              <svg viewBox="0 0 140 140">
                {series.map(([key, value, tone], i) => (
                  <g key={key} transform="rotate(135 70 70)" strokeWidth="10" strokeLinecap="round">
                    <circle
                      className="ins-rail"
                      cx="70"
                      cy="70"
                      r={63 - 15 * i}
                      pathLength="100"
                      strokeDasharray="75 100"
                    />
                    {value ? (
                      <circle
                        className={`ins-tone ${tone}`}
                        stroke="currentColor"
                        cx="70"
                        cy="70"
                        r={63 - 15 * i}
                        pathLength="100"
                        strokeDasharray={`${(75 * value) / n} 100`}
                      />
                    ) : null}
                  </g>
                ))}
              </svg>
              <div>
                <strong>{n.toLocaleString(t('en-US'))}</strong>
                <small>{t('tables')}</small>
              </div>
            </div>
            <div className="ins-keys">
              {series.map(([key, value, tone]) => (
                <Legend
                  key={key}
                  tone={tone}
                  label={t(tableFilters[key])}
                  value={value === null ? t('Off') : `${value}/${n}`}
                  onClick={() => explore('table', value === null ? 'all' : key)}
                />
              ))}
            </div>
          </div>
          <small>
            {t('Latest usable point per table')} ·{' '}
            {basePlan.rpo ? `RPO ${displayDuration(basePlan.rpo * 60000, t('en-US'))}` : t('RPO not set')}
          </small>
        </>
      ) : (
        <p className="ins-muted">{t('No Delta tables in the linked backups.')}</p>
      )}
    </section>
  );
}

const narrow = matchMedia('(max-width: 700px)');
const watchWidth = (notify: () => void) => {
  narrow.addEventListener('change', notify);
  return () => narrow.removeEventListener('change', notify);
};

export function Durations({ view }: { view: Insights }) {
  const t = useWords();
  const { show } = useEditor();
  const compact = useSyncExternalStore(watchWidth, () => narrow.matches);
  const samples = view.backups.slice(0, compact ? 4 : 12).reverse();
  const [highlight, setHighlight] = useState<string>();
  const selected = samples.find((b) => b.key === highlight)?.run;
  const elapsed = selected && duration(selected);
  const max = Math.max(0, ...samples.map((b) => duration(b.run) ?? 0));
  const format = (ms: number) => displayDuration(ms, t('en-US'));
  const dates = samples.map((b) => utc(b.run.started));
  const sameDay = dates[0]?.slice(0, 10) === dates.at(-1)?.slice(0, 10);
  return (
    <section className="ins-duration">
      <div className="ins-between">
        <h3>{t('Backup duration')}</h3>
        <small>
          {selected
            ? `${utc(selected.started).slice(11)} UTC · ${t(states[selected.status])}${elapsed != null ? ` (${format(elapsed)})` : ''}`
            : `${t('Latest starts')} · UTC`}
        </small>
      </div>
      {samples.length ? (
        <>
          <div className="ins-columns" role="group" aria-label={t('Open a backup by start time')}>
            <div className="ins-axis" aria-hidden>
              <span>{max ? format(max) : ''}</span>
              <span>{max > 120000 ? format(max / 2) : ''}</span>
              <span>0</span>
            </div>
            <div className="ins-bars">
              {samples.map(({ run, name, key }, i) => {
                const ms = duration(run);
                const stamp = dates[i];
                const label = `${name}, ${stamp} UTC, ${t(states[run.status])}${ms != null ? `, ${format(ms)}` : ''}`;
                return (
                  <button
                    key={key}
                    className={`ins-tone ${run.status}`}
                    aria-label={label}
                    title={label}
                    onMouseEnter={() => setHighlight(key)}
                    onMouseLeave={() => setHighlight(undefined)}
                    onFocus={() => setHighlight(key)}
                    onBlur={() => setHighlight(undefined)}
                    onClick={() => show({ kind: 'map', selection: { kind: 'backup', key } })}
                  >
                    {ms == null ? (
                      <TimerRegular aria-hidden />
                    ) : (
                      <span style={{ height: `${max ? (100 * ms) / max : 0}%` }} />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="ins-between ins-date-axis">
            <small>{sameDay ? dates[0].slice(11) : dates[0]}</small>
            <small>{t('Select a run to map it')}</small>
            <small>{samples.length > 1 ? (sameDay ? dates.at(-1)?.slice(11) : dates.at(-1)) : ''}</small>
          </div>
        </>
      ) : (
        <p className="ins-muted">{t('No backup runs in Fabric history.')}</p>
      )}
    </section>
  );
}

/** The right end of each ribbon is proportional to its share of all verified bytes. */
export function VolumeFlow({ view }: { view: Insights }) {
  const t = useWords();
  const { show } = useEditor();
  const rows = useMemo(
    () =>
      Array.from(view.objects.values())
        .filter((row) => row.volume > 0)
        .sort((a, b) => b.volume - a.volume),
    [view]
  );
  const top = rows.slice(0, 6);
  const rest = rows.slice(6).reduce((n, row) => n + row.volume, 0);
  const amounts = top.map((row) => row.volume);
  if (rest) amounts.push(rest);
  const height = amounts.length * 48;
  const largest = Math.max(...amounts);
  let total = 0;
  const flows = amounts.map((size, i) => {
    const center = 24 + i * 48;
    const radius = (16 * size) / largest;
    const lo = (height * total) / view.volume;
    total += size;
    const hi = (height * total) / view.volume;
    return `M0 ${center - radius} C52 ${center - radius} 54 ${lo} 100 ${lo} V${hi} C54 ${hi} 52 ${center + radius} 0 ${center + radius} Z`;
  });
  return (
    <section className="ins-volume ins-panel">
      <h3>{t('Verified volume by source')}</h3>
      <div className="ins-volume-total">
        <strong>{bytes(view.volume)}</strong>
        <span>
          {view.files.toLocaleString(t('en-US'))} {t('files')}
        </span>
      </div>
      <small>
        {view.points} {t('usable points')} · {view.tested} {t('restore tested')}
      </small>
      {rows.length ? (
        <>
          <div className="ins-between ins-volume-head">
            <b>OneLake</b>
            <b>
              <CloudArrowUpRegular aria-hidden /> ADLS Gen2
            </b>
          </div>
          <div className="ins-flows">
            {flows.map((path, i) => {
              const row = top[i];
              const content = row ? (
                <>
                  <SourceIcon kind={row.source.kind} />
                  <span>
                    {sourceLabel(row.source)}
                    <small>{row.source.lake.name}</small>
                  </span>
                </>
              ) : (
                <span>{t('Other objects')}</span>
              );
              return (
                <div key={i} className={`ins-stream ins-stream-${i}`}>
                  {row ? (
                    <button
                      onClick={() =>
                        show({ kind: 'map', selection: { kind: 'source', key: keyOf(row.source) } })
                      }
                      title={`${row.source.lake.name} / ${row.source.path}`}
                    >
                      {content}
                      <b>{bytes(amounts[i])}</b>
                    </button>
                  ) : (
                    <div>
                      {content}
                      <b>{bytes(rest)}</b>
                    </div>
                  )}
                  <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden>
                    <path d={path} />
                  </svg>
                </div>
              );
            })}
          </div>
          <small>{t('Sums each verified copy, including repeated data.')}</small>
        </>
      ) : (
        <p className="ins-muted">{t('Verified copies with recorded bytes will appear here.')}</p>
      )}
    </section>
  );
}
