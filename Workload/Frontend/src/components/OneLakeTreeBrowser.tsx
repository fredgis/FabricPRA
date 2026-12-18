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
  TableColor,
} from '@fluentui/react-icons';
import { type Node, type Source } from '../types';
import { errorText, keyOf, toggleSource } from '../model';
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
          {t('Retry', 'Réessayer')}
        </Button>
      </div>
    );
  if (!nodes)
    return (
      <div className="branch-message" role="status">
        {t('Reading OneLake...', 'Lecture de OneLake...')}
        <ProgressBar />
      </div>
    );
  if (!nodes.length)
    return (
      <p className="branch-message">
        {parent
          ? t('This folder is empty.', 'Dossier vide.')
          : t(
              'No lakehouse found. Add one to this workspace first.',
              'Ajoutez un lakehouse à cet espace de travail.'
            )}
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
    <p className="branch-message">{t('No matching item.', 'Aucun résultat.')}</p>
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
            aria-label={`${open ? t('Collapse', 'Réduire') : t('Expand', 'Développer')} ${label}`}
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
  const search = t('Filter expanded folders', 'Filtrer les dossiers ouverts');
  return (
    <aside className="explorer pane" aria-labelledby="explorer-title">
      <div className="pane-heading">
        <h2 id="explorer-title">
          <DatabaseColor />
          {t('OneLake Explorer', 'Explorateur OneLake')}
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
      <p className="pane-note">
        {t(
          'Select files, folders or complete Delta tables.',
          'Sélectionnez des fichiers, des dossiers ou des tables Delta entières.'
        )}
      </p>
    </aside>
  );
}
