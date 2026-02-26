import { useState, useMemo, useEffect } from 'react';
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
  BookRegular,
} from '@fluentui/react-icons';
import { OneLakeTreeBrowser } from './components/OneLakeTreeBrowser';
import { JobList } from './components/JobList';
import { SchedulePanel } from './components/ScheduleForm';
import { NotebookList } from './components/NotebookList';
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
    overflowY: 'auto',
    overflowX: 'auto',
    lineHeight: '1.5',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    flex: 1,
    minHeight: 0,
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
  cloudProviderGrid: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    justifyContent: 'center',
    padding: tokens.spacingVerticalM,
  },
  cloudProviderCard: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: tokens.spacingVerticalXS,
    padding: tokens.spacingVerticalM,
    borderRadius: tokens.borderRadiusMedium,
    border: `2px solid ${tokens.colorNeutralStroke1}`,
    cursor: 'pointer',
    width: '100px',
    transition: 'all 0.2s ease',
    backgroundColor: tokens.colorNeutralBackground1,
  },
  cloudProviderCardDisabled: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: tokens.spacingVerticalXS,
    padding: tokens.spacingVerticalM,
    borderRadius: tokens.borderRadiusMedium,
    border: `2px solid ${tokens.colorNeutralStroke1}`,
    cursor: 'not-allowed',
    width: '100px',
    opacity: 0.45,
    backgroundColor: tokens.colorNeutralBackground3,
  },
  cloudProviderLogo: {
    width: '48px',
    height: '48px',
    objectFit: 'contain',
  },
  cloudProviderLabel: {
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightSemibold,
    textAlign: 'center',
  },
  cloudProviderBadge: {
    fontSize: '10px',
  },
  backButton: {
    alignSelf: 'flex-start',
    marginBottom: tokens.spacingVerticalXS,
  },
});

