// End-to-end: two small sites served from this machine, one with planted bugs and one clean.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scan } from '../src/index.js';
import { formatText, formatMarkdown } from '../src/report.js';
import { BROKEN, CLEAN, serve, dnsLookup } from './fixtures.js';

let broken, clean, brokenUrl, cleanUrl;

before(async () => {
  broken = serve(BROKEN, { soft404: true });
  clean = serve(CLEAN, { soft404: false });
  await Promise.all([broken, clean].map((s) => new Promise((ok) => s.listen(0, '127.0.0.1', ok))));
  brokenUrl = `http://127.0.0.1:${broken.address().port}`;
  cleanUrl = `http://127.0.0.1:${clean.address().port}`;
});
after(() => { broken.close(); clean.close(); });

test('scan finds every planted bug on the broken site', async () => {
  const result = await scan(brokenUrl, { dnsLookup });
  const titles = result.findings.map((f) => `${f.check}/${f.severity}: ${f.title}`);
  const has = (re) => assert.ok(titles.some((t) => re.test(t)), `missing ${re} in\n${titles.join('\n')}`);

  has(/^numbers\/high: "student" is counted two ways: 2,500, 10,000\+/);
  has(/^numbers\/medium: "language" is counted two ways: 16, 21/);
  has(/^prices\/high: Pro per month, billed yearly: \$16 here, \$19 on the pricing page/);
  has(/^links\/high: A page on this site is dead \(404\): .*\/blog\/old-post/);
  has(/^notfound\/medium: A wrong address shows the home page/);
  has(/^mail\/high: Mail to support@acme-nomail\.test cannot be delivered/);
  has(/^mail\/medium: An email address on the site is not a valid address: contact@billing@acme\.test/);
  has(/^wording\/low: Singular and plural: "1 signatures"/);
  assert.equal(result.findings.length, 8, titles.join('\n'));
});

test('scan does not report figures that agree, hidden script text or pages robots.txt closes', async () => {
  const result = await scan(brokenUrl, { dnsLookup });
  const all = JSON.stringify(result.findings);
  assert.doesNotMatch(all, /"job"/);
  assert.doesNotMatch(all, /9,999/);
  assert.doesNotMatch(all, /private/);
  assert.equal(result.pages, 5);
});

test('scan finds nothing on the clean site', async () => {
  const result = await scan(cleanUrl, { dnsLookup });
  assert.deepEqual(result.findings, []);
  assert.equal(result.pages, 3);
  assert.match(formatText(result), /Nothing found on 3 pages\./);
});

test('--only limits the checks and unknown names are refused', async () => {
  const result = await scan(brokenUrl, { dnsLookup, only: ['prices'] });
  assert.deepEqual([...new Set(result.findings.map((f) => f.check))], ['prices']);
  await assert.rejects(scan(brokenUrl, { only: ['speling'] }), /Unknown check: speling/);
});

test('reports quote the page and the sentence for each finding', async () => {
  const result = await scan(brokenUrl, { dnsLookup, only: ['numbers'] });
  const text = formatText(result);
  assert.match(text, /The same thing counted two ways/);
  assert.match(text, /"Over 2,500 students have signed up\."/);
  assert.match(text, /\/about/);
  assert.match(formatMarkdown(result), /^- \*\*high\*\*: "student" is counted two ways/m);
});

test('an address that cannot be read is an error, not an empty report', async () => {
  await assert.rejects(scan('http://127.0.0.1:1/', { timeoutMs: 2000 }), /Could not read/);
});

const cli = fileURLToPath(new URL('../bin/twoplaces.js', import.meta.url));
function run(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], { env: { ...process.env, NO_COLOR: '1' } });
    let out = '', err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => resolve({ code, out, err }));
  });
}

test('cli: exit 1 with --fail-on when something is found, 0 when clean, 2 on bad input', async () => {
  const found = await run([brokenUrl, '--only', 'numbers,prices', '--fail-on', 'high']);
  assert.equal(found.code, 1);
  assert.match(found.out, /One plan, two prices/);

  const noGate = await run([brokenUrl, '--only', 'numbers']);
  assert.equal(noGate.code, 0);

  const ok = await run([cleanUrl, '--only', 'numbers,prices,links,notfound,wording', '--fail-on', 'low']);
  assert.equal(ok.code, 0);
  assert.match(ok.out, /Nothing found/);

  const bad = await run([cleanUrl, '--max-pages', 'lots']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /whole number/);

  const none = await run([]);
  assert.equal(none.code, 2);
});

test('cli: --json prints one JSON document', async () => {
  const { out, code } = await run([brokenUrl, '--only', 'prices', '--json']);
  assert.equal(code, 0);
  const parsed = JSON.parse(out);
  assert.equal(parsed.findings[0].check, 'prices');
  assert.equal(parsed.pages, 5);
});
