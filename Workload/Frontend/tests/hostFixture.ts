import type { WorkloadClientAPI } from '@ms-fabric/workload-client';
import { virtual } from '@guidepup/virtual-screen-reader';
import product from '../../Manifest/Product.json';
import config from '../../Manifest/items/PRAZoneConfig/PRAZoneConfigItem.json';
import { initialize as mountEditor } from '../src/index.ui';
import { initialize as mountWorker } from '../src/index.worker';
import { FabricGateway } from '../src/clients/FabricGateway';
import { base64 } from '../src/notebook';
import { emptyPlan, itemName, workloadName } from '../src/model';

type Action = (event: { action: string; data?: unknown }) => Promise<Record<string, unknown>>;
const workspace = { id: crypto.randomUUID(), name: 'Acceptance lab' };
const itemId = crypto.randomUUID();
const card = product.createExperience.cards.find((c) => c.itemType === itemName)!;
let worker: Action, editor: Action, themeChanged: (value: { colorScheme: string; name: string }) => void;
let navigate: (route: { targetUrl: string }) => void;
let sendIncident: () => Promise<void>;
let created = 0,
  opened = 0,
  failures = 0;
let definition = {
  parts: [
    {
      path: 'fabricpra.json',
      payload: base64(JSON.stringify(emptyPlan({ workspace, itemId, canWrite: true }))),
    },
  ],
};

// The parent and child origins are served entirely in memory by Playwright. No sign-in, cookies or tenant.
export async function start() {
  window.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith(`/workspaces/${workspace.id}`))
      return Response.json({ ...workspace, displayName: workspace.name });
    if (url.pathname.endsWith('/lakehouses')) return Response.json({ value: [] });
    throw new Error('Unexpected fixture request');
  };
  const sdk = {
    auth: { acquireFrontendAccessToken: async () => ({ token: 'test-only' }) },
    itemCrud: {
      getItem: async () => ({
        item: { id: itemId, workspaceId: workspace.id, type: `${workloadName}.${itemName}` },
      }),
      getItemDefinition: async () => ({ definition }),
      updateItemDefinition: async ({ payload }: { payload: { definition: typeof definition } }) => {
        definition = payload.definition;
      },
    },
    permission: {
      getPermissionsOfItem: async () => ({ permissions: 3 }),
      getPermissionsOfWorkspace: async () => ({ permissions: 3 }),
    },
    theme: {
      get: async () => ({ colorScheme: 'light', name: 'light' }),
      onChange: (handler: typeof themeChanged) => {
        themeChanged = handler;
      },
    },
    navigation: {
      onNavigate: (handler: typeof navigate) => {
        navigate = handler;
      },
    },
    notification: {
      open: async ({ buttons }: { buttons: { action: string; data: unknown }[] }) => worker(buttons[0]),
    },
    action: {
      onAction: (handler: Action) => {
        editor = handler;
      },
    },
  } as unknown as WorkloadClientAPI;
  sendIncident = async () => {
    const gateway = await FabricGateway.connect(sdk, new URL(location.href));
    await gateway.notifyIncident('incident', 'RPO', 'Review the evidence.', false, 'Open plan');
  };
  await mountWorker({
    action: {
      onAction: (handler: Action) => {
        worker = handler;
      },
    },
    page: {
      open: async ({ route }: { route: { path: string; queryParams?: Record<string, string> } }) => {
        if (route.path !== `${config.editor.path}/${itemId}`) throw new Error('Unexpected route');
        opened++;
        if (opened === 1) {
          history.replaceState(null, '', route.path);
          await mountEditor(document.getElementById('root')!, sdk);
        } else
          navigate({
            targetUrl: route.path + (route.queryParams ? '?' + new URLSearchParams(route.queryParams) : ''),
          });
      },
    },
    notification: {
      open: async () => {
        failures++;
      },
    },
  } as unknown as WorkloadClientAPI);
}

export async function create(entry: string, cancel: boolean) {
  if (!card.availableIn.includes(entry)) throw new Error('Missing manifest entry');
  if (cancel) await worker({ action: 'item.onCreationCancelled' });
  else {
    created++;
    const event = {
      action: card.createItemDialogConfig.onCreationSuccess.action,
      data: { item: { objectId: itemId } },
    };
    await Promise.all([worker(event), worker(event)]);
  }
  return { created, opened };
}
export async function reopen() {
  await worker({
    action: config.createItemDialogConfig.onCreationSuccess.action,
    data: { item: { objectId: itemId } },
  });
  return { created, opened };
}
export async function openIncident() {
  await sendIncident();
  return { created, opened };
}
export function theme(name: string) {
  themeChanged({ name, colorScheme: name });
}
export async function action(name: keyof typeof config.editorTab) {
  return editor({ action: config.editorTab[name] });
}
export async function failure() {
  await worker({ action: config.createItemDialogConfig.onCreationFailure.action });
  return { created, opened, failures };
}
export async function read() {
  await virtual.start({ container: document.querySelector<HTMLElement>('.executions')! });
  try {
    for (let i = 0; i < 180 && (await virtual.lastSpokenPhrase()) !== 'end of document'; i++)
      await virtual.next();
    return (await virtual.spokenPhraseLog()).join(' ');
  } finally {
    await virtual.stop();
  }
}
