// Check 3: a link that says a page exists, and a server that says it does not.
// Check 4: a made-up address that the server answers as if it were a real page.

import { fetchText, normalizeUrl, pool } from '../crawl.js';
import { parseHtml } from '../text.js';

const DEFAULT_404 = /Did you forget to add the page to the router|Cannot GET \/|NoSuchKey|<center>nginx|The requested URL was not found on this server|404: NOT_FOUND|Whitelabel Error Page/i;

/** @param {{url: string, links: {href: string, text: string}[]}[]} pages */
export async function checkLinks(pages, origin, opts = {}) {
  const { maxExternal = 40, concurrency = 4 } = opts;
  const crawled = new Set(pages.map((p) => p.url));
  const targets = new Map(); // url -> {internal, sources: [{url, text}]}
  for (const page of pages) {
    for (const link of page.links) {
      let url;
      try { url = normalizeUrl(link.href); } catch { continue; }
      if (crawled.has(url)) continue;
      const internal = new URL(url).origin === origin;
      if (!targets.has(url)) targets.set(url, { internal, sources: [] });
      const t = targets.get(url);
      if (t.sources.length < 3 && !t.sources.some((s) => s.url === page.url)) t.sources.push({ url: page.url, text: link.text });
    }
  }
  const internal = [...targets].filter(([, t]) => t.internal);
  const external = [...targets].filter(([, t]) => !t.internal).slice(0, maxExternal);
  const list = [...internal, ...external];

  const results = await pool(list, concurrency, async ([url]) => {
    let res = await fetchText(url, { ...opts, method: 'HEAD' });
    // Some servers refuse HEAD, so ask again with GET before calling a link dead.
    if (!res.ok) res = await fetchText(url, { ...opts, method: 'GET' });
    return res;
  });

  const findings = [];
  list.forEach(([url, target], i) => {
    const res = results[i];
    if (res.ok) return;
    const dead = res.status === 404 || res.status === 410;
    // Sites often block scripts with 401, 403 or 429. That is not a dead link, so it is not reported.
    if (!dead && !(target.internal && (res.status >= 500 || res.status === 0))) return;
    const where = target.sources[0];
    findings.push({
      check: 'links', severity: target.internal ? 'high' : 'medium',
      title: dead
        ? `${target.internal ? 'A page on this site' : 'An outside link'} is dead (${res.status}): ${url}`
        : `A page on this site did not load (${res.status || res.error}): ${url}`,
      note: target.sources.length > 1 ? `Linked from ${target.sources.length} or more pages.` : '',
      evidence: [{ value: String(res.status || res.error), url: where.url, quote: where.text ? `link: ${where.text}` : '', alsoOn: target.sources.length - 1 }],
    });
  });
  return findings;
}

/** Asks for an address that cannot exist and looks at the answer. */
export async function checkNotFound(origin, home, opts = {}) {
  const probe = `${origin}/twoplaces-check-${Math.random().toString(36).slice(2, 10)}`;
  const res = await fetchText(probe, opts);
  const findings = [];
  const shown = parseHtml(res.body, probe).blocks.join(' ');
  const evidence = [{ value: String(res.status), url: probe, quote: shown.slice(0, 140) || '(empty page)', alsoOn: 0 }];
  if (res.status >= 200 && res.status < 300) {
    const landed = normalizeUrl(res.finalUrl);
    const sameAsHome = home && (landed === normalizeUrl(home.url) || (shown.length > 0 && shown.slice(0, 400) === home.blocks.join(' ').slice(0, 400)));
    findings.push({
      check: 'notfound', severity: 'medium',
      title: sameAsHome
        ? 'A wrong address shows the home page instead of a "not found" page'
        : landed !== normalizeUrl(probe)
          ? `A wrong address is sent to ${landed} instead of a "not found" page`
          : 'A wrong address is answered as a normal page (status 200)',
      note: 'A visitor with a mistyped or old link gets no hint, and search engines keep the dead address.',
      evidence,
    });
  } else if (res.status === 404 && DEFAULT_404.test(res.body)) {
    findings.push({ check: 'notfound', severity: 'low', title: 'The "not found" page is the bare default one', note: 'It shows a server or framework message and no way back into the site.', evidence });
  }
  return findings;
}
