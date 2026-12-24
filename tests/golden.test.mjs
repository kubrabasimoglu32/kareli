import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { localDecision } from '../src/local-intent.js';
import { check } from './golden-check.mjs';
const golden = JSON.parse(readFileSync(new URL('./golden.json', import.meta.url)));
for (const c of golden.cases) {
  test(`golden: ${c.intent}`, () => {
    const run = () => localDecision({ text: c.intent, now: new Date(golden.now) });
    assert.deepEqual(check(run(), c.expect), []);
    assert.deepEqual(run(), run(), 'aynı girdi aynı çıktıyı vermeli');
  });
}
