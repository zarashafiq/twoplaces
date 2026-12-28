import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml, decodeEntities, decodeCloudflareEmail } from '../src/text.js';
import { normalizeUrl, parseRobots } from '../src/crawl.js';
import { extractFacts, consistent, singular, checkNumbers } from '../src/checks/numbers.js';
import { extractPrices, checkPrices } from '../src/checks/prices.js';
import { checkWording } from '../src/checks/wording.js';
import { checkMail } from '../src/checks/mail.js';

const fact = (text) => extractFacts(text)[0];
const page = (url, ...blocks) => ({ url, blocks, links: [], emails: [] });

test('parseHtml keeps what a visitor reads and drops scripts and styles', () => {
  const p = parseHtml('<html><head><title>Acme &amp; Co</title><style>p{}</style></head><body><script>var s = "9 cats";</script><h1>Hello</h1><p>One&nbsp;two <b>three</b></p><!-- 5 dogs --></body></html>', 'https://a.test/');
  assert.equal(p.title, 'Acme & Co');
  assert.deepEqual(p.blocks, ['Hello', 'One two three']);
  assert.deepEqual(parseHtml('<p>Run it:</p><pre><code>Running 42 tests, 2 passed, total NaN</code></pre><p>Use <code>{{ name }}</code> here</p>', 'https://a.test/').blocks, ['Run it:', 'Use here']);
});

test('parseHtml resolves links and collects email addresses', () => {
  const p = parseHtml('<a href="/pricing?x=1#top">Pricing</a><a href="mailto:Help@a.test?subject=Hi">mail</a><a href="tel:123">call</a><a href="#x">skip</a><p>or write to sales@a.test.</p>', 'https://a.test/docs/');
  assert.deepEqual(p.links, [{ href: 'https://a.test/pricing?x=1#top', text: 'Pricing' }]);
  assert.deepEqual(p.emails.sort(), ['Help@a.test', 'sales@a.test']);
});

test('addresses hidden by Cloudflare are read, and its plumbing is not treated as a page', () => {
  // "hi@a.test" with key 0x42
  const hex = '42' + [...'hi@a.test'].map((c) => (c.charCodeAt(0) ^ 0x42).toString(16).padStart(2, '0')).join('');
  assert.equal(decodeCloudflareEmail(hex), 'hi@a.test');
  const p = parseHtml(`<a href="/cdn-cgi/l/email-protection#${hex}">email</a><span data-cfemail="${hex}">[email&#160;protected]</span><a href="/cdn-cgi/trace">x</a>`, 'https://a.test/');
  assert.deepEqual(p.emails, ['hi@a.test']);
  assert.deepEqual(p.links, []);
  assert.deepEqual(p.blocks, ['email x']); // the "[email protected]" stand-in is gone
});

test('decodeEntities handles names and numbers', () => {
  assert.equal(decodeEntities('5 &lt; 6 &#38; 7 &#x41; &unknown;'), '5 < 6 & 7 A &unknown;');
});

test('normalizeUrl drops fragments, tracking and trailing slashes', () => {
  assert.equal(normalizeUrl('https://a.test/x/?utm_source=n&id=2#part'), 'https://a.test/x?id=2');
  assert.equal(normalizeUrl('https://a.test/'), 'https://a.test/');
});

test('parseRobots reads the rules for every crawler', () => {
  const allowed = parseRobots('User-agent: Googlebot\nDisallow: /g\n\nUser-agent: *\nDisallow: /private/\nDisallow: /tmp*\n');
  assert.equal(allowed('/private/a'), false);
  assert.equal(allowed('/tmpfile'), false);
  assert.equal(allowed('/g'), true);
  assert.equal(allowed('/public'), true);
});

test('extractFacts reads a count and its noun', () => {
  assert.deepEqual({ ...fact('Trusted by 10,000+ students worldwide'), index: 0, length: 0 }, { key: 'student', n: 10000, raw: '10,000+', atLeast: true, approx: false, rounded: false, index: 0, length: 0 });
  assert.equal(fact('3 716 843 VIGNETTES SOLD').n, 3716843);
  assert.equal(fact('3 716 843 VIGNETTES SOLD').key, 'vignette');
  assert.equal(fact('We index 1.7M jobs').n, 1700000);
  assert.equal(fact('We index 1.7M jobs').rounded, true);
  assert.equal(fact('2.8 million postings').n, 2800000);
  assert.equal(fact('100,000+ open jobs from 130+ countries').key, 'job');
  assert.equal(fact('over 2,500 students have signed up').atLeast, true);
  assert.equal(fact('about 300 companies').approx, true);
});

test('extractFacts ignores years, units, limits and prices', () => {
  for (const text of ['Founded in 2019 by two people', 'Free for 30 days', 'up to 5 users', 'Only $49 dollars', 'Version 2.4.1 released', '1 signatures', 'call 0800 123 456 now', '4.9/5 rating', '101 passed in 30s', '12 pending reviews']) {
    assert.deepEqual(extractFacts(text), [], text);
  }
});

test('singular', () => {
  assert.deepEqual(['students', 'countries', 'classes', 'status', 'jobs'].map(singular), ['student', 'country', 'class', 'status', 'job']);
});

test('consistent knows a rounded or "at least" figure from a different one', () => {
  const f = (text) => fact(text);
  assert.equal(consistent(f('1.7M jobs'), f('1,683,672 jobs')), true);
  assert.equal(consistent(f('100+ countries'), f('131 countries')), true);
  assert.equal(consistent(f('10,000+ students'), f('12,400 students')), true);
  assert.equal(consistent(f('10,000+ students'), f('over 2,500 students')), false);
  assert.equal(consistent(f('58,524 employers'), f('30.3K employers')), false);
  assert.equal(consistent(f('2,333 sites'), f('2,351 sites')), false);
  assert.equal(consistent(f('21 languages'), f('16 languages')), false);
});

