// Check 5: "email us" at an address that cannot receive email.
// The check never sends mail. It asks DNS whether the address's domain has a mail server.
// It cannot tell if one mailbox on a working domain is missing; only a real email can.

import { resolveMx, resolve4 } from 'node:dns/promises';
import { isDatedPage, isDocsPage } from '../paths.js';

const VALID = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const EXAMPLE = /(^|\.)(example\.(com|org|net)|domain\.com|email\.com|yourcompany\.com|company\.com)$/i;

const dnsLookup = {
  mx: async (domain) => { try { return (await resolveMx(domain)).filter((r) => r.exchange && r.exchange !== '.').length > 0; } catch { return false; } },
  a: async (domain) => { try { return (await resolve4(domain)).length > 0; } catch { return false; } },
};

/** @param {{url: string, emails: string[]}[]} pages */
export async function checkMail(pages, opts = {}) {
  const lookup = opts.dnsLookup ?? dnsLookup;
  const seen = new Map(); // address -> [urls]
  for (const page of pages) for (const e of page.emails) {
    // Docs use made-up addresses in their examples.
    if (EXAMPLE.test(e.split('@').pop()) && (isDocsPage(page.url) || isDatedPage(page.url))) continue;
    if (!seen.has(e)) seen.set(e, []);
    seen.get(e).push(page.url);
  }

  const findings = [];
  const domains = new Map();
  for (const [address, urls] of seen) {
    const ev = [{ value: address, url: urls[0], quote: address, alsoOn: urls.length - 1 }];
    if (!VALID.test(address)) {
      findings.push({ check: 'mail', severity: 'medium', title: `An email address on the site is not a valid address: ${address}`, note: '', evidence: ev });
      continue;
    }
    const domain = address.split('@')[1].toLowerCase();
    if (EXAMPLE.test(domain)) {
      findings.push({ check: 'mail', severity: 'low', title: `A placeholder email address is shown: ${address}`, note: '', evidence: ev });
      continue;
    }
    if (!domains.has(domain)) domains.set(domain, { addresses: [], ev });
    domains.get(domain).addresses.push(address);
  }

  for (const [domain, info] of domains) {
    if (await lookup.mx(domain)) continue;
    const hasA = await lookup.a(domain);
    findings.push({
      check: 'mail', severity: hasA ? 'medium' : 'high',
      title: hasA
        ? `The domain of ${info.addresses[0]} has no mail server record (MX)`
        : `Mail to ${info.addresses[0]} cannot be delivered: ${domain} has no mail server`,
      note: hasA ? 'Some servers still accept mail without one. Send a test email to be sure.' : 'Anything a customer sends to this address bounces.',
      evidence: info.ev,
    });
  }
  return findings;
}
