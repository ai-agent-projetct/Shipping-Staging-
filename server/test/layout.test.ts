import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fill, renderLayout, amountInWords, tidy } from '../src/layout.ts';

test('layout engine', () => {
  assert.equal(fill('BL {a.b} / {missing}', { a: { b: 'X1' } }), 'BL X1 / ');
  assert.equal(amountInWords(1234.5, 'USD'), 'USD One Thousand Two Hundred Thirty-Four and Fifty Cents Only');
  assert.equal(amountInWords(0), 'Zero');
  assert.equal(amountInWords(2_000_015, 'PKR'), 'PKR Two Million Fifteen Only');
  const html = renderLayout({ title: 'T', bands: [{ h: 1, items: [{ t: 'text', x: 1, y: 0, w: 5, h: 0.5, text: 'No {row.n}<b>' }], ds: 'rows' }] }, { rows: [{ n: 1 }, { n: 2 }] });
  assert.equal((html.match(/class="band"/g) ?? []).length, 2, 'data band repeats per row');
  assert.ok(html.includes('No 2&lt;b&gt;'), 'values are HTML-escaped');
  assert.ok(html.includes('left:1cm'), 'positions in cm');
  assert.equal(tidy('Street 1, , , Karachi, Pakistan, Pakistan'), 'Street 1, Karachi, Pakistan');
  assert.equal(tidy('. , . , Dubai'), 'Dubai');
});
