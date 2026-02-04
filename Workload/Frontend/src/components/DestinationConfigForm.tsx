import React, { useState } from 'react';
import {
  Card,
  CardHeader,
  Input,
  Label,
  Button,
  Field,
  Switch,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { AzureStorageConfig } from '../types';

const useStyles = makeStyles({
  card: {
    width: '100%',
    maxWidth: '600px',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
    padding: tokens.spacingVerticalM,
  },
});

interface DestinationConfigFormProps {
  config: AzureStorageConfig;
  onChange: (config: AzureStorageConfig) => void;
}

export const DestinationConfigForm: React.FC<DestinationConfigFormProps> = ({
  config,
  onChange,
}) => {
  const styles = useStyles();

  const handleChange = (field: keyof AzureStorageConfig, value: string | boolean) => {
    onChange({ ...config, [field]: value });
  };

  return (
    <Card className={styles.card}>
      <CardHeader header={<h3>Azure Storage Destination</h3>} />
      <div className={styles.form}>
        <Field label="Storage Account Name" required>
          <Input
            value={config.accountName}
            onChange={(_, data) => handleChange('accountName', data.value)}
            placeholder="mystorageaccount"
          />
        </Field>

        <Field label="Container Name" required>
          <Input
            value={config.containerName}
            onChange={(_, data) => handleChange('containerName', data.value)}
            placeholder="backup-container"
          />
        </Field>

        <Field label="Destination Path">
          <Input
            value={config.path}
            onChange={(_, data) => handleChange('path', data.value)}
            placeholder="pra-backups/"
          />
        </Field>

        <Field label="Use Managed Identity">
          <Switch
            checked={config.useManagedIdentity}
            onChange={(_, data) => handleChange('useManagedIdentity', data.checked)}
            label={config.useManagedIdentity ? 'Enabled' : 'Disabled'}
          />
        </Field>
      </div>
    </Card>
  );
};
