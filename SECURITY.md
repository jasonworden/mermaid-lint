# Security policy

## Supported versions

Only the latest release of each package (`@mermaid-lint/*` and the
`mermaid-lint-vscode` extension) and the `main` branch receive security fixes.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately
through
[GitHub private vulnerability reporting](https://github.com/jasonworden/mermaid-lint/security/advisories/new).

Include what you found, the steps to reproduce it and the package version or
commit you tested. You can expect an acknowledgement within a few days. Fixes
are released as new package versions and announced in a GitHub security
advisory.

## Scope

In scope: the published npm packages, the VS Code extension, the MCP server,
and this repository's CI and release workflows. mermaid-lint reads the
Markdown and Mermaid it is pointed at and its config file; the MCP server and
the Prettier plugin run a JavaScript config only when you opt in. A way to make
it run code or read files beyond that is a vulnerability.

Vulnerabilities in mermaid, merman or another dependency belong in that
project; report them there. If a vulnerable dependency version affects
mermaid-lint, Dependabot updates it.
