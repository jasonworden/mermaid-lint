import type { Transformer } from 'unified';

/** The part of a hast node this plugin reads: elements and their children. */
interface HastNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

/**
 * Whether `href` leaves the site: an absolute http(s) URL on another host.
 * Relative links, anchors and links back to `siteHost` stay in the tab.
 */
export function isExternal(href: string, siteHost: string): boolean {
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    return new URL(href).host !== siteHost;
  } catch {
    return false;
  }
}

/**
 * Opens every external link in the docs in a new tab: `target="_blank"`, and
 * `noopener` added to whatever `rel` the link already has. Runs on every page
 * Astro renders from Markdown or MDX, the synced docs and the API reference
 * alike. Links outside the content (the header's GitHub icon, "Edit page", the splash
 * page's hero buttons) are set where they are rendered.
 */
export function rehypeExternalLinks(options: {
  site: string;
}): Transformer<HastNode> {
  const siteHost = new URL(options.site).host;
  const visit = (node: HastNode): void => {
    const href = node.properties?.href;
    if (
      node.type === 'element' &&
      node.tagName === 'a' &&
      typeof href === 'string' &&
      isExternal(href, siteHost)
    ) {
      const props = node.properties ?? {};
      const rel = Array.isArray(props.rel)
        ? props.rel.map(String)
        : typeof props.rel === 'string'
          ? props.rel.split(/\s+/).filter(Boolean)
          : [];
      if (!rel.includes('noopener')) rel.push('noopener');
      props.target = '_blank';
      props.rel = rel;
      node.properties = props;
    }
    for (const child of node.children ?? []) visit(child);
  };
  return (tree) => {
    visit(tree);
  };
}
