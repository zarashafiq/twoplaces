// Run:  npm run demo
// Starts a small site with planted bugs on this machine, scans it and prints the report.
import { scan, formatText } from '../src/index.js';
import { BROKEN, serve, dnsLookup } from '../test/fixtures.js';

const server = serve(BROKEN, { soft404: true });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}`;
try {
  const result = await scan(url, { dnsLookup });
  console.log(formatText(result, { color: process.stdout.isTTY }).replaceAll(url, 'https://acme.example'));
} finally {
  server.close();
}
