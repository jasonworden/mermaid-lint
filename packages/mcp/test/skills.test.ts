import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';
import { MAX_DIAGRAM_LENGTH, createServer } from '../src/server.js';

// The agent skills in skills/ are copied into other people's projects, where
// nothing corrects them. These tests hold what they say to the code.
const ROOT = resolve(import.meta.dirname, '../../..');
const CLI_BIN = resolve(ROOT, 'packages/cli/dist/cli.js');
const SKILLS = readdirSync(resolve(ROOT, 'skills'));

const readSkill = (name: string) =>
  readFileSync(resolve(ROOT, 'skills', name, 'SKILL.md'), 'utf8').replaceAll(
    '\r\n',
    '\n',
  );

/** The code spans of a table cell: `` `a`, `b?` `` is `['a', 'b?']`. */
const spans = (cell = '') =>
  [...cell.matchAll(/`([^`]+)`/g)].map(([, text = '']) => text);

/** The first table under a `##` heading: its body rows, split into cells. */
function table(markdown: string, heading: string): string[][] {
  const section = markdown.split(`\n## ${heading}\n`)[1]?.split('\n## ')[0];
  const rows = (section?.match(/^\|.*\|$/gm) ?? []).map((row) =>
    row
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim()),
  );
  return rows.slice(2);
}

async function registeredTools() {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([
    createServer().connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return (await client.listTools()).tools;
}

describe.each(SKILLS)('skills/%s', (name) => {
  const skill = readSkill(name);

  it('has the frontmatter the agentskills.io format asks for', () => {
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(skill)?.[1] ?? '';
    const field = (key: string) =>
      new RegExp(`^${key}: (.+)$`, 'm').exec(frontmatter)?.[1] ?? '';
    expect(field('name')).toBe(name);
    expect(field('description').length).toBeGreaterThan(0);
    expect(field('description').length).toBeLessThanOrEqual(1024);
    // `: ` inside a plain YAML value is a syntax error.
    expect(field('description')).not.toContain(': ');
  });

  it('links by absolute URL, since the folder is copied elsewhere', () => {
    const links = [...skill.matchAll(/\]\(([^)]+)\)/g)].map(([, url]) => url);
    expect(links.length).toBeGreaterThan(0);
    for (const url of links) expect(url).toMatch(/^https:\/\//);
  });

  it('uses only commands and flags the CLI has', () => {
    const help = new Map<string, string>();
    const helpFor = (command: string) => {
      const known = help.get(command);
      if (known !== undefined) return known;
      const args = command ? [command, '--help'] : ['--help'];
      const run = spawnSync(process.execPath, [CLI_BIN, ...args], {
        encoding: 'utf8',
      });
      expect(run.status, `mermaid-lint ${args.join(' ')}`).toBe(0);
      help.set(command, run.stdout);
      return run.stdout;
    };
    const commands = [
      ...skill.matchAll(/npx mermaid-lint(?![\w-])([^`\n]*)/g),
    ].map(([, args = '']) => args.trim().split(/\s+/).filter(Boolean));
    expect(commands.length).toBeGreaterThan(0);
    for (const args of commands) {
      // A bare word first is a subcommand; a path has a `.` or a `/`.
      const command = /^[a-z]+$/.test(args[0] ?? '') ? (args[0] ?? '') : '';
      if (command) {
        expect(helpFor(''), command).toMatch(
          new RegExp(`^ +mermaid-lint ${command} `, 'm'),
        );
      }
      for (const flag of args.filter((arg) => arg.startsWith('--'))) {
        expect(helpFor(command), `${command} ${flag}`).toMatch(
          new RegExp(`${flag}(?![\\w-])`),
        );
      }
    }
  });
});

describe('skills/mermaid-lint and the MCP server', () => {
  const skill = readSkill('mermaid-lint');
  const rows = table(skill, 'With the MCP server');

  it('lists every tool the server registers, and no other', async () => {
    const tools = (await registeredTools()).map((tool) => tool.name);
    expect(rows.map(([tool]) => spans(tool)[0]).sort()).toEqual(tools.sort());
    // Named in the text as well as in the table: `tidy_mermaid`.
    for (const span of spans(skill)) {
      if (/^[a-z]+_[a-z_]+$/.test(span)) expect(tools).toContain(span);
    }
  });

  it('gives each tool the inputs and results it has', async () => {
    const tools = await registeredTools();
    for (const [cell, , inputs, results] of rows) {
      const tool = tools.find(({ name }) => name === spans(cell)[0]);
      const { properties = {}, required = [] } = tool?.inputSchema ?? {};
      expect(spans(inputs).sort(), tool?.name).toEqual(
        Object.keys(properties)
          .map((key) => (required.includes(key) ? key : `${key}?`))
          .sort(),
      );
      const output = Object.keys(tool?.outputSchema?.properties ?? {});
      expect(spans(results).length, tool?.name).toBeGreaterThan(0);
      for (const result of spans(results)) expect(output).toContain(result);
    }
  });

  it("states the server's input limit", () => {
    expect(skill).toContain(
      `${MAX_DIAGRAM_LENGTH.toLocaleString('en-US')} characters`,
    );
  });
});
