const mount = document.getElementById('root')!;
function failed() {
  mount.setAttribute('role', 'alert');
  mount.textContent = 'FabricPRA could not start. Reopen the item in Fabric or reload the demo.';
}

async function start() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/close') {
    mount.setAttribute('role', 'status');
    mount.textContent = 'Return to Microsoft Fabric. You can close this window.';
    if (window.opener) window.close();
    return;
  }
  if (window.top === window.self) {
    if (!['/', '/demo'].includes(path)) {
      mount.textContent = 'Open this item in Microsoft Fabric. The standalone demo is at /demo.';
      return;
    }
    const [{ DemoGateway }, { renderEditor }] = await Promise.all([
      import('./clients/DemoGateway'),
      import('./App'),
    ]);
    const gateway = await DemoGateway.create(new URLSearchParams(location.search));
    renderEditor(mount, () => Promise.resolve(gateway));
    return;
  }
  const { bootstrap } = await import('@ms-fabric/workload-client');
  bootstrap({
    initializeWorker: () => {
      mount.replaceChildren();
      return import('./index.worker').then((m) => m.initialize()).catch(failed);
    },
    initializeUI: () => import('./index.ui').then((m) => m.initialize(mount)).catch(failed),
  });
}
void start().catch(failed);
