#!/usr/bin/env node
// Breaking changes, from pull request to release notes.
//
// A pull request that breaks something says so twice: `!` in its title
// (`feat(core)!: ...`, as Conventional Commits writes it) and a
// `## Breaking changes` section in its body, written for someone upgrading.
//
//   check   pr-title.yml runs this on every edit of a pull request. It fails
//           when the title has `!` and the body has no such text. Reads
//           PR_TITLE and PR_BODY.
//   notes   release.yml runs this before it creates the GitHub Release. It
//           prints the sections of every pull request merged since the last
//           release, as Markdown to put above the generated notes; nothing
//           when there are none. Reads REPO and TAG (and PREVIOUS_TAG, to
//           name the last release by hand), and calls `gh`.
//
// `notes` never fails a release over its notes: a `!` pull request with no
// text gets a line saying so, with its number.
// It also copies each `## Upgrade notes` section, below the breaking
// changes: what a passing run may newly report, by design. Nothing checks
// for that section; it is there when the author wrote one.
// It copies a section only when its author can push to the repository; any
// other author's stays on the pull request, and the notes point to it.

import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** The heading a pull request body puts its breaking changes under. */
export const HEADING = 'Breaking changes';

/**
 * The heading for what is not a break but an upgrade can still show: a run
 * that passed and now reports something, by design (a new rule on by
 * default, a mermaid bump, a false accept closed). Never checked.
 */
export const UPGRADE_HEADING = 'Upgrade notes';

/** Text that fills the section without describing anything. */
const EMPTY = new Set(['none', 'none.', 'n/a', 'na', 'nothing', 'nothing.']);

/**
 * Whether a Conventional Commits title marks a breaking change:
 * `type!:` or `type(scope)!:`.
 */
export function isBreakingTitle(title) {
  return /^[a-z]+(?:\([^)]*\))?!:/i.test(String(title ?? '').trim());
}

/** `text` without its HTML comments; one left open runs to the end. */
function withoutComments(text) {
  let out = '';
  let at = 0;
  for (;;) {
    const open = text.indexOf('<!--', at);
    if (open === -1) return out + text.slice(at);
    out += text.slice(at, open);
    const close = text.indexOf('-->', open + 4);
    if (close === -1) return out;
    at = close + 3;
  }
}

/** A line that closes or names an issue: `Closes #441`, `Refs #12.` */
const ISSUE_TRAILER =
  /^(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|refs?):? #\d+[.,]?$/i;

/**
 * `text` without what a description ends with when this section is its last:
 * lines that close or name an issue, and the "Generated with" line.
 */
function withoutTrailers(text) {
  const lines = text.split('\n');
  while (lines.length > 0) {
    const last = lines[lines.length - 1].trim();
    if (
      last !== '' &&
      !ISSUE_TRAILER.test(last) &&
      !last.includes('Generated with [')
    ) {
      break;
    }
    lines.pop();
  }
  return lines.join('\n');
}

/**
 * The text under a body's `## <heading>`, up to the next heading of that
 * level or above, or null when there is none worth printing: no such
 * heading, nothing under it, only an HTML comment (the template's), or
 * "None". A heading inside a code fence is not one, and the lines a
 * description ends with (`Closes #441`, "Generated with") are left out.
 */
