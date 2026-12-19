import { useEffect, useId, useState } from 'react';
import { Button, Input, ProgressBar } from '@fluentui/react-components';
import {
  ChevronDownRegular,
  ChevronRightRegular,
  DatabaseColor,
  DocumentColor,
  FolderFilled,
  FolderOpenRegular,
  OrganizationRegular,
  SearchRegular,
  SelectAllOnRegular,
  SelectAllOffRegular,
  TableColor,
} from '@fluentui/react-icons';
import { type Node, type Source } from '../types';
import { errorText, keyOf, toggleSource } from '../model';
import { selectLakehouse } from '../lakeSelection';
import { useEditor, useWords } from '../context/WorkloadContext';

export function SourceIcon({ kind }: { kind: Node['kind'] }) {
  const Icon = {
    delta: TableColor,
    schema: OrganizationRegular,
    lake: DatabaseColor,
    folder: FolderFilled,
    file: DocumentColor,
  }[kind];
  return <Icon aria-hidden className={`source-icon ${kind}`} />;
}
export const nameOf = (node: Node) => node.path.split('/').at(-1) || node.lake.name;
const expandable = (n: Node) => !['delta', 'file'].includes(n.kind);

function LakeActions({ node }: { node: Node }) {
  const { plan, update, perform, busy, writable, gateway } = useEditor();
  const t = useWords();
  if (!writable) return null;
  const others = plan.sources.filter((s) => s.lake.id !== node.lake.id);
  const count = plan.sources.length - others.length;
  return (
    <div className="lake-actions" role="group" aria-label={node.lake.name}>
      <Button
        size="small"
        appearance="subtle"
        icon={<SelectAllOnRegular />}
        disabled={busy}
        aria-label={`${t('Select all in')} ${node.lake.name}`}
        title={t('Select all tables and the Files folder, including items hidden by the filter.')}
        onClick={() =>
          void perform(`${t('Reading tables and files in')} ${node.lake.name}`, async () => {
            const sources = await selectLakehouse(gateway, node, plan.sources);
            update({ sources });
          })
        }
      >
        {t('Select all')}
      </Button>
      <Button
        size="small"
        appearance="subtle"
        icon={<SelectAllOffRegular />}
        disabled={busy || !count}
        aria-label={`${t('Deselect all in')} ${node.lake.name}`}
        onClick={() => update({ sources: others })}
      >
        {t('Deselect all')}
      </Button>
    </div>
  );
}

function Branch({ parent, query, depth = 0 }: { parent?: Node; query: string; depth?: number }) {
  const { gateway, plan } = useEditor(),
    t = useWords();
  const [nodes, setNodes] = useState<Node[]>();
  const [attempt, retry] = useState(0);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    setProblem('');
    setNodes(undefined);
    gateway
      .children(parent)
      .then((data) => {
        if (live) setNodes(data);
      })
      .catch((e) => {
        if (live) setProblem(errorText(e));
      });
    return () => {
      live = false;
    };
  }, [gateway, parent, attempt]);
  if (problem)
    return (
      <div role="alert" className="branch-message">
        {problem}{' '}
        <Button size="small" onClick={() => retry(attempt + 1)}>
          {t('Retry')}
        </Button>
      </div>
    );
  if (!nodes)
    return (
      <div className="branch-message" role="status">
        {t('Reading OneLake...')}
        <ProgressBar />
      </div>
    );
  if (!nodes.length)
    return (
      <p className="branch-message">
        {parent ? t('This folder is empty.') : t('No lakehouse found. Add one to this workspace first.')}
      </p>
    );
  const matches = nodes.filter(
    (n) => !query || expandable(n) || `${n.lake.name}/${n.path}`.toLowerCase().includes(query)
  );
  return matches.length ? (
    <ul>
      {matches.map((n) => (
        <Entry
          key={keyOf(n)}
          node={n}
          depth={depth}
          query={query}
          initial={
            expandable(n) &&
            ((depth === 0 && n === nodes[0]) ||
              plan.sources.some((s) => keyOf(s).startsWith(keyOf(n) + (n.path ? '/' : ''))))
          }
        />
      ))}
    </ul>
  ) : (
    <p className="branch-message">{t('No matching item.')}</p>
  );
}

