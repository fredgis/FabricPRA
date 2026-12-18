import { createWorkloadClient, NotificationType } from '@ms-fabric/workload-client';
import { editorPath, uuid, workloadName } from './model';

export async function initialize() {
  const client = createWorkloadClient();
  client.action.onAction(async ({ action, data }) => {
    if (action === 'item.onCreationSuccess') {
      const itemId = (data as { item?: { objectId?: string } })?.item?.objectId;
      if (itemId && uuid.test(itemId)) {
        await client.page.open({ workloadName, route: { path: `${editorPath}/${itemId}` } });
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
