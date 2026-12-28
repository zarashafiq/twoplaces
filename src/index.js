// The whole tool in one function: crawl a site, run the checks, return the findings.

import { crawl } from './crawl.js';
import { checkNumbers } from './checks/numbers.js';
import { checkPrices } from './checks/prices.js';
import { checkLinks, checkNotFound } from './checks/links.js';
import { checkMail } from './checks/mail.js';
import { checkWording } from './checks/wording.js';

export const CHECKS = ['numbers', 'prices', 'links', 'notfound', 'mail', 'wording'];
const RANK = { high: 0, medium: 1, low: 2 };

/**
 * @param {string} url  where to start, for example "https://example.com"
 * @param {object} [opts]  maxPages, maxExternal, concurrency, timeoutMs, only (list of check names), onPage
 * @returns {Promise<{url: string, origin: string, pages: number, failed: object[], findings: object[], ms: number}>}
 */
export async function scan(url, opts = {}) {
  const started = Date.now();
  const only = new Set(opts.only?.length ? opts.only : CHECKS);
  const unknown = [...only].filter((c) => !CHECKS.includes(c));
  if (unknown.length) throw new Error(`Unknown check: ${unknown.join(', ')}. Choose from ${CHECKS.join(', ')}.`);

  const site = await crawl(url, opts);
  if (!site.pages.length) {
    const first = site.failed[0];
    throw new Error(`Could not read ${url}${first ? ` (${first.status || first.error})` : ''}.`);
  }

  const findings = [];
  if (only.has('numbers')) findings.push(...checkNumbers(site.pages));
  if (only.has('prices')) findings.push(...checkPrices(site.pages));
  if (only.has('links')) findings.push(...(await checkLinks(site.pages, site.origin, opts)));
  if (only.has('notfound')) findings.push(...(await checkNotFound(site.origin, site.pages[0], opts)));
  if (only.has('mail')) findings.push(...(await checkMail(site.pages, opts)));
  if (only.has('wording')) findings.push(...checkWording(site.pages));

  findings.sort((a, b) => RANK[a.severity] - RANK[b.severity] || CHECKS.indexOf(a.check) - CHECKS.indexOf(b.check));
  return { url, origin: site.origin, pages: site.pages.length, failed: site.failed, findings, ms: Date.now() - started };
}

export { crawl } from './crawl.js';
export { parseHtml } from './text.js';
export { extractFacts, consistent, checkNumbers } from './checks/numbers.js';
export { extractPrices, checkPrices } from './checks/prices.js';
export { formatText, formatMarkdown } from './report.js';
