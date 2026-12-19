# How FabricPRA v0.3 works

```mermaid
flowchart LR
    U[Fabric item editor] -->|SDK| P[Plan definition]
    U -->|Delegated REST| N[Fabric notebook]
    U -->|UTC rules| S[Fabric scheduler]
    S --> N
    O[OneLake source] -->|Read| N
    N -->|Snapshot and manifest| A[ADLS Gen2]
    N -->|Job ID and receipt| U
    A -->|Read and verify| R[Restore notebook]
    R -->|New objects only| T[Isolated lakehouse]
```

The `FERemote` workload hosts a static React application. Fabric owns authentication, item storage and scheduling. Only the notebook moves backup data. The browser can read directory metadata, manifests and execution receipts. The [v0.1 API and its diagrams](https://github.com/fredgis/FabricPRA/tree/v0.1) describe a different deployment. The development API in `Workload/Backend` is not part of the runtime.

## Plan and job identity

`fabricpra.json` is one UTF-8 inline part of the Fabric item definition. A save checks the plan revision, preserves unrelated parts and reads the result back. This detects ordinary editing conflicts, not every simultaneous write. Use a single editor for operational changes.

The item, workspace, normalized selection and generator version determine the notebook name. The client never picks a notebook by prefix. It checks existing code before manual submission or enabling a trigger. Changing a plan does not retarget previous deployments or their schedules. Review old rules when you change a selection.

Creating a notebook may return an operation ID. Running it returns a separate job instance. FabricPRA saves a pending request before submitting a job and never automatically repeats an ambiguous write. The request locks execution, not deployment. Reopening or refreshing the editor matches the exact notebook and job IDs. A confirmed terminal job releases the lock even when its backup is unverified. A read does not rewrite the plan; the next save persists the reconciled state. The history includes up to 100 jobs and retains the tracked instance if present. A lost response can require operator reconciliation.

## Evidence

Each run writes to `<folder>/fabricpra/<plan-id>/<point-id>/` in the selected container. For new deployments the notebook preserves the original `Files/` and `Tables/` paths. If a selection spans lakehouses, the next directory is the lakehouse name, or its stable ID if names are ambiguous or unsuitable. `manifest.json` records each `backupPath` alongside the ordered source keys, counts, verified bytes, digests, Delta versions and outcome. The notebook reads the manifest back and returns its SHA-256 hash with the receipt. A hash is a consistency check, not a signature from an independent authority.

Deployments without a `layout` field retain the original generator and `data/<index>` paths. The verifier, simulation and restore notebook derive the expected paths from the deployment, rather than trusting an arbitrary manifest path. Neither old notebooks nor old recovery points are rewritten.

For files the notebook compares relative names, lengths and SHA-256 digests, then rechecks the source. For Delta it pins a version, materializes a new snapshot, compares schema and rows in both directions, and inventories the output. A failed check cannot yield a verified point. Delta history, table properties, shortcuts and access controls are not replicated.

When inventorying a newly restored Delta table, the notebook excludes the top-level `metadata/` directory that [OneLake virtualizes for Iceberg readers](https://learn.microsoft.com/fabric/onelake/onelake-iceberg-tables). These files can change between listing and opening them. The notebook still verifies the Delta log, Parquet data and row contents. This exception never applies to ADLS backup data or ordinary `Files/metadata/` folders.

Restore simulation verifies the stored manifest digest and checks the source and target paths. Actual recovery rechecks inventories in Spark before the first transfer. Each test uses a new ID. Files go under `Files/PRA_tests/<test-id>/`; tables use a new `pra_<test-id>_<index>` name in the default schema, if any. The notebook refuses existing destinations. A failed test can still leave new objects behind. Inspect them before cleanup.

## Operational limits

The rate uses verified copies divided by verified, partial and failed backups in the filtered list. Recovery objectives use the whole loaded history for the current configuration. RPO compares the current time to the start of the latest verified snapshot. RTO measures a verified exercise of that same point, including Fabric job time. Missing evidence is not a pass. Export reports for longer retention. There is no background alert service or Cosmos DB history in this release.
