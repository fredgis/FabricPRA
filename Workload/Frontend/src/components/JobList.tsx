import React, { useState, useEffect } from 'react';
import {
  Table,
  TableHeader,
  TableRow,
  TableHeaderCell,
  TableBody,
  TableCell,
  Badge,
  Button,
  Spinner,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { ArrowClockwiseRegular } from '@fluentui/react-icons';
import { CopyJob } from '../types';
import { apiService } from '../services/api';

const useStyles = makeStyles({
  container: {
    padding: tokens.spacingVerticalM,
  },
  table: {
    width: '100%',
  },
  statusBadge: {
    textTransform: 'capitalize',
  },
  actions: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
  },
  loading: {
    display: 'flex',
    justifyContent: 'center',
    padding: tokens.spacingVerticalXXL,
  },
  progress: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground3,
  },
});

const getStatusColor = (status: CopyJob['status']) => {
  switch (status) {
    case 'completed':
      return 'success';
    case 'running':
      return 'informative';
    case 'failed':
      return 'danger';
    case 'queued':
      return 'warning';
    default:
      return 'subtle';
  }
};

export const JobList: React.FC = () => {
  const styles = useStyles();
  const [jobs, setJobs] = useState<CopyJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);

  useEffect(() => {
    loadJobs();
    // Poll for updates every 5 seconds
    const interval = setInterval(loadJobs, 5000);
    return () => clearInterval(interval);
  }, []);

  const loadJobs = async () => {
    try {
      const data = await apiService.getJobs();
      setJobs(data);
      setLoading(false);
    } catch (error) {
      console.error('Failed to load jobs:', error);
      setLoading(false);
    }
  };

  const handleRetry = async (jobId: string) => {
    try {
      setRetryingJobId(jobId);
      await apiService.retryJob(jobId);
      await loadJobs();
    } catch (error) {
      console.error('Failed to retry job:', error);
    } finally {
      setRetryingJobId(null);
    }
  };

  if (loading) {
    return (
      <div className={styles.loading}>
        <Spinner label="Loading jobs..." />
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <Table className={styles.table}>
        <TableHeader>
          <TableRow>
            <TableHeaderCell>Job ID</TableHeaderCell>
            <TableHeaderCell>Status</TableHeaderCell>
            <TableHeaderCell>Progress</TableHeaderCell>
            <TableHeaderCell>Created</TableHeaderCell>
            <TableHeaderCell>Actions</TableHeaderCell>
          </TableRow>
        </TableHeader>
        <TableBody>
          {jobs.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} style={{ textAlign: 'center' }}>
                No jobs found
              </TableCell>
            </TableRow>
          ) : (
            jobs.map(job => (
              <TableRow key={job.id}>
                <TableCell>{job.id.substring(0, 8)}</TableCell>
                <TableCell>
                  <Badge
                    appearance="filled"
                    color={getStatusColor(job.status)}
                    className={styles.statusBadge}
                  >
                    {job.status}
                  </Badge>
                </TableCell>
                <TableCell>
                  <div className={styles.progress}>
                    {job.progress.copiedFiles} / {job.progress.totalFiles} files
                    <br />
                    {(job.progress.copiedBytes / 1024 / 1024).toFixed(2)} MB / 
                    {(job.progress.totalBytes / 1024 / 1024).toFixed(2)} MB
                  </div>
                </TableCell>
                <TableCell>{new Date(job.createdAt).toLocaleString()}</TableCell>
                <TableCell>
                  <div className={styles.actions}>
                    {job.status === 'failed' && (
                      <Button
                        icon={<ArrowClockwiseRegular />}
                        onClick={() => handleRetry(job.id)}
                        disabled={retryingJobId === job.id}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
};
