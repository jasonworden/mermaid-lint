<!--
Title: a Conventional Commits type and an optional scope, e.g. `fix(cli): ...`,
`feat: ...`, `docs: ...`. Pull requests are squash-merged, so the title becomes
the commit message on main; the pr-title check enforces it. See CONTRIBUTING.md.
-->

## Summary

<!-- What does this change, and why? Link the issue it closes, if any. -->

## Test plan

- [ ] `pnpm lint`, `pnpm lint:spelling`, `pnpm lint:unused` and `pnpm lint:workflows` pass
- [ ] `pnpm -r build`, `pnpm lint:mermaid`, `pnpm test` and `pnpm --filter @mermaid-lint/jest test` pass
- [ ] Added or updated tests for changed behavior
- [ ] Updated the docs (README, the package README, `docs/`, AGENTS.md) if behavior changed
- [ ] Version bumped only if this is a release (see "Versioning" in AGENTS.md)
