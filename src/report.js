// Turns a scan result into something a person can read: plain text for the terminal, or Markdown.

const HEADING = {
  numbers: 'The same thing counted two ways',
  prices: 'One plan, two prices',
  links: 'Dead links',
  notfound: 'Missing pages',
  mail: 'Email addresses',
  wording: 'Slips in the text',
};
const ORDER = ['numbers', 'prices', 'links', 'notfound', 'mail', 'wording'];

function paint(on) {
  const wrap = (code) => (s) => (on ? `\x1b[${code}m${s}\x1b[0m` : s);
  return { bold: wrap(1), dim: wrap(2), red: wrap(31), yellow: wrap(33), green: wrap(32) };
}

function summary(result) {
  const count = (s) => result.findings.filter((f) => f.severity === s).length;
  const n = result.findings.length;
  return n
    ? `${n} thing${n === 1 ? '' : 's'} to check on ${result.pages} page${result.pages === 1 ? '' : 's'}: ${count('high')} high, ${count('medium')} medium, ${count('low')} low`
    : `Nothing found on ${result.pages} page${result.pages === 1 ? '' : 's'}.`;
}

export function formatText(result, { color = false } = {}) {
  const c = paint(color);
  const mark = { high: c.red('high  '), medium: c.yellow('medium'), low: c.dim('low   ') };
  const out = [c.bold(`twoplaces  ${result.origin}`), summary(result), ''];
  for (const check of ORDER) {
    const group = result.findings.filter((f) => f.check === check);
    if (!group.length) continue;
    out.push(c.bold(HEADING[check]));
    for (const f of group) {
      out.push(`  ${mark[f.severity]}  ${f.title}`);
      for (const e of f.evidence) {
        out.push(c.dim(`          ${e.url}${e.alsoOn ? `  (+${e.alsoOn} more)` : ''}`));
        if (e.quote) out.push(c.dim(`          "${e.quote}"`));
      }
      if (f.note) out.push(`          ${f.note}`);
    }
    out.push('');
  }
  if (result.failed.length) out.push(c.dim(`${result.failed.length} page${result.failed.length === 1 ? '' : 's'} could not be read during the crawl.`), '');
  if (result.findings.length) out.push(c.dim('These are candidates. Open each one and look before you report it.'));
  return out.join('\n');
}

export function formatMarkdown(result) {
  const out = [`# twoplaces report: ${result.origin}`, '', summary(result), ''];
  for (const check of ORDER) {
    const group = result.findings.filter((f) => f.check === check);
    if (!group.length) continue;
    out.push(`## ${HEADING[check]}`, '');
    for (const f of group) {
      out.push(`- **${f.severity}**: ${f.title}`);
      for (const e of f.evidence) out.push(`  - ${e.url}${e.alsoOn ? ` (+${e.alsoOn} more)` : ''}${e.quote ? `: "${e.quote}"` : ''}`);
      if (f.note) out.push(`  - ${f.note}`);
    }
    out.push('');
  }
  if (result.findings.length) out.push('These are candidates. Open each one and look before you report it.', '');
  return out.join('\n');
}
