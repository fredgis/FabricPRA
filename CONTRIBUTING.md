# Contributing to FabricPRA

The demo uses the same React components as the embedded workload. Its data stays in memory and resets on reload. You can [try it online](https://pra.asmdb.cloud/demo) or run it from a source checkout without an Azure account. The installation ZIP contains the built site, not the frontend source.

## Run the editor

Use Node.js 22.12 or later. To contribute, fork the repository, clone your fork instead of the upstream URL below and create a branch with `git switch -c feature/your-feature`.

```powershell
git clone https://github.com/fredgis/FabricPRA.git
Set-Location FabricPRA\Workload\Frontend
npm ci
npm run dev
```

Open [the local demo](http://127.0.0.1:60006/demo). Append a query to `/demo` to reproduce a specific state:

| Query | What to check |
| --- | --- |
| `?empty` or `?readonly` | First use or a reader's view |
| `?slowDeploy` | Deployment progress while switching tabs |
| `?journalError` | A partial result even though every file matched |
| `?interrupted` | Resuming a restore from a checkpoint |
| `?view=insights` | A backup map, a table map and their exports |

## Verify a change

The full check also needs PowerShell 7, Python 3 and Chromium. Stop the dev server. From `Workload\Frontend`, run:

```powershell
npx playwright install --only-shell chromium
Set-Location ..\..
pwsh -NoProfile -File .\Verify.ps1 -Browser
```

This checks both packages, the browser scenarios and the distribution without connecting to your Fabric tenant. A notebook deployment, job request and verified copy are separate events. Cover the event you changed.

## Working with the code

- Keep source, documentation, screenshots and change descriptions in English. Use the existing text lookup for operator-facing labels. A deployment can supply a local `Workload/Frontend/src/locales/fr.local.json` with `messages` (English keys) and optional `controls` (Fabric resource keys). Local overrides are excluded from Git. English is the fallback.
- Keep operator guides in `docs/`, captures in `docs/images/` and the editable architecture, SVG and standalone viewer in `docs/diagrams/`. Update the source guides, not generated copies in `dist` or `build/out`.
- The editor uses `@fabric-msft/fabric-react` for commands, progress, badges and pagination, `@fabric-msft/theme` and `@fabric-msft/localization` for the host contract, and the matching `fabric-web` peer. Keep Fluent React for dialog focus handling, accessible form fields, tab navigation and switches, and Fluent System Icons for glyphs. These are direct consumers, not duplicate styling packages.
- Use strict TypeScript. If generated PySpark changes, keep the reader compatible with existing receipts and preserve the old generator for deployed notebooks. Bumping the website version is not a reason to change a notebook signature.
- Match the surrounding formatting and run `npm run lint` in each package you changed. Document the constraints of a public API rather than restating its signature.
- Exercise overlapping requests in the standalone demo. Check that the ribbon stays the same height, both job IDs remain accessible and the objectives update when the last backup finishes. Never submit a real notebook to test a display change.
- Use `/demo?view=insights` to test both map directions. Check the object paths against the matching notebook revision. A table export must include all its recorded occurrences without pulling in adjacent tables or raw job messages.

## Refresh the screenshots

From `Workload\Frontend`, run the following with the dev server stopped and the optional local language pack absent. The browser uses a fixed UTC clock and sample data. Do not take public screenshots from a tenant.

```powershell
npm run build
$env:PRA_CAPTURE = '1'
try { npm run test:ui -- --grep 'capture the built editor|reports the actual connection' }
finally { Remove-Item Env:PRA_CAPTURE }
```

The opening capture pauses the isolated host fixture while the plan is loading. It does not delay a real item. Inspect the PNGs, then run the root verification command again. The second build puts the new images into Help and the installation ZIP. If you add a screenshot, include it in `build/scripts/Bundle.ps1` and link to it from the relevant guide. Use the existing project banner for About. Keep the optional local language pack out of the public build as well as Git.

## Before opening a pull request

Explain what the operator did, what went wrong and how to reproduce the corrected behavior. Include screenshots for interface changes and state which checks used the demo, an isolated SDK fixture or a real tenant. Update the affected guide and request maintainer review.

Keep API keys, connection strings, tokens, private packages and tenant data out of commits and logs. Check author and committer metadata, including the merge commit. Use a public handle and a GitHub `noreply` address. A local Git setting does not set the author of a server-side merge. For private workers use managed identity where possible. Supply any necessary secrets through your approved environment or Azure Key Vault.

## Publish a release

Use a regular GitHub release for the verified `v<major>.<minor>` tag. Attach only the English installation ZIP and its SHA-256 file. Mark the newest release **Latest**. Check the public download and compare its digest with the local kit. The editor version in **About** comes from `build/versions.json`; it is independent of the catalog and notebook generator versions.
