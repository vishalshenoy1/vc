import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { clamp, normalizeYaw, slugify } from '../src/utils.js';

test('math helpers keep tour camera values bounded', () => {
  assert.equal(normalizeYaw(-15), 345);
  assert.equal(normalizeYaw(725), 5);
  assert.equal(clamp(120, -75, 75), 75);
  assert.equal(clamp(-90, -75, 75), -75);
});

test('application shell advertises lossless offline virtual-tour features', async () => {
  const html = await readFile('index.html', 'utf8');
  const js = await readFile('src/main.js', 'utf8');
  const css = await readFile('src/main.js', 'utf8');
  assert.match(html, /PanoForge/);
  assert.match(js, /No resizing, no recompression/);
  assert.match(js, /Export Offline HTML/);
  assert.match(js, /navigator\.xr/);
  assert.match(css, /stereo/);
  assert.equal(slugify('Luxury Condo Tour!'), 'luxury-condo-tour');
});
