/** Apply list columns, field labels and selection labels captured from the source app (original-views.txt). */
import { readFileSync } from 'node:fs';
import { models } from '../meta.ts';

const ALIAS: Record<string, string[]> = { 'nvocc.revenue.charge': ['nvocc.cost.charge', 'nvocc.principal.charge', 'nvocc.detention.charge'] };

export function applyOriginalViews(text = readFileSync(new URL('./original-views.txt', import.meta.url), 'utf8')) {
  let cur: string[] = [];
  const stats = { lists: 0, labels: 0, selections: 0 };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('# ')) continue;
    if (line.startsWith('#')) { const n = line.slice(1); cur = [n, ...(ALIAS[n] ?? [])].filter((m) => models[m]); continue; }
    const kind = line.slice(0, 2), body = line.slice(2);
    for (const name of cur) {
      const mo = models[name];
      if (kind === 'L:' && name === cur[0]) {
        const cols = body.split(',').map((c) => (c === 'display_name' ? mo.rec : c)).filter((c, i, a) => mo.fields[c] && a.indexOf(c) === i && c !== 'sequence' && c !== 'active');
        if (cols.length >= 2) { mo.list = cols; stats.lists++; }
      } else if (kind === 'T:') {
        for (const pair of body.split(';')) {
          const i = pair.indexOf('='), f = mo.fields[pair.slice(0, i)];
          // charge mirrors: keep partner label specific to the model (Customer/Vendor/Principal)
          if (f && !(name !== cur[0] && f.name === 'partner_id')) { f.label = pair.slice(i + 1).trim(); stats.labels++; }
        }
      } else if (kind === 'S:') {
        for (const part of body.split(';')) {
          const i = part.indexOf('='), f = mo.fields[part.slice(0, i)];
          if (!f || f.type !== 'sel') continue;
          const orig = part.slice(i + 1).split(',').map((p) => { const j = p.indexOf(':'); return [p.slice(0, j), p.slice(j + 1)] as [string, string]; });
          const labels = new Map(orig);
          f.options = [...f.options!.map(([v, l]) => [v, labels.get(v) ?? l] as [string, string]), ...orig.filter(([v]) => !f.options!.some(([k]) => k === v))];
          stats.selections++;
        }
      }
    }
  }
  return stats;
}