test('checkNumbers reports a count that differs between pages, with both quotes', () => {
  const found = checkNumbers([
    page('https://a.test/', 'Trusted by 10,000+ students.'),
    page('https://a.test/contact', 'Over 2,500 students have signed up.'),
  ]);
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'high');
  assert.match(found[0].title, /"student" is counted two ways: 2,500, 10,000\+/);
  assert.deepEqual(found[0].evidence.map((e) => e.url), ['https://a.test/contact', 'https://a.test/']);
});

test('checkNumbers stays quiet when figures agree or are plan limits', () => {
  assert.deepEqual(checkNumbers([
    page('https://a.test/', '1.7M jobs indexed', 'Join 12,400 students'),
    page('https://a.test/about', '1,683,672 jobs', '10,000+ students'),
    page('https://a.test/pricing', 'Starter plan: 3 projects', 'Pro plan: 20 projects'),
  ]), []);
});

test('checkNumbers ignores old posts, docs, plan limits and long narrative paragraphs', () => {
  const long = 'A site with 100,000 monthly visitors saves around four kilograms of carbon a year by switching, which is more than most people expect when they first hear the figure.';
  assert.deepEqual(checkNumbers([
    page('https://a.test/', '23,000 subscribers', long, 'Show 6 features both platforms support'),
    page('https://a.test/blog/2023-recap', '4,000+ subscribers', 'more than 180,000 visitors'),
    page('https://a.test/docs/limits', '50 subscribers'),
    page('https://a.test/pricing', '1,000 subscribers', '$9/month for 2,500 subscribers'),
    page('https://a.test/vs-rival', 'Show 9 features both platforms support'),
  ]), []);
});

test('checkNumbers does not compare figures that are orders of magnitude apart', () => {
  assert.deepEqual(checkNumbers([
    page('https://a.test/', '10+ sites and team members', 'More than 15,000 sites have imported their history'),
    page('https://a.test/about', 'More than 28,000 sites have alerts enabled', 'More than 2,400 teams pay us'),
  ]), []);
});

test('checkNumbers compares small numbers only for things a site states once', () => {
  const found = checkNumbers([page('https://a.test/', 'Available in 21 languages'), page('https://a.test/about', '16 languages supported')]);
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'medium');
});

test('checkNumbers marks a tiny gap as a possible live counter', () => {
  const [f] = checkNumbers([page('https://a.test/', '2,333 sites'), page('https://a.test/p', '2,351 sites')]);
  assert.equal(f.severity, 'low');
  assert.match(f.note, /live counter/);
});

test('extractPrices finds the plan beside or above a price', () => {
  const p = extractPrices(['Starter', '$9 per month', 'Pro $19/month, billed annually', 'Free $0 forever', 'Save 20% today', 'Team: €1,200.50 a year', 'Add sites to your Business plan: up to 500 sites for $50 a month']);
  assert.deepEqual(p.map((f) => [f.plan, f.period, f.billing, f.amount]), [
    ['starter', 'month', '', 9],
    ['pro', 'month', 'billed yearly', 19],
    ['team', 'year', '', 1200.5],
  ]);
});

test('checkPrices reports a price the pricing page does not show', () => {
  const found = checkPrices([
    page('https://a.test/pricing', 'Pro $19/month, billed annually', 'Pro $29/month'),
    page('https://a.test/vs-rival', 'Acme Pro $16/month, billed annually'),
    page('https://a.test/vs-other', 'Acme Pro $16/month, billed annually'),
    page('https://a.test/blog', 'Pro is still $29/month'),
  ]);
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'high');
  assert.match(found[0].title, /Pro per month, billed yearly: \$16 here, \$19 on the pricing page/);
  assert.equal(found[0].evidence[0].alsoOn, 1);
});

test('checkWording flags "1 things" and raw placeholders, not real words', () => {
  const found = checkWording([
    page('https://a.test/', '1 signatures collected', 'Total: $NaN', 'Hello {{ first_name }}', '1 class left', 'We have 11 items', 'Step 1 focus on news', '1 times a day is fine', 'Update your company name or address'),
    page('https://a.test/changelog', 'Fixed the confirmation saying "1 emails sent"'),
    page('https://a.test/docs/templates', 'Write {{ subscriber.email }} to insert the address'),
    page('https://a.test/b', '1 signatures so far'),
  ]);
  assert.deepEqual(found.map((f) => f.title).sort(), ['A calculation printed "NaN"', 'A template tag was never filled in', 'Singular and plural: "1 signatures"']);
  assert.equal(found.find((f) => f.title.includes('signatures')).evidence[0].alsoOn, 1);
});

test('checkMail reports addresses that are malformed or cannot receive mail, without sending any', async () => {
  const dnsLookup = { mx: async (d) => d === 'good.test', a: async (d) => d === 'web-only.test' };
  const found = await checkMail([
    { url: 'https://a.test/', emails: ['hi@good.test', 'support@gone.test', 'contact@name@good.test', 'info@web-only.test', 'you@example.com'] },
  ], { dnsLookup });
  assert.deepEqual(found.map((f) => [f.severity, f.evidence[0].value]).sort(), [
    ['high', 'support@gone.test'],
    ['low', 'you@example.com'],
    ['medium', 'contact@name@good.test'],
    ['medium', 'info@web-only.test'],
  ]);
});
