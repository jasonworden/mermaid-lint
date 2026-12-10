import fg from 'fast-glob';

const FORMATS = ['text', 'json', 'sarif'] as const;
export type LintFormat = (typeof FORMATS)[number];

export function isFormat(value: unknown): value is LintFormat {
  return (FORMATS as readonly unknown[]).includes(value);
}

export interface Args {
  quiet: boolean;
  all: boolean;
  paths: string[];
  help: boolean;
  format: LintFormat | null;
  noSemantic: boolean;
  strict: boolean;
  noGitignore: boolean;
  stdin: boolean;
  include: string[];
  exclude: string[];
  ext: string[];
  error: string | null;
  fix: boolean;
  changed: boolean;
  since: string | null;
  cache: boolean;
  cacheLocation: string;
}

export function parseArgs(argv: string[], _command: 'lint'): Args {
  const args: Args = {
    quiet: false,
    all: false,
    paths: [],
    help: false,
    format: null,
    noSemantic: false,
    strict: false,
    noGitignore: false,
    stdin: false,
    include: [],
    exclude: [],
    ext: [],
    error: null,
    fix: false,
    changed: false,
    since: null,
    cache: false,
    cacheLocation: '.mermaidlintcache',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-') args.stdin = true;
    else if (a === '--quiet') args.quiet = true;
    else if (a === '--all') args.all = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--no-gitignore') args.noGitignore = true;
    else if (a === '--format') {
      const val = argv[++i];
      if (!isFormat(val)) {
        args.error = `--format must be text, json, or sarif${val ? `, got: ${val}` : ''}`;
        break;
      }
      args.format = val;
    } else if (a.startsWith('--format=')) {
      const val = a.slice('--format='.length);
      if (!isFormat(val)) {
        args.error = `--format must be text, json, or sarif, got: ${val}`;
        break;
      }
      args.format = val;
    } else if (a === '--no-semantic') args.noSemantic = true;
    else if (a === '--strict') args.strict = true;
    else if (a === '--fix') args.fix = true;
    else if (a === '--changed') args.changed = true;
    else if (a === '--since' || a.startsWith('--since=')) {
      const val = a.startsWith('--since=')
        ? a.slice('--since='.length)
        : argv[++i];
      // A ref never starts with `-`; this is the next flag, not a ref.
      if (!val || val.startsWith('-')) {
        args.error = '--since requires a git ref (e.g. --since origin/main)';
        break;
      }
      args.since = val;
    } else if (a === '--cache') args.cache = true;
    else if (a === '--cache-location' || a.startsWith('--cache-location=')) {
      const val = a.startsWith('--cache-location=')
        ? a.slice('--cache-location='.length)
        : argv[++i];
      if (!val) {
        args.error = '--cache-location requires a path argument';
        break;
      }
      args.cacheLocation = val;
    } else if (a === '--include' || a.startsWith('--include=')) {
      const val = a.startsWith('--include=')
        ? a.slice('--include='.length)
        : argv[++i];
      if (!val) {
        args.error = '--include requires a glob argument';
        break;
      }
      args.include.push(val);
    } else if (a === '--exclude' || a.startsWith('--exclude=')) {
      const val = a.startsWith('--exclude=')
        ? a.slice('--exclude='.length)
        : argv[++i];
      if (!val) {
        args.error = '--exclude requires a glob argument';
        break;
      }
      args.exclude.push(val);
    } else if (a === '--ext' || a.startsWith('--ext=')) {
      const val = a.startsWith('--ext=') ? a.slice('--ext='.length) : argv[++i];
      if (!val) {
        args.error = '--ext requires an extension argument (e.g. --ext crv)';
        break;
      }
      args.ext.push(...val.split(','));
    } else if (a.startsWith('--')) {
      args.error = `unknown flag: ${a}`;
      break;
    } else args.paths.push(a);
  }
  if (!args.error && args.changed && args.since !== null) {
    args.error =
      '--changed and --since cannot be combined (--changed is --since HEAD)';
  }
  return args;
}

export function expandGlobs(paths: string[]): string[] {
  return paths.flatMap((p) => {
    if (!/[*?{[]/.test(p)) return [p];
    // cmd and PowerShell do not expand globs, so on Windows a pattern arrives
    // with the separators the user typed — and fast-glob reads `\` as an
    // escape, never a separator, so `docs\*.md` would match nothing. Only on
    // win32: elsewhere `\` is a legal filename character and a real escape.
    const pattern = process.platform === 'win32' ? p.replaceAll('\\', '/') : p;
    try {
      return fg.sync(pattern, { dot: false, onlyFiles: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(
        `warning: glob expansion failed for "${p}": ${msg}\n`,
      );
      return [];
    }
  });
}
