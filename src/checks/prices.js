// Check 2: one plan, two prices.
// The pricing page says Pro is $19 a month; a comparison page still says $16.
//
// How it works: every price that sits next to a plan name becomes a fact {plan, period, amount}.
// The page that looks like the pricing page is the reference. A price for the same plan and period
// on any other page that the reference page does not show is reported.

import { snippet } from '../text.js';
import { isPricingPage } from '../paths.js';

const PLANS = ['free', 'hobby', 'starter', 'basic', 'lite', 'personal', 'plus', 'pro', 'creator', 'premium', 'standard', 'team', 'teams', 'business', 'growth', 'scale', 'advanced', 'ultra', 'max', 'enterprise', 'agency', 'studio', 'solo', 'startup', 'essential', 'essentials', 'professional'];
const PLAN_WORD = new RegExp(`\\b(${PLANS.join('|')})\\b`, 'gi');
const PRICE = /(US\$|\$|€|£)\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d,]*\.?\d*\s?%)/g;
const PERIOD = /^\s*(?:\/|per\s+|a\s+|each\s+)?\s*(?:(?:user|seat|member|editor)\s*(?:\/|per\s+|a\s+)?\s*)?(mo|month|monthly|yr|year|yearly|annually|week|day)\b/i;

function periodOf(after) {
  const m = PERIOD.exec(after);
  if (!m) return '';
  const p = m[1].toLowerCase();
  if (p.startsWith('mo')) return 'month';
  if (p.startsWith('y') || p === 'annually') return 'year';
  return p;
}

function lastPlanIn(text) {
  let found = null;
  PLAN_WORD.lastIndex = 0;
  for (let m; (m = PLAN_WORD.exec(text)); ) found = m[1].toLowerCase();
  return found;
}

/** Reads every plan-labelled price on one page. */
export function extractPrices(blocks) {
  const facts = [];
  blocks.forEach((block, i) => {
    PRICE.lastIndex = 0;
    for (let m; (m = PRICE.exec(block)); ) {
      const amount = Number(m[2].replace(/,/g, ''));
      if (!Number.isFinite(amount) || amount === 0) continue;
      // The plan name is the nearest one before the price in this block, else a short heading just above.
      // A number between them ("Business plan: up to 500 sites for $50") means the price is for a quantity or an add-on.
      const lead = block.slice(Math.max(0, m.index - 60), m.index);
      let plan = lastPlanIn(lead);
      if (plan && /\d/.test(lead.slice(lead.toLowerCase().lastIndexOf(plan)))) continue;
      for (let back = 1; !plan && back <= 2 && i - back >= 0; back++) {
        const above = blocks[i - back];
        if (above.length <= 40) plan = lastPlanIn(above);
      }
      if (!plan || plan === 'free') continue;
      if (plan === 'teams') plan = 'team';
      const after = block.slice(m.index + m[0].length, m.index + m[0].length + 40);
      // "billed annually" often sits on its own short line under the price.
      const next = blocks[i + 1] ?? '';
      const near = block + ' ' + (next.length <= 40 && !/[$€£]\s?\d/.test(next) ? next : '');
      const billing = /billed\s+(annually|yearly)|per year|paid\s+(annually|yearly)/i.test(near) ? 'billed yearly' : '';
      facts.push({ plan, period: periodOf(after), billing, amount, raw: m[0].replace(/\s/g, ''), quote: snippet(block, m.index, m[0].length) });
    }
  });
  return facts;
}

/** @param {{url: string, blocks: string[]}[]} pages */
export function checkPrices(pages) {
  const perPage = pages.map((p) => ({ url: p.url, facts: extractPrices(p.blocks) })).filter((p) => p.facts.length);
  if (perPage.length < 2) return [];

  const named = perPage.filter((p) => isPricingPage(p.url));
  const reference = named.length ? named : [perPage.reduce((best, p) => (p.facts.length > best.facts.length ? p : best))];
  const refUrls = new Set(reference.map((p) => p.url));
  const keyOf = (f) => `${f.plan}|${f.period}|${f.billing}`;

  const refAmounts = new Map();
  for (const p of reference) for (const f of p.facts) {
    if (!refAmounts.has(keyOf(f))) refAmounts.set(keyOf(f), new Map());
    refAmounts.get(keyOf(f)).set(f.amount, { ...f, url: p.url });
  }

  const clashes = new Map();
  for (const p of perPage) {
    if (refUrls.has(p.url)) continue;
    for (const f of p.facts) {
      const known = refAmounts.get(keyOf(f));
      if (!known || known.has(f.amount)) continue;
      const id = `${keyOf(f)}|${f.amount}`;
      if (!clashes.has(id)) clashes.set(id, { fact: f, urls: [] });
      clashes.get(id).urls.push(p.url);
    }
  }

  const findings = [];
  for (const { fact, urls } of clashes.values()) {
    const known = [...refAmounts.get(keyOf(fact)).values()];
    const label = `${fact.plan[0].toUpperCase()}${fact.plan.slice(1)}${fact.period ? ' per ' + fact.period : ''}${fact.billing ? ', ' + fact.billing : ''}`;
    findings.push({
      check: 'prices', severity: named.length ? 'high' : 'medium',
      title: `${label}: ${fact.raw} here, ${known.map((k) => k.raw).join(' or ')} on the ${named.length ? 'pricing page' : 'page with the most prices'}`,
      note: urls.length > 1 ? `${urls.length} pages show ${fact.raw}.` : '',
      evidence: [
        { value: fact.raw, url: urls[0], quote: fact.quote, alsoOn: urls.length - 1 },
        ...known.slice(0, 2).map((k) => ({ value: k.raw, url: k.url, quote: k.quote, alsoOn: 0 })),
      ],
    });
  }
  return findings;
}
