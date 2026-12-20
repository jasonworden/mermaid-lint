import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import {
  type Diagnostic,
  type FenceMarker,
  type MermaidSource,
  type ResolvedRules,
  effectiveRules,
  getEngineVersions,
} from '@mermaid-lint/core';
import type { SuppressionCounts } from './stats.js';

/**
 * Bump when the shape of {@link CacheFile} changes. A file with any other value
 * is discarded on load, so old caches never meet new code.
 *
 * 2: entries carry document-level findings and the counts the run summary
 * reads (block line counts, suppression directives).
 * 3: the key holds each rule's severity per mermaid major
 * (`effectiveRules`), not the resolved rules map, so a schema-2 cache that
 * hashed the map is never reused.
 * 4: the key also holds each mermaid warning code the config sets
 * (`mermaid/<CODE>`), and entries carry findings under those ids.
 * 5: a finding may carry `related` locations, which a schema-4 entry never
 * holds, so its findings would replay without them.
 * 6: a finding no longer carries `raw`, and a syntax error may carry `code`,
 * `endLine` and `endColumn`, which a schema-5 entry may lack.
 */
const SCHEMA = 6;

/**
 * One diagram's lint result, as the formatters need it. Stored before any
 * presentation choice (`--strict`, `--quiet`, `--format`) is applied, so the
 * same entry replays under every combination of them.
 */
export interface CachedBlock {
  /** 1-indexed line of the block's opening fence (or 1 for `.mmd`). */
  line: number;
  col: number;
  type: string;
  diagnostics: Diagnostic[];
  /** Body line count. */
  lines: number;
  /** Body-scope suppression directives. */
  suppressions: SuppressionCounts;
}

/**
 * One file's lint result: what the formatters print and what the run summary
 * (and `doctor`) count, but no file contents.
 */
export interface CachedFile {
  blocks: CachedBlock[];
  /** File-scope directive problems and unused file directives. */
  document: Diagnostic[];
  /** File-scope suppression directives, counted once per file. */
  fileSuppressions: SuppressionCounts;
}

interface CacheEntry extends CachedFile {
  hash: string;
}

interface CacheFile {
  schema: typeof SCHEMA;
  key: string;
  /** Keyed on the path relative to the cache file, with `/` separators. */
  files: Record<string, CacheEntry>;
}

/** JSON with object keys sorted, so equal values always hash equally. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : v,
  );
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Hash of a file's contents, compared against the stored entry. */
export function hashContent(text: string): string {
  return sha256(text);
}

/**
 * Hash of everything outside a file that decides its diagnostics: tool and
 * parser versions, resolved rules, fences. A cache written under a different
 * key is discarded whole.
 */
export function cacheKey(settings: unknown): string {
  return sha256(canonicalJson(settings));
}

/**
 * Open the `--cache` file a lint run (or `check`) reads and writes. The key
 * covers everything outside a file that decides its diagnostics; `--strict`,
 * `--quiet` and `--format` only decide how they are shown, so the cache holds
 * results from before them. `check` shares it: it caches only the lint, and
 * redoes its (cheap) layout check every run.
 */
