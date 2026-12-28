#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { scan, CHECKS } from '../src/index.js';
import { formatText, formatMarkdown } from '../src/report.js';

const HELP = `twoplaces: find the places where a website disagrees with itself

Usage
  twoplaces <url> [options]

Options
  --max-pages <n>     pages to read on the site (default 40)
  --max-external <n>  outside links to test (default 40)
  --only <list>       run only these checks: ${CHECKS.join(',')}
  --json              print the result as JSON
  --md <file>         also write a Markdown report to <file>
  --fail-on <level>   exit with code 1 if anything at this level or above is found: high, medium, low
  --timeout <ms>      wait this long for each page (default 15000)
  --no-color          plain output
  -h, --help          this text
  -v, --version       version number

Exit codes
  0  finished (and nothing at the --fail-on level)
  1  findings at or above the --fail-on level
  2  the site could not be read, or the options were wrong
`;

function parseArgs(argv) {
  const opts = { only: [], color: process.stdout.isTTY && !process.env.NO_COLOR };
  const rest = [...argv];
  const value = (flag) => {
    const v = rest.shift();
    if (v === undefined || v.startsWith('--')) throw new Error(`${flag} needs a value.`);
    return v;
  };
  const number = (flag) => {
    const n = Number(value(flag));
    if (!Number.isInteger(n) || n < 0) throw new Error(`${flag} needs a whole number.`);
    return n;
  };
  while (rest.length) {
    const arg = rest.shift();
    if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '-v' || arg === '--version') opts.version = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--no-color') opts.color = false;
    else if (arg === '--max-pages') opts.maxPages = number(arg);
    else if (arg === '--max-external') opts.maxExternal = number(arg);
    else if (arg === '--timeout') opts.timeoutMs = number(arg);
    else if (arg === '--only') opts.only = value(arg).split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--md') opts.md = value(arg);
    else if (arg === '--fail-on') {
      opts.failOn = value(arg);
      if (!['high', 'medium', 'low'].includes(opts.failOn)) throw new Error('--fail-on takes high, medium or low.');
    } else if (arg.startsWith('-')) throw new Error(`Unknown option ${arg}. Try --help.`);
    else if (!opts.url) opts.url = arg;
    else throw new Error(`Only one address at a time (got "${opts.url}" and "${arg}").`);
  }
  return opts;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  if (opts.version) {
    console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version);
    return 0;
  }
  if (opts.help || !opts.url) {
    console.log(HELP);
    return opts.help ? 0 : 2;
  }
  const url = /^https?:\/\//i.test(opts.url) ? opts.url : `https://${opts.url}`;
  try {
    new URL(url);
  } catch {
    console.error(`"${opts.url}" is not a web address.`);
    return 2;
  }

  let result;
  try {
    if (!opts.json && process.stderr.isTTY) process.stderr.write(`Reading ${url} …\n`);
    result = await scan(url, opts);
  } catch (err) {
    console.error(err.message);
    return 2;
  }

  console.log(opts.json ? JSON.stringify(result, null, 2) : formatText(result, { color: opts.color }));
  if (opts.md) writeFileSync(opts.md, formatMarkdown(result));

  const rank = { high: 0, medium: 1, low: 2 };
  if (opts.failOn && result.findings.some((f) => rank[f.severity] <= rank[opts.failOn])) return 1;
  return 0;
}

process.exitCode = await main();
