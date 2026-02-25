import React from 'react';
import {
  Select,
  Input,
  Label,
  Button,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { DismissRegular, FilterRegular } from '@fluentui/react-icons';

const useStyles = makeStyles({
  bar: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: tokens.spacingHorizontalS,
    alignItems: 'flex-end',
    padding: `${tokens.spacingVerticalS} 0`,
    marginBottom: tokens.spacingVerticalS,
  },
  filterGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  label: {
    fontSize: tokens.fontSizeBase100,
    color: tokens.colorNeutralForeground2,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
  },
});

export interface ExecutionFiltersValue {
  status: string;
  workspaceId: string;
  dateFrom: string;
  dateTo: string;
  search: string;
}

interface ExecutionFiltersProps {
  filters: ExecutionFiltersValue;
  availableWorkspaces: string[];
  onChange: (filters: ExecutionFiltersValue) => void;
}

export const ExecutionFilters: React.FC<ExecutionFiltersProps> = ({ filters, availableWorkspaces, onChange }) => {
  const styles = useStyles();

  const update = (key: keyof ExecutionFiltersValue, value: string) => {
    onChange({ ...filters, [key]: value });
  };

  const clear = () => {
    onChange({ status: '', workspaceId: '', dateFrom: '', dateTo: '', search: '' });
  };

  const hasFilters = filters.status || filters.workspaceId || filters.dateFrom || filters.dateTo || filters.search;

  return (
    <div className={styles.bar}>
      <div style={{ display: 'flex', alignItems: 'center', gap: tokens.spacingHorizontalXS, alignSelf: 'flex-end', marginBottom: '2px' }}>
        <FilterRegular fontSize={16} style={{ color: tokens.colorNeutralForeground2 }} />
      </div>

      {/* Status filter */}
      <div className={styles.filterGroup}>
        <Label className={styles.label}>Statut</Label>
        <Select
          value={filters.status}
          onChange={(_e, data) => update('status', data.value)}
          style={{ minWidth: '130px' }}
        >
          <option value="">Tous</option>
          <option value="completed">Completed</option>
          <option value="running">Running</option>
          <option value="failed">Failed</option>
        </Select>
      </div>

      {/* Workspace filter */}
      <div className={styles.filterGroup}>
        <Label className={styles.label}>Workspace</Label>
        <Select
          value={filters.workspaceId}
          onChange={(_e, data) => update('workspaceId', data.value)}
          style={{ minWidth: '160px' }}
        >
          <option value="">Tous les workspaces</option>
          {availableWorkspaces.map(ws => (
            <option key={ws} value={ws}>{ws}</option>
          ))}
        </Select>
      </div>

      {/* Date from */}
      <div className={styles.filterGroup}>
        <Label className={styles.label}>Du</Label>
        <Input
          type="date"
          value={filters.dateFrom}
          onChange={e => update('dateFrom', e.target.value)}
          style={{ minWidth: '140px' }}
        />
      </div>

      {/* Date to */}
      <div className={styles.filterGroup}>
        <Label className={styles.label}>Au</Label>
        <Input
          type="date"
          value={filters.dateTo}
          onChange={e => update('dateTo', e.target.value)}
          style={{ minWidth: '140px' }}
        />
      </div>

      {/* Search (notebook / job) */}
      <div className={styles.filterGroup}>
        <Label className={styles.label}>Notebook / Job</Label>
        <Input
          placeholder="Rechercher…"
          value={filters.search}
          onChange={e => update('search', e.target.value)}
          style={{ minWidth: '180px' }}
        />
      </div>

      {/* Clear filters */}
      {hasFilters && (
        <Button
          appearance="subtle"
          icon={<DismissRegular />}
          onClick={clear}
          style={{ alignSelf: 'flex-end' }}
        >
          Effacer
        </Button>
      )}
    </div>
  );
};
