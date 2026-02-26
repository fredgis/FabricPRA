# Backup for PRA Zone Manager - Contributing Guide

Thank you for your interest in contributing to Backup for PRA Zone Manager!

## Development Setup

1. Fork and clone the repository
2. Install dependencies:
   ```bash
   cd Workload/Frontend && npm install
   cd ../Backend && npm install
   ```
3. Create a feature branch: `git checkout -b feature/your-feature`

## Code Standards

- **TypeScript**: All code must be TypeScript
- **Linting**: Run `npm run lint` before committing
- **Format**: Use consistent formatting (Prettier recommended)
- **Comments**: Add JSDoc comments for public APIs

## Pull Request Process

1. Ensure all tests pass
2. Update documentation if needed
3. Follow the PR template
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
