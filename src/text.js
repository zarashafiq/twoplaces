// Turns an HTML page into what a visitor can read: text blocks, links and email addresses.
// No DOM library on purpose. A page is cut into "blocks" (one paragraph, list item, table cell
// or heading each) so every finding can quote the sentence it came from.

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', ndash: '–', mdash: '—',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', times: '×', copy: '©', reg: '®',
  trade: '™', euro: '€', pound: '£', dollar: '$', plus: '+', comma: ',', period: '.',
};

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, code) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const HIDDEN = /<(script|style|noscript|svg|template|head|textarea)\b[\s\S]*?<\/\1\s*>/gi;
const BLOCK_TAG = /<\/?(p|div|li|ul|ol|h[1-6]|tr|td|th|table|thead|tbody|section|article|header|footer|nav|main|aside|br|hr|button|label|summary|details|blockquote|figcaption|figure|dt|dd|dl|option|select|form|title|pre)\b[^>]*>/gi;

export function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** Cloudflare hides addresses as hex: the first byte is a key and every later byte is XORed with it. */
export function decodeCloudflareEmail(hex) {
  if (!/^([0-9a-f]{2}){2,}$/i.test(hex)) return '';
  const key = parseInt(hex.slice(0, 2), 16);
  let out = '';
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

/** @returns {{title: string, blocks: string[], links: {href: string, text: string}[], emails: string[]}} */
export function parseHtml(html, baseUrl) {
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html);
  const title = titleMatch ? stripTags(titleMatch[1]) : '';

  // Code samples are examples, not claims the site makes, so they are left out.
  let body = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(HIDDEN, ' ').replace(/<(pre|code|kbd|samp)\b[\s\S]*?<\/\1\s*>/gi, ' ');

  const links = [];
  const emails = new Set();
  const anchor = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  for (let m; (m = anchor.exec(body)); ) {
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[1]);
    if (!hrefMatch) continue;
    const raw = decodeEntities((hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '').trim());
    if (!raw || raw.startsWith('#') || /^(javascript|tel|sms|data):/i.test(raw)) continue;
    if (/^mailto:/i.test(raw)) {
      const addr = decodeURIComponent(raw.slice(7).split('?')[0]).trim();
      if (addr) emails.add(addr);
      continue;
    }
    const hidden = /\/cdn-cgi\/l\/email-protection#([0-9a-f]+)/i.exec(raw);
    if (hidden) {
      const addr = decodeCloudflareEmail(hidden[1]);
      if (addr.includes('@')) emails.add(addr);
      continue;
    }
    if (raw.includes('/cdn-cgi/')) continue; // Cloudflare's own plumbing, not a page of the site
    try {
      const url = new URL(raw, baseUrl);
      if (url.protocol === 'http:' || url.protocol === 'https:') links.push({ href: url.href, text: stripTags(m[2]).slice(0, 80) });
    } catch { /* not a usable address */ }
  }

  for (const m of body.matchAll(/data-cfemail\s*=\s*["']([0-9a-f]+)["']/gi)) {
    const addr = decodeCloudflareEmail(m[1]);
    if (addr.includes('@')) emails.add(addr);
  }
  // Cloudflare swaps a hidden address for the words "[email protected]". That is not text the owner wrote.
  body = body.replace(/\[email(&#160;|&nbsp;|\s)protected\]/gi, ' ');

  const blocks = body
    .replace(BLOCK_TAG, '\n')
    .replace(/<[^>]*>/g, ' ')
    .split('\n')
    .map((b) => decodeEntities(b).replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  // Addresses written as plain text. A second "@" is allowed here so malformed ones are caught later.
  const plain = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.@-]+\.[A-Za-z]{2,}/g;
  for (const b of blocks) for (const m of b.match(plain) ?? []) emails.add(m.replace(/[.,;:]+$/, ''));

  return { title, blocks, links, emails: [...emails] };
}

/** A short quote around `index` in `text`, for showing where a finding came from. */
export function snippet(text, index, length, pad = 60) {
  const start = Math.max(0, index - pad);
  const end = Math.min(text.length, index + length + pad);
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '');
}
