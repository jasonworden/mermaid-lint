import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import micromatch from 'micromatch';
import { DIAGRAM_FILE_EXTENSIONS } from './fences.js';

/**
 * Options for {@link discoverFiles}.
 *
 * @public
 */
export interface DiscoverOptions {
  /** Directory to search from. Defaults to `'.'`. */
  root?: string;
  /** Include untracked files (walk the tree instead of `git ls-files`). */
  all?: boolean;
  /** Explicit file paths to lint; bypasses discovery and the extension filter. */
  paths?: string[];
  /** Glob patterns (micromatch) to exclude from the result. */
  ignore?: string[];
  /** Ignore `.gitignore` and walk the tree directly (implies `all`-style discovery). */
  noGitignore?: boolean;
  /**
   * Extra file extensions to include in auto-discovery, in addition to the
   * built-in markdown family. Accepts `crv`, `.crv`, or `.CRV`; normalized to a
   * lowercase dotted form. Has no effect on explicit `paths`, which are always
   * kept regardless of extension.
   */
  extensions?: string[];
  /**
   * Keep only files git reports as changed since this ref: everything that
   * differs between the working tree and the merge base of the ref and `HEAD`
   * (`git diff <ref>...` plus uncommitted changes), and untracked files that
   * `.gitignore` does not exclude. Deleted files are dropped. `'HEAD'` selects
   * just the uncommitted work — staged, unstaged and untracked.
   *
   * The filter narrows whatever the other options select — default discovery,
   * `all`, explicit `paths` — and `ignore` and `extensions` still apply. Default
   * discovery also picks up untracked files in this mode, so a new document is
   * linted before it is added. Throws {@link ChangedFilesError} when `root` is
   * not inside a git work tree, the ref does not resolve, or the ref shares no
   * history with `HEAD`; it never falls back to the unfiltered list.
   */
  changedSince?: string;
}

/**
 * Thrown by {@link discoverFiles} when `changedSince` cannot be computed.
 *
 * @public
 */
export class ChangedFilesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChangedFilesError';
  }
}

const MARKDOWN_EXTS = [
  '.md',
  '.mdx',
  '.markdown',
  // Markdoc, read as Markdown: its tags and variables are not evaluated.
  '.mdoc',
  '.markdoc',
  ...DIAGRAM_FILE_EXTENSIONS,
];

/** Trim, lowercase, ensure a leading dot, and drop empty entries. */
function normalizeExtensions(exts: string[]): string[] {
  const out: string[] = [];
  for (const raw of exts) {
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed) continue;
    out.push(trimmed.startsWith('.') ? trimmed : `.${trimmed}`);
  }
  return out;
}

function hasExt(name: string, allowed: Set<string>): boolean {
  const dot = name.lastIndexOf('.');
  return dot >= 0 && allowed.has(name.slice(dot));
}

/**
 * Discover lintable files. By default returns git-tracked markdown-family files
 * (`.md`, `.mdx`, `.markdown`, `.mdoc`, `.markdoc`, `.mmd`, `.mermaid`) under
 * `root`; `all`/`noGitignore` walk the tree instead, explicit `paths` bypass
 * discovery, and `ignore` globs prune the result.
 *
 * @param opts - Discovery options (see {@link DiscoverOptions}).
 * @returns Matching file paths.
 * @public
 */
export function discoverFiles(opts: DiscoverOptions = {}): string[] {
  const {
    root = '.',
    all = false,
    paths,
    ignore = [],
    noGitignore = false,
    extensions = [],
    changedSince,
  } = opts;

  const extraExts = normalizeExtensions(extensions);
  const allowed = new Set([...MARKDOWN_EXTS, ...extraExts]);

  // Computed before discovery so a bad repo or ref fails even when discovery
  // would have found nothing to filter.
  const changed =
    changedSince === undefined
      ? undefined
      : listChangedFiles(root, changedSince);

  let files: string[];
  // Directory the discovered paths are relative to: `git ls-files` answers
  // relative to `root`, the other modes relative to the process cwd.
  let base = process.cwd();
  if (paths && paths.length > 0) {
    // Explicit paths are always linted regardless of extension — the whitelist
    // only gates auto-discovery, never files the user named directly.
    files = paths.filter((p) => {
      if (!existsSync(p)) return false;
      try {
        return statSync(p).isFile();
      } catch {
        return false;
      }
    });
  } else {
    const walk = all || noGitignore;
    files = walk
      ? discoverAll(root, allowed)
      : discoverTracked(root, allowed, changed !== undefined);
    if (!walk) base = resolve(root);
  }

  if (changed) {
    files = files.filter((p) => {
      try {
        return changed.has(realpathSync.native(resolve(base, p)));
      } catch {
        return false;
      }
    });
  }

  if (ignore.length === 0) return files;
  return files.filter((p) => {
    const rel = isAbsolute(p) ? relative(root, p) : p;
    return !micromatch.isMatch(rel, ignore) && !micromatch.isMatch(p, ignore);
  });
}

