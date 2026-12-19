import { createWorkloadClient, NotificationType } from '@ms-fabric/workload-client';
import { editorPath, uuid, workloadName } from './model';

export async function initialize(client = createWorkloadClient()) {
  const opening = new Map<string, Promise<unknown>>();
  client.action.onAction(async ({ action, data }) => {
    if (action === 'item.onCreationCancelled') return { succeeded: true };
    if (action === 'pra.openObjectives') {
      const itemId = (data as { itemId?: string })?.itemId;
      if (!itemId || !uuid.test(itemId)) return { succeeded: false };
      await client.page.open({
        workloadName,
        route: { path: `${editorPath}/${itemId}`, queryParams: { view: 'objectives' } },
      });
      return { succeeded: true };
    }
    if (action === 'item.onCreationSuccess') {
      const itemId = (data as { item?: { objectId?: string } })?.item?.objectId;
      if (itemId && uuid.test(itemId)) {
        const request =
          opening.get(itemId) ??
          client.page
            .open({ workloadName, route: { path: `${editorPath}/${itemId}` } })
            .finally(() => opening.delete(itemId));
        opening.set(itemId, request);
        await request;
        return { succeeded: true };
      }
    }
    if (action === 'item.onCreationFailure' || action === 'item.onCreationSuccess') {
      await client.notification.open({
        title: 'FabricPRA',
        notificationType: NotificationType.Error,
        message: 'Unable to open the new plan. Check the workspace before trying again.',
      });
      return { succeeded: false };
    }
    return {};
  });
}