function Entry({
  node,
  initial,
  query,
  depth,
}: {
  node: Node;
  initial: boolean;
  query: string;
  depth: number;
}) {
  const t = useWords();
  const { plan, writable, busy, update } = useEditor();
  const [open, setOpen] = useState(initial);
  const id = useId();
  const key = keyOf(node);
  const label = nameOf(node);
  const group = expandable(node);
  const implicit = plan.sources.some((s) => key.startsWith(keyOf(s) + '/'));
  const selected = implicit || plan.sources.some((s) => keyOf(s) === key);
  const subset =
    !selected && node.kind === 'folder' && plan.sources.some((s) => keyOf(s).startsWith(key + '/'));
  const selectable = node.kind !== 'schema' && node.kind !== 'lake';
  const toggle = () => {
    if (node.kind === 'lake' || node.kind === 'schema' || implicit || busy || !writable) return;
    const src: Source = { kind: node.kind, lake: node.lake, path: node.path };
    update({ sources: toggleSource(plan.sources, src, !selected) });
  };
  return (
    <li>
      <div
        className={`tree-row ${selected ? 'selected' : ''}`}
        style={{ paddingInlineStart: Math.min(92, depth * 16) + 4 }}
        title={`${node.lake.name}/${node.path}`}
      >
        {group ? (
          <button
            className="tree-expander"
            aria-controls={id}
            aria-expanded={open}
            aria-label={`${open ? t('Collapse') : t('Expand')} ${label}`}
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronDownRegular /> : <ChevronRightRegular />}
          </button>
        ) : (
          <span className="tree-indent" />
        )}
        {selectable ? (
          <input
            ref={(el) => {
              if (el) el.indeterminate = subset;
            }}
            type="checkbox"
            aria-label={label}
            checked={selected}
            onChange={toggle}
            disabled={implicit || busy || !writable}
          />
        ) : null}
        {node.kind === 'folder' && open ? (
          <FolderOpenRegular className="source-icon folder" />
        ) : (
          <SourceIcon kind={node.kind} />
        )}
        <button
          className="tree-name"
          disabled={!group && (!writable || implicit || busy)}
          onClick={group ? () => setOpen(!open) : toggle}
        >
          {label}
        </button>
      </div>
      {group ? (
        <div id={id} hidden={!open}>
          {open && node.kind === 'lake' ? <LakeActions node={node} /> : null}
          {open ? <Branch parent={node} query={query} depth={depth + 1} /> : null}
        </div>
      ) : null}
    </li>
  );
}

export default function OneLakeTreeBrowser() {
  const { treeKey, gateway } = useEditor(),
    t = useWords();
  const [filter, setFilter] = useState('');
  const search = t('Filter expanded folders');
  return (
    <aside className="explorer pane" aria-labelledby="explorer-title">
      <div className="pane-heading">
        <h2 id="explorer-title">
          <DatabaseColor />
          {t('OneLake Explorer')}
        </h2>
      </div>
      <div className="tree-search">
        <Input
          type="search"
          value={filter}
          onChange={(_, d) => setFilter(d.value)}
          contentBefore={<SearchRegular />}
          aria-label={search}
          placeholder={search}
        />
      </div>
      <div className="workspace">
        <OrganizationRegular />
        {gateway.context.workspace.name}
      </div>
      <div className="tree">
        <Branch key={treeKey} query={filter.trim().toLowerCase()} />
      </div>
      <p className="pane-note">{t('Select files, folders or complete Delta tables.')}</p>
    </aside>
  );
}
