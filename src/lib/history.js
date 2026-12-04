// Comparing two versions of an entry for the public history page.

import { diffLines } from 'diff';

const FIELDS = [
  ['showDate', 'Show date'],
  ['title', 'Title'],
  ['venue', 'Venue'],
  ['city', 'City'],
  ['setlist', 'Setlist'],
  ['body', 'Banter'],
];

/**
 * Line-by-line differences between an older and a newer version.
 * @returns {{ field: string, label: string, lines: { kind: 'same' | 'add' | 'del', text: string }[] }[]}
 *          only the fields that changed
 */
export function diffVersions(older, newer) {
  const out = [];
  for (const [field, label] of FIELDS) {
    const a = String(older[field] ?? '');
    const b = String(newer[field] ?? '');
    if (a === b) continue;
    const lines = [];
    for (const part of diffLines(a.endsWith('\n') || !a ? a : `${a}\n`, b.endsWith('\n') || !b ? b : `${b}\n`)) {
      const kind = part.added ? 'add' : part.removed ? 'del' : 'same';
      for (const text of part.value.replace(/\n$/, '').split('\n')) lines.push({ kind, text });
    }
    out.push({ field, label, lines });
  }
  return out;
}
