import docsText from '../dist/docs.txt';
import indexJson from '../dist/index.txt';
import postings from '../dist/postings.bin';
import type { Docs, IndexData } from './docs.ts';
import { createHandler } from './handler.ts';
import { answer } from './server.ts';

const docs: Docs = {
  ...(JSON.parse(indexJson) as IndexData),
  postings: new Uint16Array(postings),
  text: docsText,
};

// Do the slow first runs at startup, where the limit is a second of CPU time;
// a request on the Workers Free plan gets 10 ms, and V8, on Cloudflare, took
// up to 20 ms to optimize the search part way through one.
const WARM_UP = [
  { method: 'initialize', params: { protocolVersion: '2025-11-25' } },
  { method: 'tools/list' },
  ...['configure eslint', 'no-self-loop', 'ignore a rule', 'flowch'].map(
    (query) => call('search_docs', { query }),
  ),
  call('get_page', { path: '/docs/configuration.md' }),
].map((request) => JSON.stringify({ jsonrpc: '2.0', id: 1, ...request }));
for (let i = 0; i < 350; i++) {
  const body = WARM_UP[i % WARM_UP.length] as string;
  JSON.stringify(answer(docs, body, () => null).message);
}

function call(name: string, args: Record<string, string>) {
  return { method: 'tools/call', params: { name, arguments: args } };
}

export default { fetch: createHandler(docs) };
