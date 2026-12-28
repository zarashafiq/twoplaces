# twoplaces

Finds the places where a website disagrees with itself.

```
npx github:zarashafiq/twoplaces https://example.com
```

## Why

I sorted 255 bugs from 74 live products by type ([the write-up](https://zarashafiq.com/what-breaks/)).
The most common type was not a crash. It was the product saying two different things:
a count on the home page and another count on the about page, a price on the pricing
page and an older price on a comparison page. 57 of the 255 bugs were this, and 30 of the
58 products with bugs had at least one.

Each page passes its own test, so nothing catches it. This tool reads the whole site the
way a careful visitor would and lists where the pages do not agree.

## What it checks

| Check | What it finds | Example |
|---|---|---|
| `numbers` | The same thing counted two ways | "10,000+ students" on the home page, "over 2,500 students" on the about page |
| `prices` | One plan with two prices | Pro is $19 on the pricing page and $16 on a comparison page |
| `links` | Links to pages that are gone | A menu link that answers 404 |
| `notfound` | Missing pages that answer as real ones | A made-up address shows the home page with status 200 |
| `mail` | Addresses that cannot receive mail | `support@` on a domain with no mail server, or `a@b@site.com` |
| `wording` | Slips a visitor can see | "1 signatures", "$NaN", `{{name}}`, lorem ipsum |

## Example

`npm run demo` scans a small site with planted bugs that ships with the tests:

```
twoplaces  https://acme.example
8 things to check on 5 pages: 4 high, 3 medium, 1 low

The same thing counted two ways
  high    "student" is counted two ways: 2,500, 10,000+
          https://acme.example/about
          "Over 2,500 students have signed up."
          https://acme.example/
          "Trusted by 10,000+ students in 21 languages."

One plan, two prices
  high    Pro per month, billed yearly: $16 here, $19 on the pricing page
          https://acme.example/compare
          "Acme Pro $16/month, billed annually. Rivals charge more."
          https://acme.example/pricing
          "$19/month, billed annually"

Email addresses
  high    Mail to support@acme-nomail.test cannot be delivered: acme-nomail.test has no mail server
          https://acme.example/
          "support@acme-nomail.test"
          Anything a customer sends to this address bounces.
...
These are candidates. Open each one and look before you report it.
```

Every finding quotes the page and the sentence it came from, so you can open it and check
in a few seconds.

## Options

```
twoplaces <url> [options]

--max-pages <n>     pages to read on the site (default 40)
--max-external <n>  outside links to test (default 40)
--only <list>       run only these checks: numbers,prices,links,notfound,mail,wording
--json              print the result as JSON
--md <file>         also write a Markdown report
--fail-on <level>   exit with code 1 if anything at this level or above is found: high, medium, low
--timeout <ms>      wait this long for each page (default 15000)
```

Exit codes: `0` finished, `1` findings at the `--fail-on` level, `2` the site could not be read.

## In CI

Run it against a preview deploy and stop the release if the pages disagree:

```yaml
- run: npx github:zarashafiq/twoplaces ${{ env.PREVIEW_URL }} --fail-on high --md twoplaces.md
```

## As a library

```js
import { scan } from 'twoplaces';

const result = await scan('https://example.com', { maxPages: 20, only: ['numbers', 'prices'] });
for (const f of result.findings) console.log(f.severity, f.title);
```

## How it works

No dependencies and no browser. About 850 lines.

1. **Crawl** (`src/crawl.js`). Reads `robots.txt`, starts at the address you give and follows
   links on the same site, four pages at a time, until it has `--max-pages` pages.
2. **Read** (`src/text.js`). Cuts each page into blocks of visible text: one paragraph, list
   item, table cell or heading each. Scripts, styles and code samples are dropped.
3. **Numbers** (`src/checks/numbers.js`). Finds every "number followed by a noun" and turns it
   into a fact, for example `{ student, 10000, at least }`. Facts are grouped by noun across the
   site. A group is reported when two facts cannot both be true. "1.7M jobs" and "1,683,672 jobs"
   agree. "10,000+ students" and "12,400 students" agree. "10,000+" and "over 2,500" do not.
4. **Prices** (`src/checks/prices.js`). Finds every price that sits next to a plan name. The
   pricing page is the reference. A different price for the same plan and period anywhere else
   is reported.
5. **Links, missing pages, mail, wording** (`src/checks/`). Each is one small file.

To keep the noise down, the number check skips blog posts, changelogs and docs (an old post
saying "4,000 subscribers" is history), skips numbers next to a price (plan limits differ on
purpose), and does not compare figures that are 50 times apart.

## What it cannot do

- **It reads the HTML the server sends.** A site that builds its pages in the browser gives it
  very little to read.
- **It gives candidates.** Two figures that share a noun can be two different facts. Open the
  page before you call it a bug.
- **English only** for the number and wording checks.
- **The mail check asks DNS and sends nothing.** It finds a domain with no mail server. It
  cannot find one missing mailbox on a working domain.
- **No sign-in.** It sees what a signed-out visitor sees.

It is polite: it obeys `robots.txt`, fetches four pages at a time and identifies itself as `twoplaces`.

## Development

```
npm test        # 28 tests, no network needed
npm run demo    # scan the sample site
```

## Licence

MIT