type TabValue = 'configure' | 'executions' | 'schedules' | 'notebooks';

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
    accountName: 'prazonebackups2',
    containerName: 'backup-zone',
    path: 'pra/',
    useManagedIdentity: true,
  });
  const [selectedCloudProvider, setSelectedCloudProvider] = useState<string | null>(null);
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
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);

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
    // Try to get from selected paths
    if (selectedPaths.length > 0) {
      const firstPath = selectedPaths[0];
      const parts = firstPath.split('/');
      if (parts.length > 0) {
        return parts[0];
      }
    }
    // Fallback to last known workspace
    return activeWorkspaceId;
  };

  // Keep activeWorkspaceId in sync whenever paths change
  useEffect(() => {
    if (selectedPaths.length > 0) {
      const wsId = selectedPaths[0].split('/')[0];
      if (wsId) setActiveWorkspaceId(wsId);
    }
  }, [selectedPaths]);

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
      code: `# Backup for PRA Zone Manager - Backup Job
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
# Internal Lakehouse paths that cannot be copied (metadata, system files)
_SKIP_PATTERNS = ["System/", "_delta_log/", ".parquet.crc", "_SUCCESS"]

def _should_skip(path):
    """Returns True if the path is an internal/system path that should not be copied."""
    for pattern in _SKIP_PATTERNS:
        if pattern in path:
            return True
    return False

_files_count = 0
_skipped_count = 0
_total_size_bytes = 0
_errors = []

for source_path in SOURCE_PATHS:
    if _should_skip(source_path):
        print(f"⏭️ Skipping internal path: {source_path}")
        _skipped_count += 1
        continue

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
        error_msg = str(e)
        # Skip errors on system/metadata files that appear during recursive copy
        if "System/metadata" in error_msg or "virtualization" in error_msg:
            print(f"  ⏭️ Skipped system file (non-blocking): {error_msg[:120]}")
            _skipped_count += 1
        else:
            _errors.append(error_msg)
            print(f"  ❌ Error: {e}")

print(f"\\n📊 Copied {_files_count}/{len(SOURCE_PATHS)} paths ({_skipped_count} skipped)")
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
            "error": f"{len(_errors)} copy operations failed: {_errors[0][:200]}",
        })
else:
    # At least partial success
    print(f"\\n✅ Backup job completed in {_duration_seconds}s!")
    print(f"📊 Files copied: {_files_count}, skipped: {_skipped_count}, errors: {len(_errors)}")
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
      
      const notebookItemId = result?.id;
      console.log('📋 Notebook item ID resolved:', notebookItemId ?? 'NOT RESOLVED');
      
      // If ID not resolved from create, try name lookup
      let resolvedNotebookId = notebookItemId;
      if (!resolvedNotebookId && workspaceId) {
        console.log('🔍 Attempting name lookup for notebook:', notebookName);
        try {
          const items = await workspaceClient.getWorkspaceItems(workspaceId, 'Notebook');
          const found = items.find(i => i.displayName === notebookName);
          if (found) {
            resolvedNotebookId = found.id;
            console.log('✅ Notebook ID found by name:', resolvedNotebookId);
          }
        } catch (e) {
          console.warn('Name lookup failed:', e);
        }
      }
      
      // Store notebook info in backend
      if (createdJobId && resolvedNotebookId) {
        try {
          await apiService.updateJob(createdJobId, { notebookItemId: resolvedNotebookId, notebookName });
        } catch (e) {
          console.warn('Could not update job with notebook info:', e);
        }
      }
      
      setDeploySuccess(`✅ Notebook "${notebookName}" deployed to workspace!`);
      setShowNotebookPreview(true);
      if (createdJobId) {
        setDeployedJobId(createdJobId);
        setDeployedNotebookId(resolvedNotebookId ?? null);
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

    if (workspaceId && workspaceClient) {
      try {
        // Create backend job
        let jobId: string | undefined;
        let callbackParams: { jobId: string; callbackToken: string; backendUrl: string } | undefined;
        try {
          const job = await apiService.createJob(selectedPaths, destination, workspaceId);
          jobId = job.id;
          if (job.callbackToken) {
            callbackParams = {
              jobId: job.id,
              callbackToken: job.callbackToken,
              backendUrl: import.meta.env.VITE_API_URL || 'https://pra-zone-backend.azurewebsites.net/api',
            };
          }
        } catch (jobErr) {
          console.warn('Could not register backend job:', jobErr);
        }

        // Deploy notebook
        const notebookCells = generateNotebookCells(callbackParams);
        const created = await workspaceClient.createNotebook(workspaceId, notebookName, notebookCells);
        const notebookItemId = created?.id;

        // Store notebook info in backend
        if (jobId && notebookItemId) {
          try {
            await apiService.updateJob(jobId, { notebookItemId, notebookName });
          } catch (e) {
            console.warn('Could not update job with notebook info:', e);
          }
        }

        // Trigger execution
        if (notebookItemId) {
          try {
            // Brief delay to ensure notebook is fully provisioned in Fabric
            await new Promise(resolve => setTimeout(resolve, 2000));
            console.log(`🚀 Triggering RunNotebook: workspace=${workspaceId}, notebook=${notebookItemId}`);
            await workspaceClient.runNotebook(workspaceId, notebookItemId);
            setDeploySuccess(`✅ Notebook "${notebookName}" deployed and execution triggered!`);
          } catch (runErr: any) {
            console.error('RunNotebook failed:', runErr);
            setDeploySuccess(`⚠️ Notebook "${notebookName}" deployed but execution failed: ${runErr.message || 'unknown error'}. Run it manually from Fabric.`);
          }
        } else {
          console.warn('No notebookItemId resolved — cannot trigger execution');
          setDeploySuccess(`⚠️ Notebook "${notebookName}" deployed but could not resolve ID for auto-execution. Run it manually from Fabric.`);
        }
      } catch (err: any) {
        console.error('Deploy+Execute failed:', err);
        setDeployError(err.message || 'Failed to deploy and execute notebook');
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

  // Centralized handler to sync schedule CRUD with Fabric Job Scheduler API
  const handleFabricSync = async (action: 'create' | 'update' | 'delete', schedule: Schedule) => {
    const wsId = getCurrentWorkspaceId();
    // Find the notebook ID from the schedule's linked notebook or deployed notebook
    const nbId = schedule.notebookId || deployedNotebookId;
    
    if (!workspaceClient || !wsId || !nbId) {
      console.warn(`⚠️ Cannot sync Fabric schedule (${action}): missing`, { wsId, nbId });
      return;
    }

    if (action === 'create') {
      await workspaceClient.createItemSchedule(wsId, nbId, {
        type: (schedule.recurrence?.type as 'daily' | 'weekly' | 'cron') ?? 'daily',
        enabled: schedule.enabled,
        timeHour: schedule.recurrence?.timeHour,
        timeMinute: schedule.recurrence?.timeMinute,
        daysOfWeek: schedule.recurrence?.daysOfWeek,
        cronExpression: schedule.cronExpression,
      });
      console.log('✅ Fabric schedule created');
    } else if (action === 'update') {
      // For update, delete old + create new (Fabric uses PATCH but simpler this way)
      if (schedule.fabricScheduleId) {
        try {
          const token = await workspaceClient['getAccessToken']();
          const deleteUrl = `https://api.fabric.microsoft.com/v1/workspaces/${wsId}/items/${nbId}/jobs/RunNotebook/schedules/${schedule.fabricScheduleId}`;
          await fetch(deleteUrl, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token.token}` } });
        } catch (e) {
          console.warn('Old Fabric schedule delete failed:', e);
        }
      }
      await workspaceClient.createItemSchedule(wsId, nbId, {
        type: (schedule.recurrence?.type as 'daily' | 'weekly' | 'cron') ?? 'daily',
        enabled: schedule.enabled,
        timeHour: schedule.recurrence?.timeHour,
        timeMinute: schedule.recurrence?.timeMinute,
        daysOfWeek: schedule.recurrence?.daysOfWeek,
        cronExpression: schedule.cronExpression,
      });
      console.log('✅ Fabric schedule updated (delete + create)');
    } else if (action === 'delete') {
      if (schedule.fabricScheduleId) {
        const token = await workspaceClient['getAccessToken']();
        const deleteUrl = `https://api.fabric.microsoft.com/v1/workspaces/${wsId}/items/${nbId}/jobs/RunNotebook/schedules/${schedule.fabricScheduleId}`;
        const resp = await fetch(deleteUrl, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token.token}` } });
        if (!resp.ok && resp.status !== 404) {
          throw new Error(`Fabric schedule delete failed: ${resp.status}`);
        }
        console.log('✅ Fabric schedule deleted');
      } else {
        console.warn('No fabricScheduleId — cannot delete from Fabric');
      }
    }
  };

  return (
    <div className={styles.root}>
      <header className={styles.header}>
        <div className={styles.titleArea}>
          <CloudArrowUpRegular style={{ fontSize: '28px', color: tokens.colorNeutralForegroundOnBrand }} />
          <h1 className={styles.title}>Backup for PRA Zone Manager</h1>
          <Badge appearance="tint" color="informative" size="medium">v0.5.0</Badge>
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
          <Tab value="notebooks" icon={<BookRegular />}>Notebooks</Tab>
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
                {selectedCloudProvider === null ? (
                  <div className={styles.formSection}>
                    <Text size={200} style={{ textAlign: 'center', color: tokens.colorNeutralForeground3 }}>
                      Select your destination cloud
                    </Text>
                    <div className={styles.cloudProviderGrid}>
                      <div
                        className={styles.cloudProviderCard}
                        onClick={() => setSelectedCloudProvider('azure')}
                      >
                        <svg className={styles.cloudProviderLogo} viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg">
                          <defs>
                            <linearGradient id="azure-grad" x1="58.97" y1="7.41" x2="26.82" y2="89.02" gradientUnits="userSpaceOnUse">
                              <stop offset="0" stopColor="#114a8b"/>
                              <stop offset="1" stopColor="#0669bc"/>
                            </linearGradient>
                            <linearGradient id="azure-grad2" x1="56.26" y1="44.1" x2="49.93" y2="46.28" gradientUnits="userSpaceOnUse">
                              <stop offset="0" stopOpacity=".3"/>
                              <stop offset=".07" stopOpacity=".2"/>
                              <stop offset=".32" stopOpacity=".1"/>
                              <stop offset=".62" stopOpacity=".05"/>
                              <stop offset="1" stopOpacity="0"/>
                            </linearGradient>
                            <linearGradient id="azure-grad3" x1="50.04" y1="9.98" x2="77.58" y2="85.67" gradientUnits="userSpaceOnUse">
                              <stop offset="0" stopColor="#3ccbf4"/>
                              <stop offset="1" stopColor="#2892df"/>
                            </linearGradient>
                          </defs>
                          <path d="M33.34 8.3h22.73L32.8 83.19a4.73 4.73 0 01-4.47 3.15H12.28a4.73 4.73 0 01-4.47-6.3L29.07 11.46A4.73 4.73 0 0133.34 8.3z" fill="url(#azure-grad)"/>
                          <path d="M67.34 59.34H34.19a2.14 2.14 0 00-1.46 3.7l21.3 19.88a4.73 4.73 0 003.23 1.27h18.6z" fill="url(#azure-grad2)"/>
                          <path d="M33.34 8.3a4.69 4.69 0 00-4.42 3.26L7.86 79.94a4.73 4.73 0 004.42 6.4h16.37a4.87 4.87 0 004.12-3.15L39.72 64l15.53 14.5a4.77 4.77 0 003.1 1.15h18.55L64.07 46.47 41.37 8.3z" fill="url(#azure-grad3)"/>
                        </svg>
                        <Text className={styles.cloudProviderLabel}>Azure</Text>
                      </div>
                      <Tooltip content="Coming soon" relationship="label">
                        <div className={styles.cloudProviderCardDisabled}>
                          <svg className={styles.cloudProviderLogo} viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg">
                            <path d="M57.64 26.15l-5.18 19.8h-9.1l-5.85-19.24a1.85 1.85 0 00-.2.86v30.15L48.17 80.2l-4.4-2.54L35.66 71V42.4l-11.74 32A8.11 8.11 0 0031 82.07l16.77 9.69a8.11 8.11 0 008.1 0l16.77-9.69a8.11 8.11 0 004.06-7v-.14z" fill="#f7b731"/>
                            <path d="M57.64 26.15L48.17 4.24a8.11 8.11 0 00-14.25 0l-10 22.77L35.66 71l8.1 4.68 4.41 2.54L76.7 57.73V56.8z" fill="#ea4335"/>
                            <path d="M76.7 57.73l-19.06-31.58a8.11 8.11 0 00-6.14-3.34L48.17 80.2l28.53-16.47a8.11 8.11 0 004.06-7z" fill="#4285f4"/>
                          </svg>
                          <Text className={styles.cloudProviderLabel}>GCP</Text>
                          <Badge size="small" appearance="tint" color="informative" className={styles.cloudProviderBadge}>Soon</Badge>
                        </div>
                      </Tooltip>
                      <Tooltip content="Coming soon" relationship="label">
                        <div className={styles.cloudProviderCardDisabled}>
                          <svg className={styles.cloudProviderLogo} viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg">
                            <path d="M64.4 67.36a15.07 15.07 0 01-2.78.26H32.15A20.15 20.15 0 0132.5 28a20 20 0 011.92.1 16.44 16.44 0 0130.7 5.5A12.6 12.6 0 0176.95 46a12.44 12.44 0 01-3.74 8.88" fill="none" stroke="#f90" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
                            <path d="M47.5 56v20M40 69l7.5 7 7.5-7" fill="none" stroke="#f90" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                          <Text className={styles.cloudProviderLabel}>AWS</Text>
                          <Badge size="small" appearance="tint" color="informative" className={styles.cloudProviderBadge}>Soon</Badge>
                        </div>
                      </Tooltip>
                    </div>
                  </div>
                ) : (
                  <div className={styles.formSection}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: tokens.spacingHorizontalS }}>
                      <Button
                        size="small"
                        appearance="subtle"
                        className={styles.backButton}
                        onClick={() => setSelectedCloudProvider(null)}
                      >
                        ← Change cloud
                      </Button>
                      <svg style={{ width: '20px', height: '20px' }} viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg">
                        <path d="M33.34 8.3h22.73L32.8 83.19a4.73 4.73 0 01-4.47 3.15H12.28a4.73 4.73 0 01-4.47-6.3L29.07 11.46A4.73 4.73 0 0133.34 8.3z" fill="#0669bc"/>
                        <path d="M33.34 8.3a4.69 4.69 0 00-4.42 3.26L7.86 79.94a4.73 4.73 0 004.42 6.4h16.37a4.87 4.87 0 004.12-3.15L39.72 64l15.53 14.5a4.77 4.77 0 003.1 1.15h18.55L64.07 46.47 41.37 8.3z" fill="#3ccbf4"/>
                      </svg>
                      <Text size={200} weight="semibold" style={{ color: tokens.colorBrandForeground1 }}>Azure Storage</Text>
                    </div>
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
                )}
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
                  <div style={{ padding: tokens.spacingVerticalXS, display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden', minHeight: 0 }}>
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
              onFabricSync={handleFabricSync}
            />
          </Card>
        )}

        {selectedTab === 'notebooks' && (
          <Card className={styles.card}>
            <CardHeader
              header={
                <Text weight="semibold" style={{ color: tokens.colorBrandForeground1 }}>
                  📓 Notebooks du workspace
                </Text>
              }
            />
            <NotebookList workspaceId={getCurrentWorkspaceId() ?? undefined} workspaceClient={workspaceClient ?? undefined} />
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
                        onSaved={async (schedule) => {
                          // Also create the schedule in Fabric directly (user token)
                          const wsId = getCurrentWorkspaceId();
                          let nbId = deployedNotebookId;
                          console.log('Schedule saved, creating in Fabric:', { wsId, nbId, schedule: schedule.id });
                          
                          // If notebook ID not resolved yet, try name lookup now
                          if (!nbId && wsId && workspaceClient) {
                            console.log('🔍 Notebook ID missing, attempting lookup...');
                            try {
                              const items = await workspaceClient.getWorkspaceItems(wsId, 'Notebook');
                              // Find the most recently deployed notebook (PRA_ prefix)
                              const praNotebooks = items.filter(i => i.displayName.startsWith('PRA_'));
                              if (praNotebooks.length > 0) {
                                nbId = praNotebooks[praNotebooks.length - 1].id;
                                setDeployedNotebookId(nbId);
                                console.log('✅ Notebook ID resolved via lookup:', nbId, praNotebooks[praNotebooks.length - 1].displayName);
                              }
                            } catch (e) {
                              console.warn('Notebook lookup failed:', e);
                            }
                          }
                          
                          if (workspaceClient && nbId && wsId) {
                            try {
                              const fabricScheduleId = await workspaceClient.createItemSchedule(
                                wsId,
                                nbId,
                                {
                                  type: (schedule.recurrence?.type as 'daily' | 'weekly' | 'cron') ?? 'daily',
                                  enabled: schedule.enabled,
                                  timeHour: schedule.recurrence?.timeHour,
                                  timeMinute: schedule.recurrence?.timeMinute,
                                  daysOfWeek: schedule.recurrence?.daysOfWeek,
                                  cronExpression: schedule.cronExpression,
                                }
                              );
                              console.log('✅ Fabric schedule created successfully, ID:', fabricScheduleId);
                              setAssignSuccess(schedule);
                            } catch (err: any) {
                              console.error('❌ Failed to create Fabric schedule:', err?.message || err);
                              setDeployError(`Schedule saved in backend but Fabric schedule failed: ${err?.message || 'Unknown error'}`);
                              setAssignSuccess(schedule); // Backend schedule was still created
                            }
                          } else {
                            const missing = [];
                            if (!workspaceClient) missing.push('workspaceClient');
                            if (!nbId) missing.push('notebookId');
                            if (!wsId) missing.push('workspaceId');
                            console.error('⚠️ Cannot create Fabric schedule — missing:', missing.join(', '));
                            setDeployError(`Schedule saved but could not create Fabric schedule (missing: ${missing.join(', ')})`);
                            setAssignSuccess(schedule);
                          }
                        }}
                      />
                    )}

                    {scheduleDialogOption === 'existing' && (
                      <SchedulePanel
                        mode="assign"
                        newNotebookId={deployedNotebookId ?? undefined}
                        showAllSchedules
                        onAssigned={async (schedule) => {
                          // Also create the schedule in Fabric for the assigned notebook
                          const wsId = getCurrentWorkspaceId();
                          let nbId = deployedNotebookId;
                          console.log('Existing schedule assigned, creating in Fabric:', { wsId, nbId, schedule: schedule.id });
                          
                          if (!nbId && wsId && workspaceClient) {
                            try {
                              const items = await workspaceClient.getWorkspaceItems(wsId, 'Notebook');
                              const praNotebooks = items.filter(i => i.displayName.startsWith('PRA_'));
                              if (praNotebooks.length > 0) {
                                nbId = praNotebooks[praNotebooks.length - 1].id;
                                setDeployedNotebookId(nbId);
                              }
                            } catch (e) {
                              console.warn('Notebook lookup failed:', e);
                            }
                          }
                          
                          if (workspaceClient && nbId && wsId) {
                            try {
                              await workspaceClient.createItemSchedule(wsId, nbId, {
                                type: (schedule.recurrence?.type as 'daily' | 'weekly' | 'cron') ?? 'daily',
                                enabled: schedule.enabled,
                                timeHour: schedule.recurrence?.timeHour,
                                timeMinute: schedule.recurrence?.timeMinute,
                                daysOfWeek: schedule.recurrence?.daysOfWeek,
                                cronExpression: schedule.cronExpression,
                              });
                              console.log('✅ Fabric schedule created for assigned schedule');
                            } catch (err: any) {
                              console.error('❌ Failed to create Fabric schedule:', err?.message || err);
                              setDeployError(`Schedule assigned but Fabric schedule failed: ${err?.message || 'Unknown error'}`);
                            }
                          }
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