export function extractBreaking(body, heading = HEADING) {
  const lines = String(body ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const wanted = heading.toLowerCase();
  let fence = null;
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark) {
      if (fence === null) fence = mark[0];
      else if (mark[0] === fence) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const level = /^(#{1,6})[ \t]/.exec(line)?.[1].length;
    if (level === undefined) continue;
    if (start === -1) {
      const title = line
        .slice(level)
        .replace(/[ \t#]+$/, '')
        .trim();
      if (level === 2 && title.toLowerCase() === wanted) start = i + 1;
    } else if (level <= 2) {
      end = i;
      break;
    }
  }
  if (start === -1) return null;
  const text = withoutTrailers(
    withoutComments(lines.slice(start, end).join('\n')),
  ).trim();
  return text === '' || EMPTY.has(text.toLowerCase()) ? null : text;
}

/**
 * What `check` says about one pull request: `ok`, and a message when the
 * title marks a breaking change the body does not describe.
 */
export function checkPullRequest(title, body) {
  if (!isBreakingTitle(title) || extractBreaking(body) !== null) {
    return { ok: true };
  }
  return {
    ok: false,
    message: [
      `The title marks a breaking change (\`!\`), so the description needs a "## ${HEADING}" section:`,
      'what breaks for someone upgrading, and what to do instead.',
      'The release notes take that text as written.',
      'If nothing breaks, drop the `!` from the title.',
    ].join(' '),
  };
}

/**
 * Whose description the release notes print as written: people who can push
 * to the repository. Anyone can open a pull request and edit its description,
 * after the merge too, so another author's text stays on the pull request.
 */
const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

/**
 * One block of the release notes: under `## <heading>`, that section of
 * each pull request that has one, oldest first. With `marked`, a `!` title
 * with no section gets a line saying so. `association` is GitHub's
 * `author_association`; a section whose author is not in `TRUSTED` is
 * pointed to by number: neither it nor the title is copied. Empty when no
 * pull request has anything to say.
 */
function renderSection(pullRequests, heading, marked) {
  const parts = [];
  for (const pr of pullRequests) {
    const text = extractBreaking(pr.body, heading);
    if (text === null && !(marked && isBreakingTitle(pr.title))) continue;
    const trusted = TRUSTED.has(pr.association);
    let shown = 'Not described. See the pull request.';
    if (text !== null) {
      shown = trusted ? text : 'Described in the pull request.';
    }
    // The title is the author's text too: a number alone for anyone else.
    const title = trusted
      ? `${String(pr.title).trim()} (#${pr.number})`
      : `Pull request #${pr.number}`;
    parts.push(`### ${title}\n\n${shown}`);
  }
  return parts.length === 0 ? '' : `## ${heading}\n\n${parts.join('\n\n')}\n`;
}

/**
 * What goes above the generated release notes for a list of merged pull
 * requests (`{ number, title, body, association }`): their breaking
 * changes, then their upgrade notes. Empty when there are neither.
 */
export function renderNotes(pullRequests) {
  return [
    renderSection(pullRequests, HEADING, true),
    renderSection(pullRequests, UPGRADE_HEADING, false),
  ]
    .filter(Boolean)
    .join('\n');
}

function gh(args) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

/**
 * The pull requests merged after `previous` up to `head`, oldest first, each
 * once. `run` is `gh`, replaced in tests.
 */
export function mergedPullRequests(repo, previous, head, run = gh) {
  const shas = run([
    'api',
    `repos/${repo}/compare/${previous}...${head}`,
    '--jq',
    '.commits[].sha',
  ])
    .split('\n')
    .filter(Boolean);
  const seen = new Set();
  const found = [];
  for (const sha of shas) {
    const listed = JSON.parse(
      run([
        'api',
        `repos/${repo}/commits/${sha}/pulls`,
        '--jq',
        '[.[] | select(.merged_at != null) | {number, title, body, association: .author_association}]',
      ]),
    );
    for (const pr of listed) {
      if (seen.has(pr.number)) continue;
      seen.add(pr.number);
      found.push(pr);
    }
  }
  return found;
}

function main(mode) {
  if (mode === 'check') {
    const result = checkPullRequest(process.env.PR_TITLE, process.env.PR_BODY);
    if (result.ok) {
      console.log('ok');
      return 0;
    }
    // One line: a GitHub Actions annotation ends at the first line break.
    console.error(
      `::error title=Breaking change not described::${result.message}`,
    );
    return 1;
  }
  if (mode === 'notes') {
    const repo = process.env.REPO;
    const head = process.env.TAG;
    if (!repo || !head) {
      console.error('notes needs REPO (owner/name) and TAG');
      return 2;
    }
    const previous =
      process.env.PREVIOUS_TAG ||
      gh(['api', `repos/${repo}/releases/latest`, '--jq', '.tag_name']).trim();
    process.stdout.write(renderNotes(mergedPullRequests(repo, previous, head)));
    return 0;
  }
  console.error('usage: breaking-changes.mjs <check|notes>');
  return 2;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exit(main(process.argv[2]));
}
