import { ProgressBar } from '@fabric-msft/fabric-react';
import { Button } from '@fluentui/react-components';
import { CloudColor, DatabaseColor } from '@fluentui/react-icons';
import { useWords } from '../context/WorkloadContext';
import { Feedback } from './common';
import './opening.css';

export type OpeningState = { phase: 'workspace' | 'plan' } | { phase: 'failed'; error: string };

export function Opening({ state, retry }: { state: OpeningState; retry: () => void }) {
  const t = useWords();
  return (
    <div className="opening">
      <div className="opening-art" aria-hidden>
        <DatabaseColor />
        <img src="/pra.png" alt="" width="144" height="144" />
        <CloudColor />
      </div>
      <h1>FabricPRA</h1>
      <p>{t('OneLake backup and recovery')}</p>
      {state.phase === 'failed' ? (
        <div className="opening-failure">
          <Feedback error>{state.error}</Feedback>
          <Button appearance="primary" onClick={retry}>
            {t('Retry')}
          </Button>
        </div>
      ) : (
        <div className="opening-status" role="status" aria-atomic="true">
          {state.phase === 'workspace' ? t('Opening the workspace...') : t('Reading the backup plan...')}
          <ProgressBar aria-hidden />
        </div>
      )}
    </div>
  );
}
