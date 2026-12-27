/** A part of the page that the contents can link to. */
export interface Section {
  id: string;
  title: string;
}

export interface SectionGroup {
  title: string;
  stories: Section[];
}

export const INTRODUCTION: Section = { id: 'introduction', title: 'Introduction' };

// The page's own id for its content, which the skip link goes to.
const MAIN_ID = 'main';

/** Turns a title into an id, keeping the letters and numbers of any script, with their marks. */
export function slug(title: string): string {
  // A mark counts only after a letter or number, because an emoji can end in one too.
  const words = title
    .toLowerCase()
    .normalize('NFC')
    .match(/(?:[\p{L}\p{N}]\p{M}*)+/gu);
  const id = words?.join('-');
  if (!id) throw new Error(`The title "${title}" has no letters or numbers to make an id from.`);
  return id;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

// In one pass, so that an escaped entity such as `&amp;lt;` is decoded only once.
function decode(value: string): string {
  return value.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (entity, decimal, hex, name) => {
    if (decimal) return String.fromCodePoint(Number(decimal));
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return NAMED_ENTITIES[name] ?? entity;
  });
}

// Only the opening tags of a group and a story, with these attributes first. Looking for the
// attributes anywhere would also read sample text, and a title may hold `>`.
const openingTag =
  /<div data-sg-group="([^"]*)"|<section data-sg-story="([^"]*)" data-sg-id="([^"]*)"/g;

/** Reads the groups and stories from the rendered page, in order. */
export function readContents(html: string): SectionGroup[] {
  const groups: SectionGroup[] = [];
  const groupIds = new Set<string>();
  const ids = new Set([INTRODUCTION.id, MAIN_ID]);

  for (const [, groupTitle, storyTitle = '', storyId = ''] of html.matchAll(openingTag)) {
    if (groupTitle !== undefined) {
      const title = decode(groupTitle);
      const groupId = slug(title);
      if (groupIds.has(groupId)) {
        throw new Error(`The group "${title}" makes the id "${groupId}", which is already taken.`);
      }
      groupIds.add(groupId);
      groups.push({ title, stories: [] });
      continue;
    }

    const story = { id: decode(storyId), title: decode(storyTitle) };
    const group = groups.at(-1);
    if (!group) throw new Error(`The story "${story.title}" is not inside a group.`);
    if (ids.has(story.id)) {
      throw new Error(
        `The story "${story.title}" has the id "${story.id}", which is already taken.`,
      );
    }
    ids.add(story.id);
    group.stories.push(story);
  }

  return groups;
}