export function openLintCache(options: {
  location: string;
  cliVersion: string;
  /** The `mermaid` the run validates with: its version is part of the key. */
  mermaid: MermaidSource;
  /** Whether the render check is on: it changes verdicts and findings. */
  render: boolean;
  rules: ResolvedRules;
  fences: readonly FenceMarker[];
}): LintCache {
  return LintCache.load(
    options.location,
    cacheKey({
      versions: {
        cli: options.cliVersion,
        ...getEngineVersions(options.mermaid),
      },
      mermaidSource: options.mermaid.from,
      render: options.render,
      node: process.versions.node,
      // Not the map itself: which rules the config named is recorded off its
      // entries, and it decides whether a rule off by default on one mermaid
      // major runs there.
      rules: effectiveRules(options.rules),
      fences: options.fences,
    }),
  );
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isOptionalString = (v: unknown) =>
  v === undefined || typeof v === 'string';

const isOptionalNumber = (v: unknown) =>
  v === undefined || typeof v === 'number';

function isDiagnostic(v: unknown): v is Diagnostic {
  return (
    isObject(v) &&
    typeof v.line === 'number' &&
    typeof v.column === 'number' &&
    typeof v.message === 'string' &&
    typeof v.ruleId === 'string' &&
    typeof v.severity === 'string' &&
    isOptionalString(v.code) &&
    isOptionalNumber(v.endLine) &&
    isOptionalNumber(v.endColumn) &&
    isOptionalString(v.suggestion) &&
    (v.fixable === undefined || typeof v.fixable === 'boolean') &&
    (v.related === undefined ||
      (Array.isArray(v.related) &&
        v.related.every(
          (r) =>
            isObject(r) &&
            typeof r.line === 'number' &&
            typeof r.column === 'number' &&
            typeof r.message === 'string',
        )))
  );
}

function isSuppressionCounts(v: unknown): v is SuppressionCounts {
  return (
    isObject(v) &&
    typeof v.total === 'number' &&
    isObject(v.byRule) &&
    Object.values(v.byRule).every((n) => typeof n === 'number')
  );
}

const isDiagnostics = (v: unknown): v is Diagnostic[] =>
  Array.isArray(v) && v.every(isDiagnostic);

function isEntry(v: unknown): v is CacheEntry {
  return (
    isObject(v) &&
    typeof v.hash === 'string' &&
    Array.isArray(v.blocks) &&
    v.blocks.every(
      (b) =>
        isObject(b) &&
        typeof b.line === 'number' &&
        typeof b.col === 'number' &&
        typeof b.type === 'string' &&
        isDiagnostics(b.diagnostics) &&
        typeof b.lines === 'number' &&
        isSuppressionCounts(b.suppressions),
    ) &&
    isDiagnostics(v.document) &&
    isSuppressionCounts(v.fileSuppressions)
  );
}

/**
 * Read a cache file, or `undefined` if it is missing, unreadable, corrupt, or
 * from another schema. A bad cache costs one uncached run, never an error.
 */
function readCacheFile(location: string): CacheFile | undefined {
  try {
    const data: unknown = JSON.parse(readFileSync(location, 'utf8'));
    if (
      isObject(data) &&
      data.schema === SCHEMA &&
      typeof data.key === 'string' &&
      isObject(data.files) &&
      Object.values(data.files).every(isEntry)
    ) {
      return data as unknown as CacheFile;
    }
  } catch {
    // Fall through: treat as no cache.
  }
  return undefined;
}

/**
 * Per-file lint results from earlier runs, for `--cache`.
 *
 * Entries are keyed on the file's path relative to the cache file, so a cache
 * restored into a checkout at another absolute path (a CI cache, say) still
 * hits.
 */
export class LintCache {
  private readonly location: string;
  private readonly key: string;
  private readonly files: Record<string, CacheEntry>;

  private constructor(
    location: string,
    key: string,
    files: Record<string, CacheEntry>,
  ) {
    this.location = location;
    this.key = key;
    this.files = files;
  }

  /** Load the cache at `location`, discarding it unless it was written under `key`. */
  static load(location: string, key: string): LintCache {
    const abs = resolve(location);
    const stored = readCacheFile(abs);
    return new LintCache(
      abs,
      key,
      stored && stored.key === key ? { ...stored.files } : {},
    );
  }

  private entryKey(file: string): string {
    return relative(dirname(this.location), resolve(file)).split(sep).join('/');
  }

  /** The stored result for `file`, if its contents still hash to `hash`. */
  get(file: string, hash: string): CachedFile | undefined {
    const entry = this.files[this.entryKey(file)];
    if (entry?.hash !== hash) return undefined;
    const { blocks, document, fileSuppressions } = entry;
    return { blocks, document, fileSuppressions };
  }

  set(file: string, hash: string, result: CachedFile): void {
    this.files[this.entryKey(file)] = { hash, ...result };
  }

  /**
   * Write the cache, dropping entries whose files no longer exist. Entries for
   * files this run did not lint are kept, so a run over a subset of files
   * leaves the rest of the cache intact.
   *
   * Written to a temporary file beside the target and renamed over it, so an
   * interrupted run leaves the old cache or the new one, never half of either.
   * Throws if the cache cannot be written.
   */
  save(): void {
    const base = dirname(this.location);
    const files: Record<string, CacheEntry> = {};
    for (const [key, entry] of Object.entries(this.files)) {
      if (existsSync(resolve(base, key))) files[key] = entry;
    }
    const data: CacheFile = { schema: SCHEMA, key: this.key, files };
    const tmp = `${this.location}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify(data), 'utf8');
      renameSync(tmp, this.location);
    } catch (err) {
      rmSync(tmp, { force: true });
      throw err;
    }
  }
}
