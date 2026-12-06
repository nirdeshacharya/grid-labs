/* Shared helpers for Grid Labs entries. Entries fetch SSEN's open data in the reader's
   browser and compute their figures on load, so nothing here is a stored result. */
const CKAN = 'https://data-api.ssen.co.uk/api/3/action/';
const PAGE = 32000; // CKAN's maximum rows per request

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${new URL(url).hostname} returned ${r.status}`);
  return r.json();
}
// Newest datastore CSV in a dataset whose name matches; SSEN republishes some files under month-stamped names.
async function latestResource(dataset, nameRe) {
  const res = (await getJSON(`${CKAN}package_show?id=${dataset}`)).result.resources
    .filter(r => r.datastore_active && /csv/i.test(r.format) && nameRe.test(r.name))
    .sort((a, b) => String(b.last_modified || b.created).localeCompare(String(a.last_modified || a.created)));
  if (!res[0]) throw new Error(`no matching file in SSEN's ${dataset} dataset`);
  return { id: res[0].id, name: res[0].name, modified: res[0].last_modified };
}
// Every SSEN table an analysis run reads, with its row count and a hash of the rows, so a snapshot records exactly
// what it was built from. analysis/rebuild.js saves this alongside each result as "inputs".
const INPUTS = [];
async function fetchAll(resource, fields) {
  const out = await fetchAllRows(resource, fields);
  if (!location.pathname.includes('/analysis/')) return out;
  const entry = { resource, fields: fields || null, rows: out.length, fetched: new Date().toISOString() };
  if (globalThis.crypto?.subtle) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(out)));
    entry.sha256 = [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  INPUTS.push(entry);
  return out;
}
async function fetchAllRows(resource, fields) {
  let out = [], offset = 0, total = Infinity;
  while (offset < total) {
    const u = new URL(CKAN + 'datastore_search');
    u.searchParams.set('resource_id', resource);
    u.searchParams.set('limit', PAGE);
    u.searchParams.set('offset', offset);
    if (fields) u.searchParams.set('fields', fields.join(','));
    const j = (await getJSON(u)).result;
    out = out.concat(j.records);
    total = j.total;
    offset += PAGE;
    if (!j.records.length) break;
  }
  return out;
}
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const fmt = (n, d = 0) => n == null ? 'n/a' : n.toLocaleString('en-GB', { maximumFractionDigits: d, minimumFractionDigits: d });
const day = s => s ? new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
// SSEN's datastore serves the NaFIRS fault date (HV_INCIDENT_TIME) with day and month swapped whenever the day
// is 12 or under, as if dd/mm had been read as mm/dd: wind-caused faults on those dates follow the gust of the
// swapped date (r 0.54), not their own (r 0.01). This returns the real day as YYYY-MM-DD. checkFaultDates tests it.
const faultDay = s => {
  const t = String(s ?? '').slice(0, 10), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  return m && +m[3] <= 12 ? `${m[1]}-${m[3]}-${m[2]}` : t;
};
// Guard for the analysis runs. days: YYYY-MM-DD list; windFaults, gust: per-day arrays. On days whose date could
// have been swapped, wind-caused faults should follow that day's gust about as closely as on days that could not.
// Throws if they do not, which would mean SSEN has changed how the dates are stored and faultDay needs revisiting.
function checkFaultDates(days, windFaults, gust) {
  const r = idx => {
    const a = idx.map(i => Math.log1p(windFaults[i])), b = idx.map(i => gust[i]), n = idx.length;
    const ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
    let sab = 0, saa = 0, sbb = 0; for (let j = 0; j < n; j++) { sab += (a[j] - ma) * (b[j] - mb); saa += (a[j] - ma) ** 2; sbb += (b[j] - mb) ** 2; }
    return Math.round(sab / Math.sqrt(saa * sbb) * 100) / 100;
  };
  const ok = days.map((d, i) => gust[i] == null ? -1 : i).filter(i => i >= 0);
  const unambiguous = r(ok.filter(i => +days[i].slice(8) > 12)), couldSwap = r(ok.filter(i => +days[i].slice(8) <= 12 && days[i].slice(8) !== days[i].slice(5, 7)));
  if (couldSwap < unambiguous - 0.15) throw new Error(`fault dates look misaligned: wind faults follow the gust at r ${couldSwap} on dates with day 12 or under, against ${unambiguous} otherwise`);
  return { unambiguous, couldSwap };
}
const norm = s =>String(s || '').toUpperCase().replace(/\b(PRIMARY|BSP|GSP|GRID)\b/g, '').replace(/[^A-Z0-9]/g, '');

// One tooltip for anything carrying data-tip: follows the mouse, shows where a finger taps (until the next tap
// elsewhere), and shows beside an element that takes keyboard focus.
function showTip(target, x, y) {
  let tip = $('#tip');
  if (!tip) { tip = document.createElement('div'); tip.id = 'tip'; tip.hidden = true; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
  const t = target?.closest?.('[data-tip]');
  if (!t) { tip.hidden = true; return; }
  tip.textContent = t.dataset.tip; tip.hidden = false;
  tip.style.left = Math.max(8, Math.min(x + 12, innerWidth - tip.offsetWidth - 8)) + 'px';
  tip.style.top = (y + 14) + 'px';
}
document.addEventListener('mousemove', e => showTip(e.target, e.clientX, e.clientY));
document.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') showTip(e.target, e.clientX, e.clientY); });
document.addEventListener('focusin', e => { const r = e.target.getBoundingClientRect?.(); if (r) showTip(e.target, r.left, r.bottom - 8); });
document.addEventListener('focusout', () => { const tip = $('#tip'); if (tip) tip.hidden = true; });
