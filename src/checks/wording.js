// Check 6: small slips a visitor can see.
// "1 signatures", "$NaN", "undefined", "{{name}}", lorem ipsum.

import { snippet } from '../text.js';
import { isDatedPage, isDocsPage } from '../paths.js';

const ONE_PLURAL = /(?<![\d.,:/$€£#-])\b1 ([a-z]{4,}s)\b(?!\s*[-–]\s*\d)/g;
const NOT_PLURAL = /(ss|us|is|ics|ous|news|series|species|lens|always|perhaps|thanks|across|whereas|towards|besides|sometimes|its|his|hers|this|was|has|does|goes|times)$/;

const LEFTOVERS = [
  [/\blorem ipsum\b/i, 'Placeholder text ("lorem ipsum") is on a live page'],
  [/\{\{\s*[\w.]+\s*\}\}/, 'A template tag was never filled in'],
  [/(?<![\w.])(\$|€|£)?NaN(%|\b)/, 'A calculation printed "NaN"'],
  [/\bundefined\b(?=\s+(undefined|items?|results?|of|\/)|\s*[%$)])|(?<=[:$(]\s?)undefined\b/, 'The word "undefined" is shown where a value should be'],
  [/\[object Object\]/, 'Raw "[object Object]" is shown where text should be'],
  [/\b(company name here|insert (text|name|date) here)\b|\[(your|insert|company|client)\s[^\]]{2,24}\]/i, 'A note to the writer was left on the page'],
  [/\b(TODO|FIXME):/, 'A note to the writer was left on the page'],
];

/** @param {{url: string, blocks: string[]}[]} pages */
export function checkWording(pages) {
  const byTitle = new Map();
  const add = (severity, title, url, quote) => {
    if (!byTitle.has(title)) byTitle.set(title, { check: 'wording', severity, title, note: '', evidence: [{ value: '', url, quote, alsoOn: 0 }], urls: new Set([url]) });
    else byTitle.get(title).urls.add(url);
  };
  for (const page of pages) {
    for (const block of page.blocks) {
      // A changelog that says it fixed "1 emails sent" is quoting an old slip, so dated pages are skipped.
      if (isDatedPage(page.url)) continue;
      ONE_PLURAL.lastIndex = 0;
      for (let m; (m = ONE_PLURAL.exec(block)); ) {
        if (NOT_PLURAL.test(m[1])) continue;
        add('low', `Singular and plural: "1 ${m[1]}"`, page.url, snippet(block, m.index, m[0].length, 40));
      }
      // Docs and posts show placeholders on purpose when they explain them.
      if (isDocsPage(page.url)) continue;
      for (const [pattern, title] of LEFTOVERS) {
        const m = pattern.exec(block);
        if (m) add('medium', title, page.url, snippet(block, m.index, m[0].length, 40));
      }
    }
  }
  return [...byTitle.values()].map(({ urls, ...f }) => {
    f.evidence[0].alsoOn = urls.size - 1;
    return f;
  });
}
