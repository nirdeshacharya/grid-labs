#!/usr/bin/env node
/* Rebuild Grid Labs snapshots by running the analysis pages in a headless browser and saving their results.

   Usage, from the repository root:
     node analysis/rebuild.js 02 v1 v2 08 09 10 v3     (any of the names below; with no names, prints them)
     node analysis/rebuild.js dates                    (the entries that match faults to the day's wind)

   Needs Node 18+ and Playwright (npm install playwright, then npx playwright install chromium) on a machine
   that can reach SSEN's open data API. The page-by-page steps in each analysis/*-run.html still work by hand.

   Before running, fetch the weather each entry needs into analysis/cache/ (the script stops and says which):
     python3 analysis/fetch_wind.py              02, v1, v2, 08, 09, 10
     python3 analysis/fetch_forecast_gusts.py    09
     python3 analysis/fetch_orkney_wind.py       06
   Entry 08 also needs python3 analysis/worldcover_proxy.py running; this script starts it if it is not.

   Each result is written to its data/ file with an "inputs" list: every SSEN table read, its row count and a
   SHA-256 of the rows, so a snapshot records what it was built from. */
const fs = require('fs'), path = require('path'), http = require('http'), net = require('net'), { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..'), PORT = 5179, PROXY_PORT = 5181;
// name: [run page, output file, cache files it needs, minutes to allow]. Listed in the order they must run.
const JOBS = {
  '02': ['02-run.html', '02-wind.json', ['wind.json'], 20],
  v1: ['v1-run.html', 'v1-wind-curves.json', ['wind.json'], 20],
  v2: ['v2-run.html', 'v2-days.json', ['wind.json'], 20],
  '04': ['04-run.html', '04-runout.json', [], 30],
  '05': ['05-run.html', '05-lines.json', [], 30],
  '06': ['06-run.html', '06-orkney.json', ['orkney-wind.json'], 30],
  '07': ['07-run.html', '07-scenarios.json', [], 30],
  '08': ['08-run.html', '08-trees.json', ['wind.json'], 240],
  '09': ['09-run.html', '09-outlook.json', ['wind.json', 'forecast-gusts.json'], 30],
  '10': ['10-run.html', '10-storms.json', ['wind.json'], 60],
  v3: ['v3-run.html', 'v3-areas.json', [], 30],   // reads data/02-wind.json and data/04-runout.json, so runs after them
};
// Object keys like '10' sort before the others in JavaScript, so the run order is kept here.
const ORDER = ['02', 'v1', 'v2', '04', '05', '06', '07', '08', '09', '10', 'v3'];
const GROUPS = { dates: ['02', 'v1', 'v2', '08', '09', '10', 'v3'] };   // fault dates corrected on 6 December 2026
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };

function serve() {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok, fail) => server.once('error', fail).listen(PORT, '127.0.0.1', () => ok(server)));
}
const listening = port => new Promise(ok => { const s = net.connect(port, '127.0.0.1', () => { s.end(); ok(true); }).on('error', () => ok(false)); });

async function main() {
  const asked = process.argv.slice(2).flatMap(a => GROUPS[a] || [a]);
  if (!asked.length) { console.log('Snapshots:', ORDER.join(' '), '\nGroups:', Object.entries(GROUPS).map(([k, v]) => `${k} = ${v.join(' ')}`).join('; ')); return; }
  const unknown = asked.filter(a => !JOBS[a]);
  if (unknown.length) throw new Error(`unknown snapshot ${unknown.join(', ')}; run with no arguments to list them`);
  const jobs = ORDER.filter(k => asked.includes(k));
  const missing = [...new Set(jobs.flatMap(k => JOBS[k][2]).filter(c => !fs.existsSync(path.join(ROOT, 'analysis/cache', c))))];
  if (missing.length) throw new Error(`missing analysis/cache/${missing.join(', analysis/cache/')}; run the fetch scripts listed at the top of this file first`);

  const { chromium } = require('playwright');
  const server = await serve();
  let proxy = null;
  if (jobs.includes('08') && !(await listening(PROXY_PORT))) {
    proxy = spawn('python3', [path.join(__dirname, 'worldcover_proxy.py')], { stdio: 'inherit' });
    for (let i = 0; i < 50 && !(await listening(PROXY_PORT)); i++) await new Promise(r => setTimeout(r, 200));
  }
  const browser = await chromium.launch();
  const failed = [];
  try {
    for (const k of jobs) {
      const [page, out, , minutes] = JOBS[k], started = Date.now();
      process.stdout.write(`${k}: running ${page}… `);
      const tab = await browser.newPage();
      tab.on('pageerror', e => console.error(`\n  ${k} page error: ${e.message}`));
      try {
        await tab.goto(`http://localhost:${PORT}/analysis/${page}`);
        await tab.waitForFunction(() => window._result || window._error, null, { timeout: minutes * 60e3, polling: 1000 });
        const { result, error, inputs } = await tab.evaluate(() => ({ result: window._result, error: window._error, inputs: typeof INPUTS === 'undefined' ? [] : INPUTS }));
        if (error) throw new Error(error);
        if (inputs.length) result.inputs = inputs;
        fs.writeFileSync(path.join(ROOT, 'data', out), JSON.stringify(result));
        console.log(`wrote data/${out} in ${Math.round((Date.now() - started) / 1000)} s${result.dateCheck ? `, date check ${JSON.stringify(result.dateCheck)}` : ''}`);
      } catch (e) {
        console.log(`FAILED: ${e.message.split('\n')[0]}`); failed.push(k);
      } finally { await tab.close(); }
    }
  } finally {
    await browser.close(); server.close(); if (proxy) proxy.kill();
  }
  if (failed.length) { console.error(`\n${failed.length} failed: ${failed.join(' ')}. Their data files were left as they were.`); process.exitCode = 1; }
  else console.log('\nDone. Bump the ?v= on each page that loads a rebuilt file, and check the prose against the new numbers.');
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
