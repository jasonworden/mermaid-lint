<!--
Title: a Conventional Commits type and an optional scope, e.g. `fix(cli): ...`,
`feat: ...`, `docs: ...`. Pull requests are squash-merged, so the title becomes
the commit message on main; the pr-title check enforces it. See CONTRIBUTING.md.
-->

## Summary

<!-- What does this change, and why? Link the issue it closes, if any. -->

## Breaking changes

<!--
Delete this section if nothing breaks. If something does, put `!` in the title
(`feat(core)!: ...`) and say here what breaks for someone upgrading and what to
do instead: the release notes take this text as written, and the pr-title
check fails a `!` title without it.

A run that passed and now reports something by design (a new rule on by
default, a mermaid bump, a false accept closed) is not a break: no `!`. Say it
under `## Upgrade notes` instead, and the release notes take that too.
-->

## Test plan

- [ ] `pnpm lint`, `pnpm lint:spelling`, `pnpm lint:unused` and `pnpm lint:workflows` pass
- [ ] `pnpm -r build`, `pnpm lint:mermaid`, `pnpm test` and `pnpm --filter @mermaid-lint/jest test` pass
- [ ] Added or updated tests for changed behavior
- [ ] Updated the docs (README, the package README, `docs/`, AGENTS.md) if behavior changed
- [ ] Version bumped only if this is a release (see "Versioning" in AGENTS.md)
