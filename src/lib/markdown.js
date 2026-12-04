// Banter is written in Markdown and rendered to a small, safe subset of HTML.
// Setlists are plain text, one song per line.

import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';

const SANITIZE = {
  allowedTags: [
    'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'del', 's', 'blockquote',
    'ul', 'ol', 'li', 'a', 'code', 'pre', 'h3', 'h4', 'h5',
  ],
  allowedAttributes: { a: ['href', 'title', 'rel'], ol: ['start'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  // The page already has an <h1> (site) and <h2> (entry title).
  transformTags: {
    h1: 'h3',
    h2: 'h3',
    h6: 'h5',
    a: sanitizeHtml.simpleTransform('a', { rel: 'nofollow ugc noopener' }),
  },
  // Images and raw embeds are dropped on purpose (no hot-linking, no trackers).
  disallowedTagsMode: 'discard',
};

/** Markdown → sanitized HTML string. */
export function renderBanter(markdown) {
  const html = marked.parse(String(markdown || ''), { gfm: true, breaks: true, async: false });
  return sanitizeHtml(html, SANITIZE);
}

/** First ~N characters of the banter as plain text, for listings and feeds. */
export function excerpt(markdown, max = 240) {
  const text = sanitizeHtml(renderBanter(markdown), { allowedTags: [], allowedAttributes: {} })
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

/**
 * Parse a setlist textarea. One song per line. A line of dashes ("---") is an
 * encore break; a line ending in a colon ("Second set:") is a labelled break.
 * @returns {{ type: 'song' | 'label', text: string }[]}
 */
export function parseSetlist(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      if (/^-{3,}$/.test(line)) return { type: 'label', text: 'encore' };
      if (line.endsWith(':') && line.length > 1) return { type: 'label', text: line.slice(0, -1).trim() };
      return { type: 'song', text: line.replace(/^\d+[.)]\s+/, '') };
    });
}
