import { useState, useMemo } from 'react';
import {
  makeStyles,
  tokens,
  Button,
  Tab,
  TabList,
  Card,
  CardHeader,
  Text,
  Badge,
  Field,
  Input,
  Switch,
  Divider,
  Tooltip,
  MessageBar,
  MessageBarBody,
  Dialog,
  DialogSurface,
  DialogBody,
  DialogTitle,
  DialogContent,
  DialogActions,
  Radio,
  RadioGroup,
} from '@fluentui/react-components';
import { 
  PlayRegular, 
  CloudArrowUpRegular,
  Code20Regular,
  SettingsRegular,
  CheckmarkCircleRegular,
  RocketRegular,
  DocumentAddRegular,
  DeleteRegular,
  CopyRegular,
  CheckmarkRegular,
  CalendarRegular,
} from '@fluentui/react-icons';
import { OneLakeTreeBrowser } from './components/OneLakeTreeBrowser';
import { JobList } from './components/JobList';
import { SchedulePanel } from './components/ScheduleForm';
import { AzureStorageConfig, Schedule } from './types';
import { useWorkloadClient } from './context/WorkloadContext';
import { WorkspaceClient } from './clients';
import { apiService } from './services/api';
import { Highlight, themes } from 'prism-react-renderer';

// Job execution type for the executions tab - removed, using real Execution type from API


const useStyles = makeStyles({
  root: {
    minHeight: '100vh',
    backgroundColor: tokens.colorNeutralBackground2,
  },
  header: {
    padding: `${tokens.spacingVerticalM} ${tokens.spacingHorizontalXL}`,
    background: `linear-gradient(135deg, ${tokens.colorBrandBackground} 0%, ${tokens.colorPalettePurpleBackground2} 100%)`,
    borderBottom: `2px solid ${tokens.colorBrandStroke1}`,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    boxShadow: tokens.shadow8,
  },
  titleArea: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalM,
  },
  title: {
    margin: 0,
    fontSize: tokens.fontSizeBase600,
    fontWeight: tokens.fontWeightBold,
    color: tokens.colorNeutralForegroundOnBrand,
  },
  subtitle: {
    fontSize: tokens.fontSizeBase300,
    color: tokens.colorNeutralForegroundOnBrand,
    opacity: 0.9,
  },
  container: {
    padding: tokens.spacingVerticalXS,
    height: 'calc(100vh - 70px)',
    overflow: 'hidden',
  },
  threeColumnLayout: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr 1fr',
    gap: tokens.spacingHorizontalS,
    alignItems: 'stretch',
    height: '100%',
  },
  column: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
    height: '100%',
    overflow: 'hidden',
  },
  card: {
    backgroundColor: tokens.colorNeutralBackground1,
    boxShadow: tokens.shadow4,
    borderRadius: tokens.borderRadiusMedium,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    flex: 1,
  },
  cardFlex: {
    backgroundColor: tokens.colorNeutralBackground1,
    boxShadow: tokens.shadow4,
    borderRadius: tokens.borderRadiusMedium,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    overflow: 'hidden',
  },
  cardAccent: {
    backgroundColor: tokens.colorNeutralBackground1,
    boxShadow: tokens.shadow4,
    borderRadius: tokens.borderRadiusMedium,
    borderLeft: `4px solid ${tokens.colorBrandStroke1}`,
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    overflow: 'hidden',
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
  },
  formSection: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
    padding: tokens.spacingVerticalS,
  },
  selectionSummary: {
    padding: tokens.spacingVerticalXS,
    backgroundColor: tokens.colorNeutralBackground3,
    borderRadius: tokens.borderRadiusMedium,
    maxHeight: '100px',
    overflowY: 'auto',
    fontSize: tokens.fontSizeBase100,
  },
  selectedPath: {
    fontSize: tokens.fontSizeBase100,
    color: tokens.colorNeutralForeground2,
    padding: `2px 0`,
    display: 'flex',
    alignItems: 'center',
  },
  actionButtons: {
    display: 'flex',
    gap: tokens.spacingHorizontalXS,
    flexWrap: 'wrap',
  },
  tabs: {
    marginBottom: tokens.spacingVerticalS,
  },
  notebookPreview: {
    fontFamily: 'Consolas, Monaco, "Courier New", monospace',
    fontSize: '11px',
    backgroundColor: tokens.colorNeutralBackground3,
    color: tokens.colorNeutralForeground1,
    padding: tokens.spacingVerticalS,
    borderRadius: tokens.borderRadiusMedium,
    whiteSpace: 'pre-wrap',
    maxHeight: '100%',
    overflowY: 'auto',
    lineHeight: '1.5',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    flex: 1,
  },
  executionHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: tokens.spacingVerticalXS,
  },
  previewHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: tokens.spacingVerticalXS,
    backgroundColor: tokens.colorNeutralBackground4,
    borderTopLeftRadius: tokens.borderRadiusMedium,
    borderTopRightRadius: tokens.borderRadiusMedium,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  emptyPreview: {
    padding: tokens.spacingVerticalL,
    textAlign: 'center',
    color: tokens.colorNeutralForeground3,
    backgroundColor: tokens.colorNeutralBackground3,
    borderRadius: tokens.borderRadiusMedium,
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
  },
  helpText: {
    fontSize: tokens.fontSizeBase100,
    color: tokens.colorNeutralForeground3,
  },
  scrollableContent: {
    flex: 1,
    overflowY: 'auto',
    padding: tokens.spacingVerticalXS,
  },
});

