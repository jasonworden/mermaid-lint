// The types and guards for choosing a `mermaid`, with no Node imports, so the
// browser entry and config validation can use them. `mermaid-source.ts` holds
// the Node resolution and loading.

/**
 * Which `mermaid` gives the verdict: the copy core bundles (a mermaid 13), or
 * the one the linted project installs, which must be a mermaid 13.
 *
 * @public
 */
export type MermaidSetting = 'bundled' | 'project';

/**
 * Whether `value` is a {@link MermaidSetting}. For adapters whose option
 * arrives untyped from a linter's config, so they can reject a typo rather
 * than quietly validating with the bundled copy.
 *
 * @public
 */
export function isMermaidSetting(value: unknown): value is MermaidSetting {
  return value === 'bundled' || value === 'project';
}

/**
 * A {@link MermaidSetting} resolved against a directory: where a project's
 * `mermaid` is looked up from.
 *
 * @public
 */
export type MermaidSource =
  | { from: 'bundled' }
  | { from: 'project'; baseDir: string };

/**
 * Thrown when the requested `mermaid` cannot be used: it does not resolve, is
 * an unsupported major, or does not behave like mermaid.
 *
 * @public
 */
export class MermaidSourceError extends Error {
  override name = 'MermaidSourceError';
}

/** The slice of mermaid's API the validator uses. @public */
export type MermaidLike = {
  parse(text: string, opts: object): Promise<unknown>;
};

/** A loaded `mermaid` with the versions that decide whether it is trusted. @public */
export interface LoadedMermaid {
  mermaid: MermaidLike;
  version: string;
  /** The file `mermaid` was imported from. */
  entry: string;
  bundledVersion: string;
  /** Whether this is the version core bundles and is tested against. */
  matchesBundled: boolean;
  /** The release core is tested against: the bundled version. */
  testedVersion: string;
  /** The major version: 13, the only one core validates with. */
  major: number;
}

/**
 * A mermaid 13 with every diagram type and theme preloaded, ready for
 * synchronous validation.
 *
 * @public
 */
export interface Mermaid13Handle {
  readonly version: string;
  /** @internal */
  readonly mermaid: { renderSync(text: string, options?: object): unknown };
}

/** The copy core bundles. @internal */
export const BUNDLED: MermaidSource = { from: 'bundled' };
