# Contributing to FabricPRA

Thank you for your interest in contributing to Backup for PRA Zone Manager!

## Development Setup

1. Fork and clone the repository
2. Use Node.js 22.12+, PowerShell 7 and Python 3 for notebook regression tests. Start the standalone sample:
   ```powershell
   Set-Location Workload\Frontend
   npm ci
   npm run dev
   ```
3. Create a feature branch: `git switch -c feature/your-feature`.
4. Install Chromium from the frontend directory with `npx playwright install --only-shell chromium`. Run `pwsh -File .\Verify.ps1 -Browser` at the repository root. This checks both packages, the browser scenarios and the distribution without cloud access.

## Code Standards

- Keep source, documentation, screenshots and change descriptions in English. Use the existing text lookup for operator-facing labels. A deployment can supply a local `Workload/Frontend/src/locales/fr.local.json` with `messages` (English keys) and optional `controls` (Fabric resource keys). Local overrides are excluded from Git. English is the fallback.
- Keep operator guides in `docs/`, captures in `docs/images/` and the editable architecture, SVG and standalone viewer in `docs/diagrams/`. Update the source guides, not generated copies in `dist` or `build/out`.
- The editor uses `@fabric-msft/fabric-react` for commands, progress, badges and pagination, `@fabric-msft/theme` and `@fabric-msft/localization` for the host contract, and the matching `fabric-web` peer. Keep Fluent React for dialog focus handling, accessible form fields, tab navigation and switches, and Fluent System Icons for glyphs. These are direct consumers, not duplicate styling packages.
- **TypeScript**: Use strict types for client code. Keep generated PySpark and validation in sync.
- **Linting**: Run `npm run lint` before committing
- **Format**: Use consistent formatting (Prettier recommended)
- **Comments**: Add JSDoc comments for public APIs

## Pull Request Process

1. Ensure all tests pass
2. Update documentation if needed
3. Describe the workflow and remaining gaps. Use sample data only in screenshots.
4. Request review from maintainers

## Security

Never commit:
- API keys
- Passwords
- Connection strings
- Any sensitive data

Always use:
- Environment variables
- Azure Key Vault
- Managed Identity
