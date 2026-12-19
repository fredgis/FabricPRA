import 'dotenv/config';
import { CosmosDbService, disposeCosmos } from './services/cosmos.service';
import { FabricApiService } from './services/fabric-api.service';
import { SyncService } from './services/sync.service';

async function main() {
  if (!process.env.FABRIC_MONITOR_WORKSPACES?.trim() || process.env.FABRIC_IDENTITY !== 'entra') {
    throw new Error(
      'Set FABRIC_IDENTITY=entra and FABRIC_MONITOR_WORKSPACES to explicitly authorize workspace discovery.'
    );
  }
  const worker = new SyncService(new CosmosDbService(), new FabricApiService());
  await worker.reconcile();
  if (worker.deferred)
    throw new Error(
      'Some scopes were deferred by Fabric. Run sync:once again to resume from the saved checkpoint.'
    );
}
void main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : 'Sync failed');
    process.exitCode = 1;
  })
  .finally(disposeCosmos);
