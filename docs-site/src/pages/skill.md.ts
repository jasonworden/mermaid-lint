import type { APIRoute } from 'astro';
import text from '../../../skills/mermaid-lint/SKILL.md?raw';

// The skill in skills/mermaid-lint/, served as it is, so the site and the
// folder people install cannot differ.
export const prerender = true;

export const GET: APIRoute = () =>
  new Response(text, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