function discoverTracked(
  root: string,
  allowed: Set<string>,
  withUntracked: boolean,
): string[] {
  const pathspecs = [...allowed].map((ext) => `*${ext}`);
  const untracked = withUntracked
    ? ['--cached', '--others', '--exclude-standard']
    : [];
  try {
    const out = execFileSync(
      'git',
      ['ls-files', '-z', ...untracked, '--', ...pathspecs],
      {
        cwd: root,
        encoding: 'utf8',
      },
    );
    return out.split('\0').filter(Boolean);
  } catch {
    return [];
  }
}

/** Run git in `cwd` and return stdout; throws if git exits non-zero. */
function git(cwd: string, args: string[]): string {
  return execFileSync('git', ['-c', 'core.quotepath=off', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/**
 * Real paths of the existing files changed since `ref` (see
 * {@link DiscoverOptions.changedSince}). Real paths, because the two sides of
 * the comparison reach the same file by different routes: git reports the
 * top level with symlinks resolved (macOS `/var` is `/private/var`) and, on
 * Windows, as a long name with `/` separators, while the cwd and tmpdir may be
 * a symlink or an 8.3 short name.
 */
function listChangedFiles(root: string, ref: string): Set<string> {
  let top: string;
  try {
    top = git(root, ['rev-parse', '--show-toplevel']).trim();
  } catch {
    throw new ChangedFilesError(
      `not a git repository (or git is not installed): ${resolve(root)}`,
    );
  }
  // A ref starting with `-` would be read as an option by every command below.
  let commit = '';
  if (!ref.startsWith('-')) {
    try {
      commit = git(top, [
        'rev-parse',
        '--verify',
        '--quiet',
        `${ref}^{commit}`,
      ]).trim();
    } catch {
      // Left empty: reported as an unknown ref just below.
    }
  }
  if (!commit) throw new ChangedFilesError(`unknown git ref "${ref}"`);
  let mergeBase: string;
  try {
    mergeBase = git(top, ['merge-base', commit, 'HEAD']).trim();
  } catch {
    throw new ChangedFilesError(
      `no merge base between "${ref}" and HEAD (in a shallow clone, fetch more history, e.g. actions/checkout with fetch-depth: 0)`,
    );
  }
  // Paths are relative to the top level because every command runs there.
  // `-z` keeps unusual names verbatim; `--no-renames` reports a rename as a
  // delete plus an add, so the filter drops the old name and keeps the new.
  const diffed = git(top, [
    'diff',
    '--name-only',
    '-z',
    '--no-renames',
    '--diff-filter=d',
    mergeBase,
    '--',
  ]);
  const untracked = git(top, [
    'ls-files',
    '-z',
    '--others',
    '--exclude-standard',
  ]);
  const out = new Set<string>();
  for (const rel of `${diffed}\0${untracked}`.split('\0')) {
    if (!rel) continue;
    try {
      const abs = resolve(top, rel);
      if (statSync(abs).isFile()) out.add(realpathSync.native(abs));
    } catch {
      // Gone from the working tree (an uncommitted delete): nothing to lint.
    }
  }
  return out;
}

function discoverAll(root: string, allowed: Set<string>): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && hasExt(e.name, allowed))
    .map((e) => join(e.parentPath ?? e.path, e.name))
    .filter((p) => {
      // `join` yields `\` on Windows, where splitting on `/` alone returns the
      // whole path as one part and lets both directories through.
      const parts = p.split(/[/\\]/);
      return !parts.includes('node_modules') && !parts.includes('.git');
    });
}
