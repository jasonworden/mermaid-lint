// Registers the Node host. Imported for its side effect by `index.ts`, before
// anything that validates.
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setHost } from './host.js';
import { loadMermaid } from './mermaid-source.js';

setHost({
  loadMermaid,
  files: { exists: existsSync, dirname, resolve },
});
