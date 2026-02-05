import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Tree,
  TreeItem,
  TreeItemLayout,
  Checkbox,
  Spinner,
  makeStyles,
  tokens,
  MessageBar,
  MessageBarBody,
  Text,
  Button,
  Tooltip,
} from '@fluentui/react-components';
import { 
  FolderRegular, 
  DocumentRegular, 
  DatabaseRegular,
  BuildingRegular,
  TableRegular,
  ArrowSync20Regular,
  FolderOpenRegular,
} from '@fluentui/react-icons';
import { useWorkloadClient } from '../context/WorkloadContext';
import { WorkspaceClient, OneLakeClient, Workspace, Item, OneLakePathInfo } from '../clients';

const useStyles = makeStyles({
  container: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    flex: 1,
    overflow: 'hidden',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalS}`,
    backgroundColor: tokens.colorBrandBackground2,
    borderRadius: tokens.borderRadiusMedium,
    flexShrink: 0,
  },
  headerTitle: {
    color: tokens.colorBrandForeground1,
    fontWeight: tokens.fontWeightSemibold,
  },
  treeContainer: {
    padding: tokens.spacingVerticalS,
    flex: 1,
    overflowY: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    // Custom scrollbar
    '&::-webkit-scrollbar': {
      width: '8px',
    },
    '&::-webkit-scrollbar-track': {
      background: 'transparent',
    },
    '&::-webkit-scrollbar-thumb': {
      background: tokens.colorNeutralStroke1,
      borderRadius: tokens.borderRadiusMedium,
    },
  },
  loading: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    padding: tokens.spacingVerticalXXL,
    flex: 1,
  },
  error: {
    marginBottom: tokens.spacingVerticalM,
  },
  workspaceItem: {
    color: tokens.colorBrandForeground1,
    fontWeight: tokens.fontWeightSemibold,
  },
  lakehouseItem: {
    color: tokens.colorPalettePurpleForeground2,
  },
  folderItem: {
    color: tokens.colorPaletteYellowForeground2,
  },
  tableItem: {
    color: tokens.colorPaletteGreenForeground2,
  },
  fileItem: {
    color: tokens.colorNeutralForeground2,
  },
  selectedItem: {
    backgroundColor: tokens.colorBrandBackground2,
    borderRadius: tokens.borderRadiusSmall,
  },
  loadingIndicator: {
    marginLeft: tokens.spacingHorizontalXS,
  },
  emptyState: {
    padding: tokens.spacingVerticalL,
    textAlign: 'center',
    color: tokens.colorNeutralForeground3,
    fontStyle: 'italic',
  },
  treeItemContent: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalXS,
  },
});

interface OneLakeTreeBrowserProps {
  selectedPaths: string[];
  onSelectionChange: (paths: string[]) => void;
}

// Tree node structure
interface TreeNode {
  id: string;
  name: string;
  path: string;
  fullPath: string; // For OneLake API calls
  type: 'workspace' | 'lakehouse' | 'folder' | 'file' | 'table' | 'schema';
  workspaceId?: string;
  itemId?: string;
  children?: TreeNode[];
  isLoading?: boolean;
  isLoaded?: boolean;
}

export const OneLakeTreeBrowser: React.FC<OneLakeTreeBrowserProps> = ({
  selectedPaths,
  onSelectionChange,
}) => {
  const styles = useStyles();
  const [treeData, setTreeData] = useState<TreeNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());

  // Get workloadClient from context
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
  
  const oneLakeClient = useMemo(
    () => workloadClient ? new OneLakeClient(workloadClient) : null,
    [workloadClient]
  );

  // Load initial workspaces
  useEffect(() => {
    loadWorkspaces();
  }, []);

  const loadWorkspaces = async () => {
    setLoading(true);
    setError(null);

    try {
      if (!workspaceClient) {
        setTreeData([{
          id: 'no-fabric',
          name: '⚠️ Open this from Microsoft Fabric to browse OneLake',
          path: '/',
          fullPath: '/',
          type: 'folder',
        }]);
        setLoading(false);
        return;
      }

      console.log('🔄 Loading workspaces...');
      const workspaces = await workspaceClient.getAllWorkspaces();
      console.log(`✅ Loaded ${workspaces.length} workspaces`);

      const workspaceNodes: TreeNode[] = await Promise.all(
        workspaces.map(async (ws: Workspace) => {
          let lakehouses: TreeNode[] = [];
          try {
            const items = await workspaceClient.getLakehouses(ws.id);
            lakehouses = items.map((lh: Item) => ({
              id: `${ws.id}/${lh.id}`,
              name: lh.displayName,
              path: `/${ws.displayName}/${lh.displayName}`,
              fullPath: `${ws.id}/${lh.id}`,
              type: 'lakehouse' as const,
              workspaceId: ws.id,
              itemId: lh.id,
              isLoaded: false,
              children: [
                {
                  id: `${ws.id}/${lh.id}/Files`,
                  name: 'Files',
                  path: `/${ws.displayName}/${lh.displayName}/Files`,
                  fullPath: `${ws.id}/${lh.id}/Files`,
                  type: 'folder' as const,
                  workspaceId: ws.id,
                  itemId: lh.id,
                  isLoaded: false,
                  children: [],
                },
                {
                  id: `${ws.id}/${lh.id}/Tables`,
                  name: 'Tables',
                  path: `/${ws.displayName}/${lh.displayName}/Tables`,
                  fullPath: `${ws.id}/${lh.id}/Tables`,
                  type: 'folder' as const,
                  workspaceId: ws.id,
                  itemId: lh.id,
                  isLoaded: false,
                  children: [],
                },
              ],
            }));
          } catch (err) {
            console.warn(`Failed to load lakehouses for ${ws.displayName}`);
          }

          return {
            id: ws.id,
            name: ws.displayName,
            path: `/${ws.displayName}`,
            fullPath: ws.id,
            type: 'workspace' as const,
            workspaceId: ws.id,
            children: lakehouses,
          };
        })
      );

      setTreeData(workspaceNodes);
    } catch (err: any) {
      console.error('Failed to load workspaces:', err);
      setError(`Failed to load: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Load folder contents recursively
  const loadFolderContents = useCallback(async (node: TreeNode) => {
    if (!oneLakeClient || !node.workspaceId || !node.itemId || node.isLoaded) {
      console.log(`⏭️ Skipping load: loaded=${node.isLoaded}, hasClient=${!!oneLakeClient}`);
      return;
    }

    // Determine the path relative to the item (fullPath format: workspaceId/itemId/path)
    const fullPathParts = node.fullPath.split('/');
    // Skip workspaceId (index 0) and itemId (index 1)
    const relativePath = fullPathParts.length > 2 ? fullPathParts.slice(2).join('/') : '';
    
    console.log(`🔄 Loading contents for: ${node.name}`);
    console.log(`   fullPath: ${node.fullPath}`);
    console.log(`   relativePath: ${relativePath}`);

    // Update loading state
    setTreeData(prev => updateNodeInTree(prev, node.id, { isLoading: true }));

    try {
      const paths = await oneLakeClient.listPath(node.workspaceId, node.itemId, relativePath);
      
      const isTablesFolder = relativePath.startsWith('Tables');
      
      const children: TreeNode[] = paths.map((p: OneLakePathInfo) => {
        const childPath = relativePath ? `${relativePath}/${p.name}` : p.name;
        const isDirectory = p.isDirectory;
        
        // Determine type based on context
        let nodeType: TreeNode['type'] = 'file';
        if (isDirectory) {
          if (isTablesFolder && !relativePath.includes('/')) {
            nodeType = 'schema'; // First level under Tables = schema
          } else if (isTablesFolder) {
            nodeType = 'table'; // Deeper levels under Tables = tables
          } else {
            nodeType = 'folder';
          }
        } else {
          nodeType = isTablesFolder ? 'table' : 'file';
        }

        return {
          id: `${node.id}/${p.name}`,
          name: p.name,
          path: `${node.path}/${p.name}`,
          fullPath: `${node.workspaceId}/${node.itemId}/${childPath}`,
          type: nodeType,
          workspaceId: node.workspaceId,
          itemId: node.itemId,
          isLoaded: false,
          children: isDirectory ? [] : undefined,
        };
      });

      setTreeData(prev => updateNodeInTree(prev, node.id, { 
        children, 
        isLoading: false, 
        isLoaded: true 
      }));
      console.log(`✅ Loaded ${children.length} items in ${node.name}`);
    } catch (err: any) {
      console.error(`Failed to load ${node.name}:`, err);
      setTreeData(prev => updateNodeInTree(prev, node.id, { 
        isLoading: false, 
        isLoaded: true,
        children: []
      }));
    }
  }, [oneLakeClient]);

  // Helper to update a node in the tree
  const updateNodeInTree = (nodes: TreeNode[], nodeId: string, updates: Partial<TreeNode>): TreeNode[] => {
    return nodes.map(node => {
      if (node.id === nodeId) {
        return { ...node, ...updates };
      }
      if (node.children) {
        return { ...node, children: updateNodeInTree(node.children, nodeId, updates) };
      }
      return node;
    });
  };

  // Handle node expansion
  const handleToggleExpand = useCallback((node: TreeNode) => {
    setExpandedNodes(prev => {
      const newSet = new Set(prev);
      if (newSet.has(node.id)) {
        newSet.delete(node.id);
      } else {
        newSet.add(node.id);
        // Load contents if this is a folder-like node and not loaded
        if (node.children !== undefined && !node.isLoaded && node.type !== 'workspace') {
          loadFolderContents(node);
        }
      }
      return newSet;
    });
  }, [loadFolderContents]);

  // Handle selection toggle
  const handleToggleSelection = useCallback((_path: string, fullPath: string, checked: boolean) => {
    if (checked) {
      onSelectionChange([...selectedPaths, fullPath]);
    } else {
      onSelectionChange(selectedPaths.filter(p => p !== fullPath));
    }
  }, [selectedPaths, onSelectionChange]);

  // Get icon for node type with colors
  const getIcon = (node: TreeNode) => {
    switch (node.type) {
      case 'workspace': 
        return <BuildingRegular className={styles.workspaceItem} />;
      case 'lakehouse': 
        return <DatabaseRegular className={styles.lakehouseItem} />;
      case 'schema':
      case 'table': 
        return <TableRegular className={styles.tableItem} />;
      case 'folder': 
        return expandedNodes.has(node.id) 
          ? <FolderOpenRegular className={styles.folderItem} />
          : <FolderRegular className={styles.folderItem} />;
      default: 
        return <DocumentRegular className={styles.fileItem} />;
    }
  };

  // Get text style for node type
  const getTextStyle = (node: TreeNode): string => {
    switch (node.type) {
      case 'workspace': return styles.workspaceItem;
      case 'lakehouse': return styles.lakehouseItem;
      case 'table':
      case 'schema': return styles.tableItem;
      default: return '';
    }
  };

  // Render a tree node
  const renderNode = (node: TreeNode): React.ReactNode => {
    const isExpanded = expandedNodes.has(node.id);
    const isSelected = selectedPaths.includes(node.fullPath);
    const hasChildren = node.children !== undefined;
    const canSelect = node.type !== 'workspace'; // Can't select workspaces

    return (
      <TreeItem 
        key={node.id}
        itemType={hasChildren ? 'branch' : 'leaf'}
        open={isExpanded}
        onOpenChange={() => handleToggleExpand(node)}
      >
        <Tooltip content={node.fullPath} relationship="description" positioning="after">
          <TreeItemLayout
            className={isSelected ? styles.selectedItem : ''}
            iconBefore={getIcon(node)}
            aside={
              canSelect ? (
                <Checkbox
                  checked={isSelected}
                  onChange={(_, data) => handleToggleSelection(node.path, node.fullPath, data.checked === true)}
                  onClick={(e) => e.stopPropagation()}
                />
              ) : undefined
            }
          >
            <span className={`${styles.treeItemContent} ${getTextStyle(node)}`}>
              {node.name}
              {node.isLoading && (
                <Spinner size="extra-tiny" className={styles.loadingIndicator} />
              )}
            </span>
          </TreeItemLayout>
        </Tooltip>
        
        {hasChildren && isExpanded && (
          <Tree>
            {node.children!.length > 0 ? (
              node.children!.map(child => renderNode(child))
            ) : (
              !node.isLoading && node.isLoaded && (
                <TreeItem key={`${node.id}-empty`} itemType="leaf">
                  <TreeItemLayout>
                    <span className={styles.emptyState}>Empty</span>
                  </TreeItemLayout>
                </TreeItem>
              )
            )}
          </Tree>
        )}
      </TreeItem>
    );
  };

  if (loading) {
    return (
      <div className={styles.loading}>
        <Spinner label="Loading OneLake structure..." />
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <Text className={styles.headerTitle}>📂 OneLake Explorer</Text>
        <Button
          icon={<ArrowSync20Regular />}
          appearance="subtle"
          size="small"
          onClick={loadWorkspaces}
          title="Refresh"
        />
      </div>
      
      {error && (
        <MessageBar intent="error" className={styles.error}>
          <MessageBarBody>{error}</MessageBarBody>
        </MessageBar>
      )}
      
      <div className={styles.treeContainer}>
        {treeData.length === 0 ? (
          <div className={styles.emptyState}>
            No workspaces found
          </div>
        ) : (
          <Tree 
            aria-label="OneLake Explorer"
            defaultOpenItems={[]}
          >
            {treeData.map(node => renderNode(node))}
          </Tree>
        )}
      </div>
    </div>
  );
};
