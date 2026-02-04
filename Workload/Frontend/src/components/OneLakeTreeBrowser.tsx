import React, { useState, useEffect } from 'react';
import {
  Tree,
  TreeItem,
  TreeItemLayout,
  Checkbox,
  Spinner,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { FolderRegular, DocumentRegular } from '@fluentui/react-icons';
import { OneLakeDirectory } from '../types';
import { apiService } from '../services/api';

const useStyles = makeStyles({
  container: {
    padding: tokens.spacingVerticalM,
    height: '400px',
    overflowY: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  treeItem: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
  },
  loading: {
    display: 'flex',
    justifyContent: 'center',
    padding: tokens.spacingVerticalXXL,
  },
});

interface OneLakeTreeBrowserProps {
  selectedPaths: string[];
  onSelectionChange: (paths: string[]) => void;
}

export const OneLakeTreeBrowser: React.FC<OneLakeTreeBrowserProps> = ({
  selectedPaths,
  onSelectionChange,
}) => {
  const styles = useStyles();
  const [directories, setDirectories] = useState<OneLakeDirectory[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set());

  useEffect(() => {
    loadDirectories('/');
  }, []);

  const loadDirectories = async (path: string) => {
    try {
      setLoading(true);
      const data = await apiService.getOneLakeDirectories(path);
      setDirectories(data);
    } catch (error) {
      console.error('Failed to load directories:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleCheckboxChange = (path: string, checked: boolean) => {
    if (checked) {
      onSelectionChange([...selectedPaths, path]);
    } else {
      onSelectionChange(selectedPaths.filter(p => p !== path));
    }
  };

  const handleExpand = (itemId: string, isExpanded: boolean) => {
    const newExpanded = new Set(expandedItems);
    if (isExpanded) {
      newExpanded.add(itemId);
    } else {
      newExpanded.delete(itemId);
    }
    setExpandedItems(newExpanded);
  };

  const renderTreeItem = (item: OneLakeDirectory) => {
    const isChecked = selectedPaths.includes(item.path);
    const hasChildren = item.isDirectory && item.children && item.children.length > 0;

    return (
      <TreeItem
        key={item.id}
        itemType={hasChildren ? 'branch' : 'leaf'}
        value={item.id}
      >
        <TreeItemLayout
          className={styles.treeItem}
          iconBefore={item.isDirectory ? <FolderRegular /> : <DocumentRegular />}
          aside={
            <Checkbox
              checked={isChecked}
              onChange={(_, data) => handleCheckboxChange(item.path, data.checked === true)}
            />
          }
        >
          {item.name}
        </TreeItemLayout>
        {hasChildren && item.children?.map(child => renderTreeItem(child))}
      </TreeItem>
    );
  };

  if (loading) {
    return (
      <div className={styles.loading}>
        <Spinner label="Loading OneLake directories..." />
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <Tree aria-label="OneLake Directory Tree">
        {directories.map(dir => renderTreeItem(dir))}
      </Tree>
    </div>
  );
};
