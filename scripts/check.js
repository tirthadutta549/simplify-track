const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:4010';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  for (let i = 1; i <= 6; i++) {
    try {
      const res = await fetch(BASE + path);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      console.log('retry', i, e.message);
      await sleep(300 * i);
    }
  }
  throw new Error('gave up: ' + path);
}

function toPaise(s) {
  const m = String(s).trim().match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) throw new Error('bad amount: ' + s);
  const p = parseInt(m[2], 10) * 100 + parseInt((m[3] || '0').padEnd(2, '0'), 10);
  return m[1] ? -p : p;
}

function normalise(r) {
  if (r.deleted) return { id: r.id, deleted: true };
  const legacy = r.account_id === undefined;
  const o = legacy
    ? { id: r.id, account: 'acc_' + r.account, at: Number(r.txn_time) * 1000,
        dir: r.type === 'DR' ? 'debit' : 'credit', paise: toPaise(r.amount),
        currency: 'INR', merchant: r.merchant_name }
    : { id: r.id, account: r.account_id, at: Date.parse(r.occurred_at),
        dir: r.direction, paise: r.amount_minor, currency: r.currency,
        merchant: r.merchant };
  o.updated = Date.parse(r.updated_at) || 0;
  o.inr = o.currency === 'INR' ? o.paise : (r.fx && r.fx.inr_minor);
  o.category = r.category;
  o.status = r.status;
  o.own = !!((r.counterparty && r.counterparty.type === 'OWN_ACCOUNT') || r.linked_account);
  return o;
}

const store = new Map();
function apply(n) {
  if (n.deleted) { store.delete(n.id); return; }
  const old = store.get(n.id);
  if (!old || n.updated >= old.updated) store.set(n.id, n);
}

(async () => {
  const raw = JSON.parse(fs.readFileSync('all.json', 'utf8'));
  const pages = JSON.parse(fs.readFileSync('pages.json', 'utf8'));
  const check = JSON.parse(fs.readFileSync('checkpoint.json', 'utf8'));
  raw.forEach((r) => apply(normalise(r)));
  console.log('after full list:', store.size);

  const token = pages[0].sync_token;
  let cursor = null, nRows = 0, nDel = 0, guard = 0, lastTok = token;
  while (guard++ < 200) {
    const d = await get('/v1/transactions/changes?since=' + encodeURIComponent(token) +
      (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
    d.items.forEach((r) => { nRows++; if (r.deleted) nDel++; apply(normalise(r)); });
    if (d.sync_token) lastTok = d.sync_token;
    cursor = d.next_cursor;
    if (!cursor) break;
  }
  console.log('changes rows:', nRows, '| deleted:', nDel, '| new token:', lastTok);
  console.log('after changes:', store.size, '| checkpoint count:', check.transaction_count);

  const rows = [...store.values()];
  const exp = check.months;
  const variants = [];
  for (const tz of ['IST', 'UTC'])
    for (const pend of ['include', 'exclude'])
      for (const tr of ['none', 'own', 'own+TRANSFER'])
        for (const rf of ['as-income', 'net-against-spend', 'ignore'])
          variants.push({ tz, pend, tr, rf });

  function totals(v) {
    const m = {};
    for (const t of rows) {
      if (v.pend === 'exclude' && t.status === 'PENDING') continue;
      if (t.inr == null) continue;
      const isTransfer = v.tr !== 'none' && (t.own || (v.tr === 'own+TRANSFER' && t.category === 'TRANSFER'));
      if (isTransfer) continue;
      const off = v.tz === 'IST' ? 19800000 : 0;
      const key = new Date(t.at + off).toISOString().slice(0, 7);
      const x = (m[key] = m[key] || { spend: 0, income: 0 });
      if (t.dir === 'debit') x.spend += t.inr;
      else if (t.category === 'REFUND') {
        if (v.rf === 'as-income') x.income += t.inr;
        else if (v.rf === 'net-against-spend') x.spend -= t.inr;
      } else x.income += t.inr;
    }
    return m;
  }

  const score = (m) => {
    let ok = 0;
    for (const k of Object.keys(exp)) {
      const g = m[k];
      if (g && g.spend === toPaise(exp[k].spend) && g.income === toPaise(exp[k].income)) ok++;
    }
    return ok;
  };

  const results = variants.map((v) => ({ v, ok: score(totals(v)) })).sort((a, b) => b.ok - a.ok);
  console.log('\nmonths matching exactly (of ' + Object.keys(exp).length + '):');
  results.slice(0, 6).forEach((r) => console.log(r.ok, JSON.stringify(r.v)));

  const m = totals(results[0].v);
  console.log('\nbest variant, mine vs checkpoint (rupees):');
  for (const k of Object.keys(exp).sort()) {
    const g = m[k] || { spend: 0, income: 0 };
    console.log(k, 'spend', g.spend / 100, 'vs', exp[k].spend, '| income', g.income / 100, 'vs', exp[k].income);
  }
})();