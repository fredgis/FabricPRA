import React, { useState } from 'react';
import {
  FluentProvider,
  webLightTheme,
  webDarkTheme,
  makeStyles,
  tokens,
  Button,
  Tab,
  TabList,
} from '@fluentui/react-components';
import { OneLakeTreeBrowser } from './components/OneLakeTreeBrowser';
import { DestinationConfigForm } from './components/DestinationConfigForm';
import { JobList } from './components/JobList';
import { AzureStorageConfig } from './types';
import { apiService } from './services/api';

const useStyles = makeStyles({
  root: {
    minHeight: '100vh',
    backgroundColor: tokens.colorNeutralBackground1,
  },
  header: {
    padding: tokens.spacingVerticalL,
    borderBottom: `1px solid ${tokens.colorNeutralStroke1}`,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    margin: 0,
    fontSize: tokens.fontSizeHero900,
    fontWeight: tokens.fontWeightSemibold,
  },
  container: {
    padding: tokens.spacingVerticalXXL,
    maxWidth: '1200px',
    margin: '0 auto',
  },
  section: {
    marginBottom: tokens.spacingVerticalXXL,
  },
  sectionTitle: {
    marginBottom: tokens.spacingVerticalL,
    fontSize: tokens.fontSizeHero700,
  },
  actions: {
    marginTop: tokens.spacingVerticalL,
    display: 'flex',
    gap: tokens.spacingHorizontalM,
  },
  tabs: {
    marginBottom: tokens.spacingVerticalL,
  },
});

type TabValue = 'configure' | 'executions';

function App() {
  const styles = useStyles();
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [selectedTab, setSelectedTab] = useState<TabValue>('configure');
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [destination, setDestination] = useState<AzureStorageConfig>({
    accountName: '',
    containerName: '',
    path: '',
    useManagedIdentity: true,
  });
  const [isCreatingJob, setIsCreatingJob] = useState(false);

  const toggleTheme = () => {
    setTheme(theme === 'light' ? 'dark' : 'light');
  };

  const handleCreateJob = async () => {
    if (selectedPaths.length === 0) {
      alert('Please select at least one OneLake directory');
      return;
    }
    if (!destination.accountName || !destination.containerName) {
      alert('Please configure the Azure Storage destination');
      return;
    }

    try {
      setIsCreatingJob(true);
      await apiService.createJob(selectedPaths, destination);
      alert('Job created successfully!');
      setSelectedTab('executions');
    } catch (error) {
      console.error('Failed to create job:', error);
      alert('Failed to create job. Please try again.');
    } finally {
      setIsCreatingJob(false);
    }
  };

  return (
    <FluentProvider theme={theme === 'light' ? webLightTheme : webDarkTheme}>
      <div className={styles.root}>
        <header className={styles.header}>
          <h1 className={styles.title}>PRA Zone Manager</h1>
          <Button onClick={toggleTheme}>
            {theme === 'light' ? '🌙 Dark' : '☀️ Light'} Theme
          </Button>
        </header>

        <main className={styles.container}>
          <TabList
            selectedValue={selectedTab}
            onTabSelect={(_, data) => setSelectedTab(data.value as TabValue)}
            className={styles.tabs}
          >
            <Tab value="configure">Configuration</Tab>
            <Tab value="executions">Executions</Tab>
          </TabList>

          {selectedTab === 'configure' && (
            <>
              <section className={styles.section}>
                <h2 className={styles.sectionTitle}>Select OneLake Directories</h2>
                <OneLakeTreeBrowser
                  selectedPaths={selectedPaths}
                  onSelectionChange={setSelectedPaths}
                />
                <div style={{ marginTop: tokens.spacingVerticalM }}>
                  Selected: {selectedPaths.length} path(s)
                </div>
              </section>

              <section className={styles.section}>
                <h2 className={styles.sectionTitle}>Destination Configuration</h2>
                <DestinationConfigForm config={destination} onChange={setDestination} />
              </section>

              <div className={styles.actions}>
                <Button
                  appearance="primary"
                  size="large"
                  onClick={handleCreateJob}
                  disabled={isCreatingJob}
                >
                  {isCreatingJob ? 'Creating Job...' : 'Start Backup Job'}
                </Button>
              </div>
            </>
          )}

          {selectedTab === 'executions' && (
            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>Job Executions</h2>
              <JobList />
            </section>
          )}
        </main>
      </div>
    </FluentProvider>
  );
}

export default App;
