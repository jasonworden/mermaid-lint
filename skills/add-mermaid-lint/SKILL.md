---
name: add-mermaid-lint
description: Add mermaid-lint to one repository so its Mermaid diagrams are checked in CI. Use when asked to add, set up or wire in mermaid-lint, to lint or validate Mermaid diagrams in a repo, or to stop diagrams from breaking on GitHub. Picks between a dev dependency and the GitHub Action, fixes the diagrams that fail today, and puts the check in the place that fits the repo's existing CI.
---

# Add mermaid-lint to a repository

This sets up mermaid-lint in the repository you are working in. The goal is a
check that fails when a Mermaid diagram stops parsing, added with the smallest
change that fits how the repo already works.

The reference for every command and option here is
[docs/ci-and-precommit.md](https://github.com/jasonworden/mermaid-lint/blob/main/docs/ci-and-precommit.md),
[docs/cli.md](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md) and
[docs/configuration.md](https://github.com/jasonworden/mermaid-lint/blob/main/docs/configuration.md). Read the one you need
before writing a flag you are not sure of.

## 1. See what the repo has

Run the read-only report first. It needs Node.js 22.12 or later and changes
nothing:

```bash
npx mermaid-lint doctor
```

Then look at the repo itself:

- **Package manager.** Is there a root `package.json`, and which lockfile
  (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`)?
- **CI.** Which workflow jobs run on pull requests, and does any of them
  already install the root dependencies (`npm ci`, `pnpm install`,
  `bun install`)? Is there a job that already checks docs or runs linters?
- **Pinning style.** Do the workflows pin actions to a commit SHA or to a tag?
  Are dependency versions exact or ranges?
- **Deliberately broken diagrams.** Test fixtures, tutorials that show wrong
  syntax, and prompt templates with `...` placeholders all fail on purpose.

## 2. Fix what fails today

The check has to pass on the day it is added. Lint the files you plan to
cover and fix every failure:

```bash
npx mermaid-lint
```

- Apply the mechanical fixes with `npx mermaid-lint --fix`, then fix the
  rest by hand. Each error names the line and usually the cause.
- Change syntax, never content. Quote a label, rename a node id, close a
  fence. The text a reader sees should stay the same.
- A diagram that is wrong on purpose is left as it is and excluded in step 4.
- If the same file exists in several copies, find the source and fix that
  one. Leave generated copies to the job that generates them.

## 3. Choose how the check runs

| The repo has | Use | Why |
|---|---|---|
| A root `package.json`, and a CI job that installs it | A dev dependency and a script | Locked by their lockfile, runs locally with one command, no extra install in CI |
| No Node setup, or a lockfile change is too much for this repo | [mermaid-lint-action](https://github.com/jasonworden/mermaid-lint-action) | One workflow step, inline annotations on the pull request |
| Neither fits (no CI at all) | The script alone, or a [pre-commit hook](https://github.com/jasonworden/mermaid-lint/blob/main/docs/ci-and-precommit.md#pre-commit-hook-any-language) | Still catches a broken diagram before it is pushed |

Do not add a bare `npx mermaid-lint` step when either row above fits. It pins
the CLI version at best and leaves its dependencies floating.

### Dev dependency

Install it with the repo's own package manager, so the right lockfile changes:

```bash
npm install --save-dev mermaid-lint
```

If the repo already has `@mermaid-lint/cli`, keep it: it is the same tool.

With pnpm that is `pnpm add -D`, with Yarn `yarn add -D`, with Bun
`bun add -d`. Use an exact version if the repo's other dependencies are exact.

Add a script, named and placed like the scripts around it. Next to `lint` it
is `lint:mermaid`; in a repo whose checks are `check:*`, it is
`check:mermaid`:

```json
{
  "scripts": {
    "lint": "eslint .",
    "lint:mermaid": "mermaid-lint"
  }
}
```

Leave `--quiet` off: in a CI log or a pipe the CLI prints only findings and a
one-line summary, and `--quiet` would also hide warnings.

With no arguments the CLI checks every file it supports that git tracks
(Markdown, MDX, Markdoc, `.mmd` and `.mermaid`), and skips what git ignores. Prefer that to a glob such as
`"**/*.md"`, which also matches `node_modules` once dependencies are
installed. To cover part of the repo, pass that path's glob.

### GitHub Action

```yaml
- uses: jasonworden/mermaid-lint-action@<full commit SHA> # vX.Y.Z
  with:
    files: 'docs/**/*.md'
```

Pin it the way the repo pins its other actions: a full commit SHA with the
version in a comment where they use SHAs, the `v1` tag where they use tags.
Look up the SHA for the current release; never copy one from an example.

## 4. Put the check where it belongs

Prefer one step in a job that already exists over a new workflow.

- **A job that already installs the root dependencies**: add
  `run: <package manager> run lint:mermaid` after the install, beside the
  other lint or docs steps. It costs about a second and no second install.
- **A docs or lint job with no install**: add the action as one step there.
- **Otherwise**: a small workflow of its own. Limit it with `paths:` to the
  Markdown, the config file and the workflow itself, unless it will be a
  required check. A required check that never runs blocks the merge.

Three things to hold to whichever one you pick:

- **Keep the token read-only.** A job that runs a third-party action needs
  `permissions: contents: read`, at the top of the workflow or on the job. If
  the job you are joining has none, add it to that job.
- **Do not change the Node version of a shared job** to suit this check. The
  CLI needs Node 22.12 or later; if the job's Node is older, use a job of
  its own.
- **Lint only what readers see.** When the repo keeps Markdown test
  fixtures, either pass the docs paths or ignore the fixtures in
  `.mermaidlintrc.json`:

  ```json
  {
    "ignore": ["fixtures/**", "docs/tutorial/broken-examples.md"]
  }
  ```

  For one deliberate diagram in an otherwise checked file, a
  `%% mermaid-lint-disable-next-line <rule>: <reason>` comment inside the
  diagram is enough. See
  [docs/semantic-rules.md](https://github.com/jasonworden/mermaid-lint/blob/main/docs/semantic-rules.md).

## 5. Decide how strict to be

Start with what the repo can pass today and say what you left off.

- **Syntax errors** always fail. That is the baseline and is always safe.
- **`check`** (`mermaid-lint check`) also fails on diagrams that `fmt` would
  re-indent. It is the best long-term setting, but on a repo that has never
  been formatted it means running `mermaid-lint fix` first and committing a
  layout change to every diagram. Do that only when the owner wants it;
  otherwise use plain `mermaid-lint` and mention `check` as the next step.
- **`strict`** makes warnings fail too (duplicate node ids and the like). Turn it on when the repo is clean under it, or the owner asks.

## 6. Verify, then report

Run exactly what CI will run, from a clean install where you can:

```bash
npm ci
npm run lint:mermaid
```

Then confirm these before you call it done:

- The run says how many diagrams it checked, and the number is not zero. A
  path or glob that matches nothing can pass while checking nothing.
- The repo's own checks that read workflows, lockfiles or package scripts
  still pass.
- Break one diagram on purpose, see the command fail, and undo it.

Tell the owner, in the pull request or your reply:

- which diagrams you fixed and what was wrong with each;
- how the check runs (dev dependency or action) and in which job;
- what it costs in CI: the step's time where it has run, or the local time
  and "not run in CI yet" where it has not;
- what you left out, such as ignored fixtures, `check` or `strict`.

## Not part of this

- Do not reformat every diagram, add a badge, or add an editor or pre-commit
  integration unless asked. Each is a separate change.
- Do not edit a diagram's wording, layout or direction to make it pass.
- Do not weaken an existing check, or skip the repo's hooks, to land this.
