import type { APIRoute } from 'astro';
import text from '../site-agents.md?raw';

// How an agent should use this site. The source is src/site-agents.md: named
// AGENTS.md, an agent working in this repo would take it for its own rules.
export const prerender = true;

export const GET: APIRoute = () =>
  new Response(text, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
