import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { compareSources } from './compare-sources.mjs';
import { readPublicPage } from './public-page.mjs';

const sources = Array.from({ length: 5 }, (_, i) => ({ url: 'https://school' + i + '.edu/', label: 'School ' + i }));
const fields = ['Deadline', { name: 'Funding', terms: ['Scholarships', 'financial aid', 'funding'] }];
const basic = { sources: sources.slice(0, 2), fields };

function fixtureRead(pages) {
  return (args, options) => readPublicPage(args, {
    ...options, resolve4: async () => ['1.1.1.1'],
    request(url, opts, callback) {
      const { status = 200, type = 'text/html', body = '', headers } = pages[url.hostname];
      const response = Readable.from([Buffer.from(body)]);
      response.statusCode = status;
      response.headers = { 'content-type': type, ...headers };
      queueMicrotask(() => callback(response));
      return new EventEmitter();
    }
  });
}

test('one comparison reads five sources, keeps order and cites only usable evidence', async () => {
  const handbook = readFileSync(new URL('./fixtures/handbook.pdf', import.meta.url));
  const read = fixtureRead({
    'school0.edu': { status: 302, headers: { location: 'https://final.edu/admit?token=secret' } },
    'final.edu': { body: '<main>' + 'x'.repeat(7000) + ' Deadline 19 July. Financial aid available.</main>' },
    'school1.edu': { status: 403 },
    'school2.edu': { type: 'application/pdf', body: handbook },
    'school3.edu': { type: 'text/plain', body: 'Fees must be paid in full.' },
    'school4.edu': { status: 302, headers: { location: 'https://127.0.0.1/private' } }
  });
  const mixed = sources.map((s, i) => i === 2 ? { ...s, extract_pdf: true, page: 2 } : s);
  const output = await compareSources({ sources: mixed, fields }, { read });
  assert.equal(output.status, 'partial');
  assert.equal(output.readable, 3);
  assert.equal(output.matchedFields, 3);
  assert.equal(output.totalFields, 10);
  assert.deepEqual(output.results.map(r => r.label), sources.map(s => s.label));
  assert.deepEqual(output.results.map(r => r.status), ['readable', 'blocked', 'readable', 'readable', 'policy_blocked']);
  const [html, blocked, pdf, text, denied] = output.results;
  assert.equal(html.citation.url, 'https://final.edu/admit?token=REDACTED');
  assert.equal(html.fields[1].term, 'financial aid');
  assert.match(html.fields[0].excerpt, /19 July/);
  assert.ok(html.fields[0].start > 5000);
  assert.equal(blocked.fields, undefined);
  assert.equal(denied.citation, undefined);
  assert.equal(pdf.citation.url, 'https://school2.edu/#page=2');
  assert.equal(pdf.fields[0].status, 'not_found');
  assert.match(pdf.fields[1].excerpt, /Apply by 8 June 2027/);
  assert.equal(text.fields[1].status, 'not_found');
  assert.doesNotMatch(JSON.stringify(output), /secret|127\.0\.0\.1/);
});

test('invalid arguments are rejected before any source is read', async () => {
  let calls = 0;
  const read = async () => { calls++; };
  for (const args of [
    null, {}, { ...basic, sources: [sources[0]] }, { ...basic, sources: [...sources, sources[0]] },
    { ...basic, sources: [sources[0], { url: sources[0].url + '#copy' }] },
    { ...basic, sources: [sources[0], { ...sources[1], page: 1 }] },
    { ...basic, sources: [sources[0], { ...sources[1], extract_docx: 'false' }] },
    { ...basic, sources: [sources[0], { ...sources[1], rendered_fallback: true }] },
    { ...basic, fields: [] }, { ...basic, fields: ['Aid', ' aid '] }, { ...basic, fields: [' '] },
    { ...basic, fields: [{ name: 'Aid', terms: [] }] }, { ...basic, fields: ['a'.repeat(61)] },
    { ...basic, maxChars: 2499 }, { ...basic, maxChars: 12001 }
  ]) assert.equal((await compareSources(args, { read })).status, 'invalid_input');
  assert.equal(calls, 0);
});

test('two workers limit simultaneous reads and isolate a failed source', async () => {
  let active = 0, peak = 0, calls = 0;
  const read = async ({ url }) => {
    ++calls;
    peak = Math.max(++active, peak);
    await delay(url === sources[0].url ? 30 : 2);
    --active;
    if (url === sources[2].url) throw Error('sensitive private details');
    return { status: 'readable', excerpt: 'Deadline 21 May. Scholarships available.', citation: { url } };
  };
  const report = await compareSources({ sources, fields }, { read });
  assert.equal(peak, 2);
  assert.equal(calls, 5);
  assert.equal(report.results[2].status, 'read_error');
  assert.equal(report.matchedFields, 8);
  assert.doesNotMatch(JSON.stringify(report), /sensitive/);
  const cancelled = await compareSources({ sources, fields }, { read, signal: AbortSignal.abort() });
  assert.equal(calls, 5);
  assert.ok(cancelled.results.every(row => row.status === 'timeout'));
});

test('shared excerpt budget, Unicode offsets, literal punctuation and preferred terms', async () => {
  const text = '🔎'.repeat(70) + ' Financial aid. C++ tuition. Deadline 2028. Scholarships available. ' + '🎓'.repeat(80);
  const read = async ({ url }) => ({ status: 'readable', excerpt: text, citation: { url } });
  const report = await compareSources({ sources, fields: [...fields, 'C++', 'tuition', '2028'], maxChars: 2500 }, { read });
  assert.equal(report.status, 'complete');
  assert.equal(report.matchedFields, 25);
  assert.equal(report.results[0].fields[1].term, 'Scholarships');
  let total = 0;
  for (const item of report.results.flatMap(r => r.fields)) {
    assert.equal(item.excerpt, text.slice(item.start, item.end));
    assert.ok(item.excerpt.isWellFormed());
    assert.ok(item.excerpt.includes(item.term));
    total += item.excerpt.length;
  }
  assert.equal(report.excerptChars, total);
  assert.ok(total <= 2500);
});

test('no matches is separate from a blocked read, and long scans disclose truncation', async () => {
  const body = 'paid ' + 'x'.repeat(100_000) + ' aid';
  const read = fixtureRead({ 'school0.edu': { body }, 'school1.edu': { body } });
  const report = await compareSources({ ...basic, fields: ['aid', 'a.*d'] }, { read });
  assert.equal(report.status, 'no_matches');
  assert.equal(report.results[0].nextOffset, 100_000);
  assert.equal(report.excerptChars, 0);
  assert.equal((await readPublicPage({ url: sources[0].url, maxChars: 100_000 })).status, 'invalid_input');
});
