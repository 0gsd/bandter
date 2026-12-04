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
 * Long unchanged stretches are collapsed to a { kind: 'skip', count } marker.
 * @returns {{ field: string, label: string, lines: { kind: 'same' | 'add' | 'del' | 'skip', text?: string, count?: number }[] }[]}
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
    out.push({ field, label, lines: collapse(lines) });
  }
  return out;
}

const CONTEXT = 3; // unchanged lines kept either side of a change

function collapse(lines) {
  const keep = lines.map(() => false);
  lines.forEach((line, i) => {
    if (line.kind === 'same') return;
    for (let j = Math.max(0, i - CONTEXT); j <= Math.min(lines.length - 1, i + CONTEXT); j += 1) keep[j] = true;
  });
  const out = [];
  let skipped = 0;
  lines.forEach((line, i) => {
    if (keep[i]) {
      if (skipped) out.push({ kind: 'skip', count: skipped });
      skipped = 0;
      out.push(line);
    } else {
      skipped += 1;
    }
  });
  if (skipped) out.push({ kind: 'skip', count: skipped });
  return out;
}
