import React, { createContext, useContext } from 'react';
import { WorkloadClientAPI } from '@ms-fabric/workload-client';

interface WorkloadContextType {
  workloadClient: WorkloadClientAPI | null;
}

const WorkloadContext = createContext<WorkloadContextType>({ workloadClient: null });

export const WorkloadProvider: React.FC<{
  workloadClient: WorkloadClientAPI;
  children: React.ReactNode;
}> = ({ workloadClient, children }) => {
  return (
    <WorkloadContext.Provider value={{ workloadClient }}>
      {children}
    </WorkloadContext.Provider>
  );
};

export const useWorkloadClient = (): WorkloadClientAPI => {
  const context = useContext(WorkloadContext);
  if (!context.workloadClient) {
    throw new Error('useWorkloadClient must be used within a WorkloadProvider');
  }
  return context.workloadClient;
};
