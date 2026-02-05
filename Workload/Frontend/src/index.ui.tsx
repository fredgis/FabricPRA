import { createBrowserHistory } from 'history';
import { createRoot } from 'react-dom/client';
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { createWorkloadClient, InitParams } from '@ms-fabric/workload-client';
import { WorkloadProvider } from './context/WorkloadContext';
import App from './App';

export async function initialize(params: InitParams) {
  console.log('🚀 UI initialization started with params:', params);

  const workloadClient = createWorkloadClient();
  console.log('✅ WorkloadClient created successfully');

  const history = createBrowserHistory();
  console.log('✅ Browser history created successfully');

  // Handle navigation events from Fabric
  workloadClient.navigation.onNavigate((route) => {
    console.log('🧭 Navigation event:', route);
    history.replace(route.targetUrl);
  });

  // Handle tab actions from Fabric
  workloadClient.action.onAction(async function ({ action, data }) {
    console.log(`🎯 UI Action received: ${action}`, data);
    switch (action) {
      case 'item.tab.onInit':
        return { title: 'PRA Zone Configuration' };
      case 'item.tab.canDeactivate':
        return { canDeactivate: true };
      case 'item.tab.onDeactivate':
        return {};
      case 'item.tab.canDestroy':
        return { canDestroy: true };
      case 'item.tab.onDestroy':
        return {};
      case 'item.tab.onDelete':
        return {};
      default:
        console.warn('Unknown action received:', action);
        return {};
    }
  });

  const rootElement = document.getElementById('root');
  if (!rootElement) {
    console.error('❌ Root element not found!');
    document.body.innerHTML = '<div style="padding: 20px; color: red;">❌ Error: Root element not found</div>';
    return;
  }

  try {
    const root = createRoot(rootElement);
    console.log('✅ React root created successfully');

    root.render(
      <FluentProvider theme={webLightTheme}>
        <WorkloadProvider workloadClient={workloadClient}>
          <App />
        </WorkloadProvider>
      </FluentProvider>
    );
    console.log('✅ App component rendered successfully');
  } catch (error: any) {
    console.error('❌ Error during React rendering:', error);
    rootElement.innerHTML = `
      <div style="padding: 20px; color: red; font-family: monospace;">
        <h2>❌ React Rendering Error</h2>
        <p>Error: ${error.message}</p>
        <pre>${error.stack}</pre>
      </div>
    `;
  }
}
