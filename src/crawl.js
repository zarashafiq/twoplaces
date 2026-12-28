// A small, polite, same-site crawler. It reads robots.txt, starts at one address and follows
// links on the same origin until it has `maxPages` HTML pages.

import { parseHtml } from './text.js';

const SKIP_EXT = /\.(png|jpe?g|gif|webp|avif|svg|ico|pdf|zip|gz|tar|mp4|webm|mov|mp3|wav|woff2?|ttf|otf|eot|css|js|mjs|json|xml|txt|csv|dmg|exe|apk)$/i;

export function normalizeUrl(href) {
  const u = new URL(href);
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$)/i.test(k)) u.searchParams.delete(k);
  if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.slice(0, -1);
  return u.href;
}

/** Reads the "User-agent: *" group of a robots.txt and returns a function that says if a path is allowed. */
export function parseRobots(text) {
  const disallow = [];
  let applies = false;
  for (const line of text.split(/\r?\n/)) {
    const [rawKey, ...rest] = line.split('#')[0].split(':');
    const key = rawKey.trim().toLowerCase();
    const value = rest.join(':').trim();
    if (key === 'user-agent') applies = value === '*';
    else if (key === 'disallow' && applies && value) disallow.push(value);
  }
  return (pathname) => !disallow.some((rule) => pathname.startsWith(rule.replace(/\*.*$/, '')));
}

export async function fetchText(url, { timeoutMs = 15000, userAgent = 'twoplaces/0.1', fetchImpl = fetch, method = 'GET' } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { method, redirect: 'follow', signal: ctrl.signal, headers: { 'user-agent': userAgent, accept: 'text/html,*/*;q=0.8' } });
    const type = res.headers.get('content-type') ?? '';
    const body = method === 'HEAD' || !/text|html|xml|json/i.test(type) ? '' : await res.text();
    return { ok: res.ok, status: res.status, finalUrl: res.url || url, type, body };
  } catch (err) {
    return { ok: false, status: 0, finalUrl: url, type: '', body: '', error: err.name === 'AbortError' ? 'timeout' : err.message };
  } finally {
    clearTimeout(timer);
  }
}

/** Runs `worker` over `items`, at most `limit` at a time. */
export async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => { for (let i; (i = next++) < items.length; ) results[i] = await worker(items[i], i); };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

/**
 * @returns {Promise<{origin: string, pages: object[], failed: object[], skippedByRobots: number}>}
 * Each page: { url, status, title, blocks, links, emails }.
 */
export async function crawl(startUrl, opts = {}) {
  const { maxPages = 40, concurrency = 4, onPage } = opts;
  const start = normalizeUrl(startUrl);
  const origin = new URL(start).origin;

  let allowed = () => true;
  const robots = await fetchText(origin + '/robots.txt', opts);
  if (robots.ok && robots.body && !/<html/i.test(robots.body)) allowed = parseRobots(robots.body);

  const seen = new Set([start]);
  let queue = [start];
  const pages = [];
  const failed = [];
  let skippedByRobots = 0;

  while (queue.length && pages.length < maxPages) {
    const batch = queue.splice(0, Math.min(concurrency, maxPages - pages.length));
    const fetched = await pool(batch, concurrency, (url) => fetchText(url, opts));
    for (let i = 0; i < batch.length; i++) {
      const url = batch[i];
      const res = fetched[i];
      if (!res.ok || !/html/i.test(res.type)) {
        if (!res.ok) failed.push({ url, status: res.status, error: res.error });
        continue;
      }
      const page = { url, status: res.status, ...parseHtml(res.body, res.finalUrl) };
      pages.push(page);
      onPage?.(page);
      for (const link of page.links) {
        let target;
        try { target = normalizeUrl(link.href); } catch { continue; }
        const u = new URL(target);
        if (u.origin !== origin || seen.has(target) || SKIP_EXT.test(u.pathname)) continue;
        seen.add(target);
        if (allowed(u.pathname)) queue.push(target);
        else skippedByRobots++;
      }
    }
  }
  return { origin, pages, failed, skippedByRobots };
}
