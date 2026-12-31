// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import DOMPurify from 'dompurify';

export interface HelpTopic {
  id: string;
  title: string;
  /** Sanitized; links and media point to the manual and open in a new tab. */
  html: string;
}

export interface HelpPageContent {
  title: string;
  topics: HelpTopic[];
}

/**
 * Reads the topics from a page of the built user manual: one per second-level
 * heading. Returns null if the page is not a manual page, e.g. the app's own
 * index.html, which the server sends when the manual is not installed.
 */
export function parseHelpPage(pageHtml: string, pageUrl: string): HelpPageContent | null {
  // Parsed in documents of their own, so nothing loads or runs before it is sanitized.
  const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html').body;
  const article = parse(pageHtml).querySelector('article');
  if (!article) return null;
  const root = parse(DOMPurify.sanitize(article.innerHTML, { USE_PROFILES: { html: true } }));
  root.querySelectorAll('.headerlink').forEach((anchor) => anchor.remove());
  for (const [selector, attribute] of [['a[href]', 'href'], ['[src]', 'src'], ['[poster]', 'poster']]) {
    root.querySelectorAll(selector).forEach((element) => {
      element.setAttribute(attribute, new URL(element.getAttribute(attribute)!, pageUrl).href);
    });
  }
  root.querySelectorAll('a[href]').forEach((anchor) => {
    anchor.setAttribute('target', '_blank');
    anchor.setAttribute('rel', 'noopener noreferrer');
  });

  const topics = Array.from(root.querySelectorAll('h2')).map((heading) => {
    let html = '';
    for (let next = heading.nextElementSibling; next && next.tagName !== 'H2'; next = next.nextElementSibling) {
      html += next.outerHTML;
    }
    return { id: heading.id, title: heading.textContent?.trim() ?? '', html };
  });
  return { title: root.querySelector('h1')?.textContent?.trim() ?? 'Help', topics };
}
