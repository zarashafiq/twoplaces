// Check 1: the same thing counted two ways.
// "10,000+ students" on the home page and "over 2,500 students" on the contact page.
//
// How it works: every block of text is scanned for "a number followed by a noun". Each hit becomes
// a fact {key: 'student', n: 10000, atLeast: true}. Facts are grouped by noun across the whole site
// and a group is reported when two of its facts cannot both be true.

import { snippet } from '../text.js';
import { isDatedPage, isDocsPage, isPricingPage } from '../paths.js';

// The look-behind and look-ahead keep it from reading part of a longer run of digits, such as a phone number.
const NUMBER = /(?<![\w.,$€£#/@-])(?<!\d[\u00a0\u202f ])(\d{1,3}(?:[,\u00a0\u202f ]\d{3})+|\d+(?:\.\d+)?)(?![\u00a0\u202f ]?\d)(?:(k|m|b)(?![a-z])|\s(thousand|million|billion)\b)?(\+)?/gi;
const SCALE = { k: 1e3, m: 1e6, b: 1e9, thousand: 1e3, million: 1e6, billion: 1e9 };

const STOP = new Set(['of', 'in', 'to', 'for', 'and', 'or', 'the', 'a', 'an', 'per', 'on', 'at', 'by', 'with', 'from', 'is', 'are', 'was', 'as', 'than', 'that', 'this', 'your', 'our', 'you', 'we', 'it', 'out', 'off', 'vs', 'if', 'when', 'so', 'but', 'not', 'no', 'more', 'less', 'each', 'every', 'only']);
const ADJECTIVE = new Set(['open', 'active', 'unique', 'verified', 'happy', 'new', 'different', 'total', 'free', 'other', 'public', 'real', 'live', 'paying', 'global', 'monthly', 'daily', 'weekly', 'registered', 'supported', 'leading', 'top', 'major', 'popular', 'great', 'trusted', 'satisfied', 'independent', 'full', 'complete', 'additional', 'extra', 'human', 'local', 'international', 'premium', 'professional', 'custom', 'built-in', 'pre-built', 'ready-made', 'high-quality', 'amazing', 'awesome']);
// Units and time words: "30 days" and "14 days" are usually two different facts, so they are never compared.
const UNIT = new Set(['instead', 'error', 'status', 'code', 'response', 'year', 'month', 'week', 'day', 'hour', 'minute', 'second', 'sec', 'min', 'hr', 'ms', 'time', 'px', 'pt', 'kb', 'mb', 'gb', 'tb', 'mm', 'cm', 'km', 'mi', 'mile', 'kg', 'lb', 'oz', 'percent', 'star', 'step', 'am', 'pm', 'usd', 'eur', 'gbp', 'cent', 'dollar', 'euro', 'bit', 'byte', 'fps', 'hz', 'x', 'st', 'nd', 'rd', 'th', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december']);
// A number beside a price is usually a plan limit ("1,000 subscribers for $9"), which differs by plan on purpose.
const PRICING_CONTEXT = /[$€£]|\b(per (user|seat|month|year)|\/(mo|month|yr|year)|billed (monthly|annually|yearly)|plan includes|included in|upgrade to)\b/i;
// Small numbers are compared only for things a site states once about itself.
const COVERAGE = new Set(['language', 'country', 'integration', 'template', 'source', 'model', 'currency', 'city', 'market', 'platform', 'location', 'region', 'store', 'office', 'timezone', 'marketplace', 'provider', 'network', 'exchange', 'airline', 'bank', 'carrier']);
const AT_LEAST = /\b(over|more than|at least|upwards of)\s*$/i;
const ABOUT = /(\b(nearly|almost|about|around|approximately|roughly|close to)|~)\s*$/i;
const UP_TO = /\b(up to|max(imum)?( of)?|limit(ed)? (of|to)|under|below|fewer than|less than)\s*$/i;

export function singular(word) {
  const w = word.toLowerCase();
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.endsWith('sses')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

/** Reads every "number + noun" in one block of text. */
export function extractFacts(text) {
  const facts = [];
  NUMBER.lastIndex = 0;
  for (let m; (m = NUMBER.exec(text)); ) {
    const [raw, digits, letter, word, plus] = m;
    const base = Number(digits.replace(/[,\u00a0\u202f ]/g, ''));
    if (!Number.isFinite(base)) continue;
    const scale = SCALE[(letter ?? word ?? '').toLowerCase()] ?? 1;
    const n = base * scale;
    const before = text.slice(Math.max(0, m.index - 24), m.index);
    if (UP_TO.test(before)) continue; // "up to 5 users" is a limit, not a count

    const after = text.slice(m.index + raw.length);
    const words = after.match(/^\s*((?:[A-Za-z][A-Za-z'’-]*\s+){0,3}[A-Za-z][A-Za-z'’-]*)/);
    if (!words) continue;
    let head = null;
    for (const w of words[1].split(/\s+/).slice(0, 3)) {
      const lower = w.toLowerCase();
      if (STOP.has(lower)) break;
      if (ADJECTIVE.has(lower)) continue;
      head = lower;
      break;
    }
    if (!head || head.length < 3) continue;
    if (/(ed|ing)$/.test(head)) continue; // "2 passed", "3 pending": a verb, not a thing being counted
    const key = singular(head);
    if (UNIT.has(key) || UNIT.has(head)) continue;

    const plain = scale === 1 && !plus && !/[,\u00a0\u202f ]/.test(digits);
    if (plain && Number.isInteger(n) && n >= 1900 && n <= 2100) continue; // a year
    if (n < 2) continue;

    facts.push({
      key, n, raw: raw.trim(),
      atLeast: Boolean(plus) || AT_LEAST.test(before),
      approx: ABOUT.test(before),
      rounded: scale !== 1,
      index: m.index, length: raw.length,
    });
  }
  return facts;
}

/** Can both facts be true at once? */
export function consistent(a, b) {
  if (a.n === b.n) return true;
  const [lo, hi] = a.n < b.n ? [a, b] : [b, a];
  if (a.atLeast && b.atLeast) return hi.n / lo.n < 2;
  if (lo.atLeast && !hi.atLeast) return hi.n / lo.n < 10; // "100+" and "131" agree
  if (hi.atLeast && !lo.atLeast) return (hi.n - lo.n) / hi.n <= (lo.rounded || lo.approx ? 0.1 : 0);
  const tolerance = a.approx || b.approx ? 0.1 : a.rounded || b.rounded ? 0.06 : 0;
  return (hi.n - lo.n) / hi.n <= tolerance;
}

/** @param {{url: string, blocks: string[]}[]} pages */
export function checkNumbers(pages) {
  const groups = new Map();
  for (const page of pages) {
    // Old posts and docs examples are not today's claims.
    if (isDatedPage(page.url) || isDocsPage(page.url)) continue;
    const pricingPage = isPricingPage(page.url);
    for (const block of page.blocks) {
      const pricing = pricingPage || PRICING_CONTEXT.test(block);
      for (const f of extractFacts(block)) {
        // Keep what reads like a claim: "10,000+", "over 2,500", "1.7M", or a short line such as a stat tile.
        const claim = f.atLeast || f.approx || f.rounded || block.length <= 140;
        if (!claim || (pricing && !f.atLeast)) continue;
        if (!groups.has(f.key)) groups.set(f.key, []);
        groups.get(f.key).push({ ...f, url: page.url, quote: snippet(block, f.index, f.length) });
      }
    }
  }

  const findings = [];
  for (const [key, facts] of groups) {
    const distinct = [...new Map(facts.map((f) => [f.n + (f.atLeast ? '+' : ''), f])).values()].sort((a, b) => a.n - b.n);
    if (distinct.length < 2) continue;
    let clash = false;
    // Figures 50 times apart ("10+ sites" on a plan, "15,000 sites" using a feature) are different facts
    // that happen to share a noun, so they are not compared.
    const related = (a, b) => Math.max(a.n, b.n) / Math.min(a.n, b.n) < 50;
    const clashing = new Set();
    for (let i = 0; i < distinct.length; i++) for (let j = i + 1; j < distinct.length; j++) {
      if (related(distinct[i], distinct[j]) && !consistent(distinct[i], distinct[j])) { clashing.add(distinct[i]); clashing.add(distinct[j]); clash = true; }
    }
    if (!clash) continue;
    distinct.splice(0, distinct.length, ...distinct.filter((d) => clashing.has(d)));

    const strong = distinct.some((f) => f.n >= 100 || f.atLeast || f.rounded);
    const pagesWithKey = new Set(facts.map((f) => f.url));
    if (!strong) {
      // Small numbers differ for good reasons (steps in a guide, rows in a table), so be strict.
      if (!COVERAGE.has(key) || distinct.length > 3 || pagesWithKey.size < 2) continue;
    } else if (distinct.length > 4) continue; // a series of figures, not one claim

    const lo = distinct[0], hi = distinct[distinct.length - 1];
    const gap = (hi.n - lo.n) / hi.n;
    let severity = strong ? (gap >= 0.2 ? 'high' : 'medium') : 'medium';
    let note = '';
    if (strong && gap < 0.03 && !lo.atLeast && !hi.atLeast) { severity = 'low'; note = 'The values are close. This may be a live counter read at two moments.'; }

    const evidence = distinct.map((d) => {
      const same = facts.filter((f) => f.n === d.n && f.atLeast === d.atLeast);
      return { value: d.raw, url: same[0].url, quote: same[0].quote, alsoOn: [...new Set(same.slice(1).map((f) => f.url))].filter((u) => u !== same[0].url).length };
    });
    findings.push({
      check: 'numbers', severity,
      title: `"${key}" is counted ${distinct.length === 2 ? 'two' : distinct.length} ways: ${distinct.map((d) => d.raw).join(', ')}`,
      note, evidence,
    });
  }
  const rank = { high: 0, medium: 1, low: 2 };
  return findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
