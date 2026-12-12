// The playground's shareable state, carried in the URL hash so a link
// reproduces what its author saw. The hash is never sent to the server.
export type Mode = 'mmd' | 'md';

export interface PlaygroundState {
  mode: Mode;
  text: string;
  /** The config pane's JSON, as typed. */
  config: string;
}

/** Bumped when the encoding changes, so old links can still be read. */
const VERSION = 1;
const PREFIX = `s${VERSION}=`;

/** Links longer than this get a warning: some apps cut long URLs. */
export const LONG_LINK = 8000;

/**
 * The most text a link may inflate to. A few kilobytes of hash can hold a
 * deflate stream of hundreds of megabytes, which would hang the tab.
 */
export const MAX_STATE_BYTES = 2 * 1024 * 1024;

function toBase64Url(bytes: Uint8Array): string {
  // In pieces: spreading a large array into one call overflows the stack.
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** `bytes` through `stream`, giving up once the output passes `limit`. */
async function pipe(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
  limit = Number.POSITIVE_INFINITY,
): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(stream)
    .getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error('too large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** The hash (without `#`) that holds `state`. */
export async function encodeState(state: PlaygroundState): Promise<string> {
  const json = JSON.stringify([state.mode, state.text, state.config]);
  const packed = await pipe(
    new TextEncoder().encode(json),
    new CompressionStream('deflate-raw'),
  );
  return PREFIX + toBase64Url(packed);
}

/**
 * The state a hash holds: `undefined` for an empty hash or one that is not a
 * playground link, `null` for one that is but cannot be read.
 */
export async function decodeState(
  hash: string,
): Promise<PlaygroundState | null | undefined> {
  const value = hash.replace(/^#/, '');
  if (!value.startsWith(PREFIX)) return /^s\d+=/.test(value) ? null : undefined;
  try {
    const bytes = await pipe(
      fromBase64Url(value.slice(PREFIX.length)),
      new DecompressionStream('deflate-raw'),
      MAX_STATE_BYTES,
    );
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(parsed)) return null;
    const [mode, text, config] = parsed;
    if (
      (mode !== 'mmd' && mode !== 'md') ||
      typeof text !== 'string' ||
      typeof config !== 'string'
    ) {
      return null;
    }
    return { mode, text, config };
  } catch {
    return null;
  }
}
