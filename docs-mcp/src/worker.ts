import docsText from '../dist/docs.txt';
import indexJson from '../dist/index.txt';
import postings from '../dist/postings.bin';
import { type Docs, type IndexData, searchDocs } from './docs.ts';
import { createHandler } from './handler.ts';
import { warmUp } from './server.ts';

const docs: Docs = {
  ...(JSON.parse(indexJson) as IndexData),
  postings: new Uint16Array(postings),
  text: docsText,
};

// Do the slow first runs at startup, where the limit is a second of CPU time;
// a request on the Workers Free plan gets 10 ms. The MCP SDK builds its
// schemas on first use, and V8, on Cloudflare, took up to 20 ms to optimize
// the search part way through a request. With this loop the slowest of 2,600
// searches took 5 ms.
const WARM_UP = ['configure eslint', 'no-self-loop', 'ignore a rule', 'flowch'];
for (let i = 0; i < 200; i++) {
  searchDocs(docs, WARM_UP[i % WARM_UP.length] as string, 8);
}
try {
  await warmUp(docs);
} catch (error) {
  // Older Workers runtimes refuse the SDK's AbortController at startup. The
  // server works without this; its first request is only slower.
  console.warn(`Not warmed up: ${error}`);
}

export default { fetch: createHandler(docs) };
