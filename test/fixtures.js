// Two small sites used by the tests and by examples/demo.js: one with planted bugs, one clean.
import http from 'node:http';

const html = (body, title = 'Acme Notes') => `<!doctype html><html><head><title>${title}</title><script>var hidden = "9,999 students";</script></head><body>${body}</body></html>`;

export const BROKEN = {
  '/': html(`<nav><a href="/pricing">Pricing</a> <a href="/compare">Compare</a> <a href="/about">About</a> <a href="/contact">Contact</a> <a href="/blog/old-post">Old post</a> <a href="/private/admin">Admin</a></nav>
    <h1>Notes that study with you</h1>
    <p>Trusted by 10,000+ students in 21 languages.</p>
    <p>We index 1.7M jobs.</p>
    <p>1 signatures collected</p>
    <a href="mailto:support@acme-nomail.test">Email support</a>`),
  '/pricing': html('<h3>Starter</h3><p>$9 per month</p><h3>Pro</h3><p>$19/month, billed annually</p>'),
  '/compare': html('<p>Acme Pro $16/month, billed annually. Rivals charge more.</p>'),
  '/about': html('<p>Over 2,500 students have signed up.</p><p>Available in 16 languages.</p><p>1,683,672 jobs indexed.</p>'),
  '/contact': html('<p>Write to hello@acme.test or contact@billing@acme.test</p>'),
  '/private/admin': html('<p>Secret: 5 students</p>'),
  '/robots.txt': 'User-agent: *\nDisallow: /private/\n',
};
export const CLEAN = {
  '/': html('<a href="/pricing">Pricing</a> <a href="/about">About</a><p>Trusted by 10,000+ students.</p><p>We index 1.7M jobs.</p>'),
  '/pricing': html('<h3>Pro</h3><p>$19/month</p>'),
  '/about': html('<p>12,400 students and 1,683,672 jobs.</p><p>Pro is $19/month.</p>'),
};

export function serve(site, { soft404 }) {
  return http.createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const body = site[path];
    if (body !== undefined) {
      res.writeHead(200, { 'content-type': path.endsWith('.txt') ? 'text/plain' : 'text/html; charset=utf-8' });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (soft404 && path !== '/blog/old-post' && path !== '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(req.method === 'HEAD' ? undefined : site['/']);
    }
    res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : html('<h1>Page not found</h1><a href="/">Back to the home page</a>', 'Not found'));
  });
}


// Stands in for DNS so the tests never touch the network: only acme.test can receive mail.
export const dnsLookup = { mx: async (d) => d === 'acme.test', a: async () => false };
