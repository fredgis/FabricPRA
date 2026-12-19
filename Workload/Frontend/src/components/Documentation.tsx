import { useMemo, useRef, useState } from 'react';
import { Button, Tab, TabList } from '@fluentui/react-components';
import { ArrowDownloadRegular } from '@fluentui/react-icons';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { useEditor } from '../context/WorkloadContext';
import { Modal, saveFile } from './common';
import versions from '../../../../build/versions.json';
import './documentation.css';

const topics = {
  QUICKSTART: 'Quick start',
  INSTALLATION: 'Installation',
  ARCHITECTURE: 'Architecture',
  WORKLOAD: 'Workload',
};
type Topic = keyof typeof topics;
const docs = import.meta.glob<string>('../../../../docs/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const images = import.meta.glob<string>(
  ['../../../../docs/images/*.png', '../../../../docs/diagrams/*.svg'],
  { query: '?url', import: 'default', eager: true }
);
const root = `https://github.com/fredgis/FabricPRA/blob/v${versions.product.split('.').slice(0, 2).join('.')}/docs/`;
const local = (name: string) => `../../../../docs/${name}`;
const anchor = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .replaceAll(' ', '-');

function render(markdown: string) {
  const content = DOMPurify.sanitize(marked.parse(markdown, { async: false }), {
    RETURN_DOM_FRAGMENT: true,
    USE_PROFILES: { html: true },
  });
  if (!content) return '<p>The selected guide is unavailable.</p>';
  for (const el of content.querySelectorAll('h1,h2,h3,h4')) el.id = `guide-${anchor(el.textContent ?? '')}`;
  for (const img of content.querySelectorAll('img')) {
    const src = images[local(img.getAttribute('src') ?? '')];
    if (src) {
      img.src = src;
      img.loading = 'lazy';
    } else img.remove();
  }
  for (const link of content.querySelectorAll('a')) {
    const href = link.getAttribute('href') ?? '';
    if (href.startsWith('#') || /^(QUICKSTART|ARCHITECTURE|INSTALLATION|WORKLOAD)\.md(#.*)?$/.test(href))
      continue;
    const url = new URL(href, root);
    if (url.protocol !== 'https:') {
      link.removeAttribute('href');
      continue;
    }
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  const body = document.createElement('article');
  body.append(content);
  return body.innerHTML;
}

export default function Documentation() {
  const { show } = useEditor();
  const [topic, setTopic] = useState<Topic>('QUICKSTART');
  const ref = useRef<HTMLElement>(null);
  const markdown = docs[local(`${topic}.md`)] ?? 'This guide was not included in the installation.';
  const html = useMemo(() => render(markdown), [markdown]);
  const navigate = (id: Topic, hash?: string) => {
    setTopic(id);
    requestAnimationFrame(() => {
      const section = ref.current;
      if (!section) return;
      section.focus({ preventScroll: true });
      section.scrollTop = 0;
      if (hash) document.getElementById(`guide-${hash}`)?.scrollIntoView({ block: 'start' });
    });
  };
  return (
    <Modal
      wide
      title="Documentation"
      footer={
        <>
          <Button
            icon={<ArrowDownloadRegular />}
            onClick={() => saveFile(`${topic}.md`, markdown, 'text/markdown')}
          >
            Download guide
          </Button>
          <Button onClick={() => show()}>Close</Button>
        </>
      }
    >
      <TabList aria-label="Guides" selectedValue={topic} onTabSelect={(_, d) => navigate(d.value as Topic)}>
        {Object.entries(topics).map(([key, label]) => (
          <Tab key={key} id={`doc-${key}`} aria-controls="guide-content" value={key}>
            {label}
          </Tab>
        ))}
      </TabList>
      <article
        lang="en"
        className="guide-content"
        id="guide-content"
        tabIndex={0}
        role="tabpanel"
        ref={ref}
        aria-labelledby={`doc-${topic}`}
        onClick={(e) => {
          const link = (e.target as Element).closest('a');
          const href = link?.getAttribute('href');
          if (!href || link?.target === '_blank') return;
          const [page, hash] = href.split('#');
          const id = page ? page.replace(/\.md$/, '') : topic;
          if (Object.hasOwn(topics, id)) {
            e.preventDefault();
            navigate(id as Topic, hash);
          }
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </Modal>
  );
}
