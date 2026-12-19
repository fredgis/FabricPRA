import { createWorkloadClient } from '@ms-fabric/workload-client';
import { FabricGateway } from './clients/FabricGateway';
import { renderEditor } from './App';

export async function initialize(mount: HTMLElement) {
  const client = createWorkloadClient();
  let modified = false;
  const isDark = (value: { colorScheme: string; name: string }) =>
    (value.colorScheme || value.name).toLowerCase().includes('dark');
  const initialDark = await client.theme
    .get()
    .then(isDark)
    .catch(() => undefined);
  const editor = renderEditor(
    mount,
    () => FabricGateway.connect(client, new URL(location.href)),
    (value) => {
      modified = value;
    },
    initialDark
  );
  client.theme.onChange((value) => editor.theme(isDark(value)));
  client.navigation.onNavigate((route) => {
    const next = new URL(route.targetUrl, location.origin);
    if (next.origin !== location.origin) return;
    history.replaceState(null, '', next.pathname + next.search);
    editor.navigate();
  });
  client.action.onAction(async ({ action }) => {
    switch (action) {
      case 'item.tab.onInit':
        return { title: 'FabricPRA' };
      case 'item.tab.canDeactivate':
        return { canDeactivate: true };
      case 'item.tab.canDestroy':
        return { canDestroy: !modified };
      case 'item.tab.onDelete':
      case 'item.tab.onDestroy':
        editor.close();
        break;
    }
    return {};
  });
}