type TabValue = 'configure' | 'executions' | 'schedules';

// Generate GUID
const generateGuid = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};


function App() {
  const styles = useStyles();
  const [selectedTab, setSelectedTab] = useState<TabValue>('configure');
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [destination, setDestination] = useState<AzureStorageConfig>({
    accountName: 'prazonebackup',
    containerName: 'backup-zone',
    path: 'pra/',
    useManagedIdentity: true,
  });
  const [showNotebookPreview, setShowNotebookPreview] = useState(false);
  const [isDeploying, setIsDeploying] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [deployError, setDeployError] = useState<string | null>(null);
  const [deploySuccess, setDeploySuccess] = useState<string | null>(null);
  const [showScheduleDialog, setShowScheduleDialog] = useState(false);
  const [deployedJobId, setDeployedJobId] = useState<string | null>(null);
  const [deployedNotebookId, setDeployedNotebookId] = useState<string | null>(null);
  const [scheduleDialogOption, setScheduleDialogOption] = useState<'new' | 'existing'>('new');
  const [assignSuccess, setAssignSuccess] = useState<Schedule | null>(null);

  // Get workloadClient and workspace info
  let workloadClient;
  try {
    workloadClient = useWorkloadClient();
  } catch {
    workloadClient = null;
  }

  const workspaceClient = useMemo(
    () => workloadClient ? new WorkspaceClient(workloadClient) : null,
    [workloadClient]
  );

  // Get current workspace ID from the workload context
  const getCurrentWorkspaceId = (): string | null => {
    // Try to get from selected paths or use a default
    if (selectedPaths.length > 0) {
      const firstPath = selectedPaths[0];
      const parts = firstPath.split('/');
      if (parts.length > 0) {
        return parts[0];
      }
    }
    return null;
  };

  // Generate notebook code for the backup job
  const generateNotebookCells = (callbackParams?: {
    jobId: string;
    callbackToken: string;
    backendUrl: string;
  }): { title: string; code: string }[] => {
    const pathsList = selectedPaths.map(p => `    "${p}"`).join(',\n');
    const jobId = callbackParams?.jobId || '';
    const callbackToken = callbackParams?.callbackToken || '';
    const backendUrl = callbackParams?.backendUrl || '';

    const cells: { title: string; code: string }[] = [];

    // Cell 1: Imports & Configuration
    cells.push({
      title: 'Imports & Configuration',
      code: `# PRA Zone Manager - Backup Job
# Auto-generated notebook for OneLake to Azure Storage copy

import requests
from notebookutils import mssparkutils
from datetime import datetime

# Configuration
SOURCE_PATHS = [
${pathsList}
]

DESTINATION = {
    "account_name": "${destination.accountName}",
    "container_name": "${destination.containerName}",
    "path": "${destination.path}",
    "use_managed_identity": ${destination.useManagedIdentity ? 'True' : 'False'}
}

# Callback configuration
JOB_ID = "${jobId}"
CALLBACK_TOKEN = "${callbackToken}"
BACKEND_URL = "${backendUrl}"

print("✅ Configuration loaded")
print(f"📂 Source paths: {len(SOURCE_PATHS)}")
print(f"☁️ Destination: {DESTINATION['account_name']}/{DESTINATION['container_name']}")`,
    });

    // Cell 2: Callback helper
    cells.push({
      title: 'Callback Helper',
      code: `def _send_callback(endpoint, payload):
    """Send a status callback to the backend. Failures are logged but never block execution."""
    if not BACKEND_URL or not CALLBACK_TOKEN:
        return None
    try:
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {CALLBACK_TOKEN}",
        }
        resp = requests.post(
            f"{BACKEND_URL}/callbacks/{endpoint}",
            json=payload,
            headers=headers,
            timeout=10,
        )
        resp.raise_for_status()
        return resp.json()
    except Exception as _cb_err:
        print(f"⚠️ Callback '{endpoint}' failed (non-blocking): {_cb_err}")
        return None

print("✅ Callback helper ready")`,
    });

    // Cell 3: Start execution
    cells.push({
      title: 'Start Execution',
      code: `# ── execution-start ───────────────────────────────────────────────────────────
_execution_id = None
_start_time = datetime.now()
_start_result = _send_callback("execution-start", {
    "jobId": JOB_ID,
    "status": "started",
    "timestamp": _start_time.isoformat(),
})
if _start_result:
    _execution_id = _start_result.get("id")

backup_timestamp = _start_time.strftime("%Y%m%d_%H%M%S")
backup_folder = f"{DESTINATION['path']}{backup_timestamp}"

print(f"🚀 Starting PRA backup job at {backup_timestamp}")
print(f"📂 Source paths: {len(SOURCE_PATHS)}")
print(f"☁️ Destination: {DESTINATION['account_name']}/{DESTINATION['container_name']}/{backup_folder}")
print(f"🔑 Execution ID: {_execution_id}")`,
    });

    // Cell 4: Copy files
    cells.push({
      title: 'Copy Files from OneLake to Azure Storage',
      code: `# ── Copy files ────────────────────────────────────────────────────────────────
_files_count = 0
_total_size_bytes = 0
_errors = []

for source_path in SOURCE_PATHS:
    print(f"📋 Processing: {source_path}")

    parts = source_path.split('/')
    workspace_id = parts[0] if len(parts) > 0 else None
    item_id = parts[1] if len(parts) > 1 else None
    relative_path = '/'.join(parts[2:]) if len(parts) > 2 else ''

    onelake_path = f"abfss://{workspace_id}@onelake.dfs.fabric.microsoft.com/{item_id}/{relative_path}"
    dest_path = f"abfss://{DESTINATION['container_name']}@{DESTINATION['account_name']}.dfs.core.windows.net/{backup_folder}/{item_id}/{relative_path}"

    try:
        mssparkutils.fs.cp(onelake_path, dest_path, recurse=True)
        _files_count += 1
        print(f"  ✅ Copied to {dest_path}")
    except Exception as e:
        _errors.append(str(e))
        print(f"  ❌ Error: {e}")

print(f"\\n📊 Copied {_files_count}/{len(SOURCE_PATHS)} paths")
if _errors:
    print(f"⚠️ {len(_errors)} error(s) occurred")`,
    });

    // Cell 5: Report completion
    cells.push({
      title: 'Report Completion',
      code: `# ── execution-end / execution-error ──────────────────────────────────────────
_end_time = datetime.now()
_duration_seconds = int((_end_time - _start_time).total_seconds())

if _errors and _files_count == 0:
    # All failed
    print(f"\\n❌ Backup job failed after {_duration_seconds}s")
    if _execution_id:
        _send_callback("execution-error", {
            "executionId": _execution_id,
            "jobId": JOB_ID,
            "status": "failed",
            "timestamp": _end_time.isoformat(),
            "error": f"{len(_errors)} copy operations failed: {_errors[0]}",
        })
else:
    # At least partial success
    print(f"\\n✅ Backup job completed in {_duration_seconds}s!")
    print(f"📊 Files copied: {_files_count}")
    if _execution_id:
        _send_callback("execution-end", {
            "executionId": _execution_id,
            "jobId": JOB_ID,
            "status": "completed",
            "timestamp": _end_time.isoformat(),
            "summary": {
                "filesCount": _files_count,
                "totalSizeBytes": _total_size_bytes,
                "durationSeconds": _duration_seconds,
            },
        })`,
    });

    return cells;
  };

  // Flat code for preview display
  const generateNotebookCode = (callbackParams?: {
    jobId: string;
    callbackToken: string;
    backendUrl: string;
  }) => {
    return generateNotebookCells(callbackParams).map(c => c.code).join('\n\n');
  };

  const handleGenerate = () => {
    if (selectedPaths.length === 0) {
      alert('Please select at least one OneLake item');
      return;
    }
    setShowNotebookPreview(true);
    setDeployError(null);
    setDeploySuccess(null);
  };

  const handleDeploy = async () => {
    if (selectedPaths.length === 0) {
      alert('Please select at least one OneLake item');
      return;
    }
    if (!destination.accountName || !destination.containerName) {
      alert('Please configure the Azure Storage destination');
      return;
    }

    setIsDeploying(true);
    setDeployError(null);
    setDeploySuccess(null);
    
    const notebookName = `PRA_${generateGuid().substring(0, 8)}`;
    const workspaceId = getCurrentWorkspaceId();

    if (!workspaceId) {
      setDeployError('Cannot determine current workspace. Please select an item first.');
      setIsDeploying(false);
      return;
    }

    if (!workspaceClient) {
      setDeployError('Workload client not available. Open this from Microsoft Fabric.');
      setIsDeploying(false);
      return;
    }

    try {
      // Create backend job to obtain jobId and callbackToken for the notebook
      let callbackParams: { jobId: string; callbackToken: string; backendUrl: string } | undefined;
      let createdJobId: string | null = null;
      try {
        const job = await apiService.createJob(selectedPaths, destination, workspaceId);
        createdJobId = job.id;
        if (job.callbackToken) {
          callbackParams = {
            jobId: job.id,
            callbackToken: job.callbackToken,
            backendUrl: import.meta.env.VITE_API_URL || 'https://pra-zone-backend.azurewebsites.net/api',
          };
        }
      } catch (jobErr) {
        console.warn('Could not register backend job — notebook will run without callbacks:', jobErr);
      }

      const notebookCells = generateNotebookCells(callbackParams);
      console.log(`🚀 Deploying notebook ${notebookName} to workspace ${workspaceId}`);
      const result = await workspaceClient.createNotebook(workspaceId, notebookName, notebookCells);
      console.log('✅ Deploy result:', result);
      
      // Handle async creation (202 Accepted)
      if (result && (result as any).status === 'accepted') {
        setDeploySuccess(`✅ Notebook "${notebookName}" creation started! Check workspace in a few seconds.`);
      } else {
        setDeploySuccess(`✅ Notebook "${notebookName}" deployed to workspace!`);
      }
      setShowNotebookPreview(true);
      if (createdJobId) {
        setDeployedJobId(createdJobId);
        setDeployedNotebookId(result?.id ?? null);
        setScheduleDialogOption('new');
        setAssignSuccess(null);
        setShowScheduleDialog(true);
      }
    } catch (err: any) {
      console.error('Deploy failed:', err);
      // Provide more helpful error message
      let errorMsg = err.message || 'Unknown error';
      if (errorMsg.includes('403') || errorMsg.includes('401')) {
        errorMsg = 'Permission denied. Ensure the app has Item.ReadWrite.All scope.';
      } else if (errorMsg.includes('404')) {
        errorMsg = 'Workspace not found or API endpoint incorrect.';
      }
      setDeployError(`Deploy failed: ${errorMsg}`);
    } finally {
      setIsDeploying(false);
    }
  };

  const handleExecute = async () => {
    if (selectedPaths.length === 0) {
      alert('Please select at least one OneLake item');
      return;
    }
    if (!destination.accountName || !destination.containerName) {
      alert('Please configure the Azure Storage destination');
      return;
    }

    setIsExecuting(true);
    setDeployError(null);
    setDeploySuccess(null);
    
    const notebookName = `PRA_${generateGuid().substring(0, 8)}`;
    const workspaceId = getCurrentWorkspaceId();

    // First deploy the notebook
    if (workspaceId && workspaceClient) {
      try {
        // Create backend job to obtain jobId and callbackToken for the notebook
        let callbackParams: { jobId: string; callbackToken: string; backendUrl: string } | undefined;
        try {
          const job = await apiService.createJob(selectedPaths, destination, workspaceId);
          if (job.callbackToken) {
            callbackParams = {
              jobId: job.id,
              callbackToken: job.callbackToken,
              backendUrl: import.meta.env.VITE_API_URL || 'https://pra-zone-backend.azurewebsites.net/api',
            };
          }
        } catch (jobErr) {
          console.warn('Could not register backend job — notebook will run without callbacks:', jobErr);
        }

        const notebookCells = generateNotebookCells(callbackParams);
        await workspaceClient.createNotebook(workspaceId, notebookName, notebookCells);
      } catch (err: any) {
        console.error('Deploy failed:', err);
        // Continue even if deploy fails
      }
    }

    setSelectedTab('executions');
    setIsExecuting(false);
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(generateNotebookCode());
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2000);
  };

  const handleClearSelection = () => {
    setSelectedPaths([]);
    setShowNotebookPreview(false);
  };

  return (
    <div className={styles.root}>
      <header className={styles.header}>
        <div className={styles.titleArea}>
          <CloudArrowUpRegular style={{ fontSize: '28px', color: tokens.colorNeutralForegroundOnBrand }} />
          <h1 className={styles.title}>PRA Zone Manager</h1>
          <Badge appearance="tint" color="informative" size="medium">v0.1.0</Badge>
        </div>
        <span className={styles.subtitle}>by @fredgis</span>
      </header>

      <main className={styles.container}>
        <TabList
          selectedValue={selectedTab}
          onTabSelect={(_, data) => setSelectedTab(data.value as TabValue)}
          className={styles.tabs}
        >
          <Tab value="configure" icon={<SettingsRegular />}>Configuration</Tab>
          <Tab value="executions" icon={<PlayRegular />}>Executions</Tab>
          <Tab value="schedules" icon={<CalendarRegular />}>Schedules</Tab>
        </TabList>

        {selectedTab === 'configure' && (
          <div className={styles.threeColumnLayout}>
            {/* Column 1 - OneLake Browser */}
            <div className={styles.column}>
              <Card className={styles.cardAccent}>
                <CardHeader
                  header={
                    <div className={styles.cardHeader}>
                      <Text weight="semibold" style={{ color: tokens.colorBrandForeground1 }}>
                        📂 Source Data
                      </Text>
                      {selectedPaths.length > 0 && (
                        <Badge appearance="filled" color="brand" size="small">{selectedPaths.length}</Badge>
                      )}
                    </div>
                  }
                />
                <OneLakeTreeBrowser
                  selectedPaths={selectedPaths}
                  onSelectionChange={setSelectedPaths}
                />
              </Card>
            </div>

            {/* Column 2 - Configuration & Actions */}
            <div className={styles.column}>
              {/* Selection Summary */}
              {selectedPaths.length > 0 && (
                <Card className={styles.card}>
                  <CardHeader 
                    header={
                      <div className={styles.cardHeader}>
                        <Text weight="semibold" size={200} style={{ color: tokens.colorPaletteGreenForeground2 }}>
                          ✓ Selected
                        </Text>
                        <Button 
                          icon={<DeleteRegular />} 
                          appearance="subtle" 
                          size="small"
                          onClick={handleClearSelection}
                        />
                      </div>
                    }
                  />
                  <div className={styles.formSection}>
                    <div className={styles.selectionSummary}>
                      {selectedPaths.map((path, i) => (
                        <div key={i} className={styles.selectedPath}>
                          <CheckmarkCircleRegular style={{ marginRight: '2px', color: tokens.colorPaletteGreenForeground1, fontSize: '12px' }} />
                          <Text size={100} truncate title={path}>{path.split('/').slice(-2).join('/')}</Text>
                        </div>
                      ))}
                    </div>
                  </div>
                </Card>
              )}

              {/* Destination Configuration */}
              <Card className={styles.card}>
                <CardHeader
                  header={
                    <Text weight="semibold" size={200} style={{ color: tokens.colorPalettePurpleForeground2 }}>
                      ☁️ Destination
                    </Text>
                  }
                />
                <div className={styles.formSection}>
                  <Field label="Storage Account" size="small" required>
                    <Input
                      size="small"
                      value={destination.accountName}
                      onChange={(_, data) => setDestination(prev => ({ ...prev, accountName: data.value }))}
                      placeholder="mystorageaccount"
                    />
                  </Field>
                  
                  <Field label="Container" size="small" required>
                    <Input
                      size="small"
                      value={destination.containerName}
                      onChange={(_, data) => setDestination(prev => ({ ...prev, containerName: data.value }))}
                      placeholder="backup-container"
                    />
                  </Field>
                  
                  <Field label="Path" size="small">
                    <Input
                      size="small"
                      value={destination.path}
                      onChange={(_, data) => setDestination(prev => ({ ...prev, path: data.value }))}
                      placeholder="pra-backups/"
                    />
                  </Field>
                  
                  <Field label="Managed Identity" size="small">
                    <Switch
                      checked={destination.useManagedIdentity}
                      onChange={(_, data) => setDestination(prev => ({ ...prev, useManagedIdentity: data.checked }))}
                    />
                  </Field>
                </div>
              </Card>

              {/* Actions */}
              <Card className={styles.card}>
                <CardHeader
                  header={<Text weight="semibold" size={200}>🚀 Actions</Text>}
                />
                <div className={styles.formSection}>
                  {deployError && (
                    <MessageBar intent="error">
                      <MessageBarBody>{deployError}</MessageBarBody>
                    </MessageBar>
                  )}
                  {deploySuccess && (
                    <MessageBar intent="success">
                      <MessageBarBody>{deploySuccess}</MessageBarBody>
                    </MessageBar>
                  )}
                  <div className={styles.actionButtons}>
                    <Tooltip content="Preview code" relationship="description">
                      <Button
                        size="small"
                        appearance="outline"
                        icon={<Code20Regular />}
                        onClick={handleGenerate}
                        disabled={selectedPaths.length === 0}
                      >
                        Generate
                      </Button>
                    </Tooltip>
                    <Tooltip content="Create notebook PRA_guid" relationship="description">
                      <Button
                        size="small"
                        appearance="secondary"
                        icon={<DocumentAddRegular />}
                        onClick={handleDeploy}
                        disabled={isDeploying || selectedPaths.length === 0}
                      >
                        {isDeploying ? '...' : 'Deploy'}
                      </Button>
                    </Tooltip>
                    <Tooltip content="Deploy + Run" relationship="description">
                      <Button
                        size="small"
                        appearance="primary"
                        icon={<RocketRegular />}
                        onClick={handleExecute}
                        disabled={isExecuting || selectedPaths.length === 0}
                      >
                        {isExecuting ? '...' : 'Execute'}
                      </Button>
                    </Tooltip>
                  </div>
                  <Divider style={{ margin: `${tokens.spacingVerticalXS} 0` }} />
                  <Text className={styles.helpText}>
                    Deploy creates notebook in source workspace
                  </Text>
                </div>
              </Card>
            </div>

            {/* Column 3 - Notebook Preview (always visible) */}
            <div className={styles.column}>
              <Card className={styles.card}>
                <CardHeader
                  header={
                    <div className={styles.cardHeader}>
                      <Code20Regular style={{ color: tokens.colorPalettePurpleForeground2 }} />
                      <Text weight="semibold" size={200}>Notebook Preview</Text>
                    </div>
                  }
                />
                {showNotebookPreview && selectedPaths.length > 0 ? (
                  <div style={{ padding: tokens.spacingVerticalXS }}>
                    <div className={styles.previewHeader}>
                      <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
                        PRA_backup.py
                      </Text>
                      <Button 
                        icon={codeCopied ? <CheckmarkRegular /> : <CopyRegular />} 
                        appearance="subtle" 
                        size="small"
                        onClick={handleCopyCode}
                      >
                        {codeCopied ? '✓' : 'Copy'}
                      </Button>
                    </div>
                    <div className={styles.notebookPreview}>
                      {generateNotebookCells().map((cell, cellIdx) => (
                        <div key={cellIdx} style={{ marginBottom: '16px', border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: '4px' }}>
                          <div style={{ padding: '4px 8px', backgroundColor: tokens.colorNeutralBackground4, borderBottom: `1px solid ${tokens.colorNeutralStroke2}`, fontSize: '11px', color: tokens.colorNeutralForeground3 }}>
                            Cell {cellIdx + 1}: {cell.title}
                          </div>
                          <Highlight theme={themes.vsLight} code={cell.code} language="python">
                            {({ style, tokens: codeTokens, getLineProps, getTokenProps }) => (
                              <pre style={{ ...style, margin: 0, padding: '8px', background: 'transparent', fontSize: '11px', lineHeight: '1.5' }}>
                                {codeTokens.map((line, i) => (
                                  <div key={i} {...getLineProps({ line })}>
                                    {line.map((token, key) => (
                                      <span key={key} {...getTokenProps({ token })} />
                                    ))}
                                  </div>
                                ))}
                              </pre>
                            )}
                          </Highlight>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className={styles.emptyPreview}>
                    <Code20Regular style={{ fontSize: '32px', marginBottom: '8px', opacity: 0.3 }} />
                    <Text block size={200}>Select items and click "Generate"</Text>
                    <Text size={100} style={{ color: tokens.colorNeutralForeground4 }}>
                      Preview will appear here
                    </Text>
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {selectedTab === 'executions' && (
          <JobList />
        )}

        {selectedTab === 'schedules' && (
          <Card className={styles.card}>
            <CardHeader
              header={
                <Text weight="semibold" style={{ color: tokens.colorBrandForeground1 }}>
                  📅 Schedules
                </Text>
              }
            />
            <SchedulePanel
              jobId={deployedJobId ?? undefined}
              workspaceId={getCurrentWorkspaceId() ?? undefined}
              showAllSchedules
            />
          </Card>
        )}

        {/* Post-deploy: suggest scheduling */}
        <Dialog open={showScheduleDialog} onOpenChange={(_, d) => {
          setShowScheduleDialog(d.open);
          if (!d.open) setAssignSuccess(null);
        }}>
          <DialogSurface>
            <DialogBody>
              <DialogTitle>✅ Notebook deployed!</DialogTitle>
              <DialogContent>
                <Text block style={{ marginBottom: tokens.spacingVerticalM }}>
                  Your notebook was deployed successfully. What would you like to do next?
                </Text>

                {assignSuccess ? (
                  <MessageBar intent="success">
                    <MessageBarBody>
                      Schedule "{assignSuccess.description || assignSuccess.id.substring(0, 8)}" successfully assigned to this notebook.
                    </MessageBarBody>
                  </MessageBar>
                ) : (
                  <>
                    <RadioGroup
                      value={scheduleDialogOption}
                      onChange={(_, data) => setScheduleDialogOption(data.value as 'new' | 'existing')}
                      style={{ marginBottom: tokens.spacingVerticalM }}
                    >
                      <Radio value="new" label="Create a new schedule" />
                      <Radio value="existing" label="Assign to an existing schedule" />
                    </RadioGroup>

                    {scheduleDialogOption === 'new' && deployedJobId && (
                      <SchedulePanel
                        jobId={deployedJobId}
                        workspaceId={getCurrentWorkspaceId() ?? 'default'}
                        notebookId={deployedNotebookId ?? undefined}
                      />
                    )}

                    {scheduleDialogOption === 'existing' && (
                      <SchedulePanel
                        mode="assign"
                        newNotebookId={deployedNotebookId ?? undefined}
                        showAllSchedules
                        onAssigned={schedule => {
                          setAssignSuccess(schedule);
                        }}
                      />
                    )}
                  </>
                )}
              </DialogContent>
              <DialogActions>
                <Button appearance="secondary" onClick={() => setShowScheduleDialog(false)}>
                  {assignSuccess ? 'Close' : 'Skip'}
                </Button>
                {!assignSuccess && (
                  <Button
                    appearance="primary"
                    onClick={() => { setShowScheduleDialog(false); setSelectedTab('schedules'); }}
                  >
                    View Schedules
                  </Button>
                )}
              </DialogActions>
            </DialogBody>
          </DialogSurface>
        </Dialog>
      </main>
    </div>
  );
}

export default App;
