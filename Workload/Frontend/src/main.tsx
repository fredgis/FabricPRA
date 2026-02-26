import { bootstrap } from '@ms-fabric/workload-client';

// Handle authentication redirect
const redirectUriPath = '/close';
const url = new URL(window.location.href);
if (url.pathname?.startsWith(redirectUriPath)) {
  if (url?.hash?.includes("error")) {
    console.error('Authentication error:', url.hash);
  }
  window.close();
}

console.log('🚀 Starting Backup for PRA Zone Manager bootstrap...');

bootstrap({
  initializeWorker: (params) => {
    console.log('👷 Initializing worker with params:', params);
    return import('./index.worker').then(({ initialize }) => {
      return initialize(params);
    });
  },
  initializeUI: (params) => {
    console.log('🎨 Initializing UI with params:', params);
    return import('./index.ui').then(({ initialize }) => {
      return initialize(params);
    });
  },
});
