const BASE = process.env.BASE || 'http://localhost:4010';
const fs = require('fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  for (let i = 1; i <= 5; i++) {
    try {
      const res = await fetch(BASE + path);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      console.log('retry', i, path.slice(0, 60), e.message);
      await sleep(300 * i);
    }
  }
  throw new Error('gave up on ' + path);
}

(async () => {
  const all = [], pages = [], seen = new Set();
  let cursor = null;
  while (true) {
    const q = '/v1/transactions?limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    const d = await get(q);
    pages.push({ n: d.items.length, cursor: d.next_cursor, sync_token: d.sync_token });
    all.push(...d.items);
    cursor = d.next_cursor;
    if (!cursor || seen.has(cursor)) break;
    seen.add(cursor);
  }
  fs.writeFileSync('all.json', JSON.stringify(all, null, 1));
  fs.writeFileSync('pages.json', JSON.stringify(pages, null, 1));

  const count = (f) => {
    const m = {};
    all.forEach((t) => { const k = String(f(t)); m[k] = (m[k] || 0) + 1; });
    return m;
  };
  console.log('\n== BASICS ==');
  console.log('pages:', pages.length, 'rows:', all.length);
  console.log('unique ids:', new Set(all.map((t) => t.id)).size);
  console.log('sync tokens (first/last page):', pages[0].sync_token, pages[pages.length - 1].sync_token);
  console.log('all keys:', [...new Set(all.flatMap((t) => Object.keys(t)))].join(', '));

  console.log('\n== VALUE COUNTS ==');
  for (const k of ['currency', 'status', 'direction', 'category', 'account_id']) console.log(k, count((t) => t[k]));

  console.log('\n== ODDITIES ==');
  const byId = {};
  all.forEach((t) => (byId[t.id] = byId[t.id] || []).push(t));
  const dups = Object.values(byId).filter((a) => a.length > 1);
  console.log('ids appearing more than once:', dups.length);
  if (dups[0]) console.log('example dup:', JSON.stringify(dups[0]));
  const bad = (name, fn) => {
    const r = all.filter(fn);
    console.log(name + ':', r.length, r[0] ? JSON.stringify(r[0]) : '');
  };
  bad('amount not integer', (t) => !Number.isInteger(t.amount_minor));
  bad('amount <= 0', (t) => t.amount_minor <= 0);
  bad('merchant empty/null', (t) => !t.merchant || !String(t.merchant).trim());
  bad('occurred_at not ISO Z', (t) => !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(t.occurred_at));
  bad('updated_at before occurred_at', (t) => t.updated_at < t.occurred_at);
  bad('has deleted flag', (t) => 'deleted' in t);
  bad('merchant has odd spacing/case', (t) => t.merchant && (t.merchant !== t.merchant.trim() || /\s{2,}/.test(t.merchant)));

  console.log('\n== TOP MERCHANTS ==');
  const mc = count((t) => t.merchant);
  console.log(Object.entries(mc).sort((a, b) => b[1] - a[1]).slice(0, 25));

  console.log('\n== MONTHLY TOTALS (IST, naive, transfers NOT excluded, rupees) ==');
  const IST = 330 * 60000, months = {};
  all.forEach((t) => {
    if (isNaN(new Date(t.occurred_at).getTime())) { console.log('BAD DATE:', JSON.stringify(t)); return; }
    if (isNaN(new Date(t.occurred_at).getTime())) { console.log('BAD DATE:', JSON.stringify(t)); return; }
    const m = new Date(new Date(t.occurred_at).getTime() + IST).toISOString().slice(0, 7);
    months[m] = months[m] || { debit: 0, credit: 0, n: 0 };
    months[m][t.direction] += t.amount_minor;
    months[m].n++;
  });
  Object.keys(months).sort().forEach((m) =>
    console.log(m, 'n=' + months[m].n, 'spent=' + months[m].debit / 100, 'earned=' + months[m].credit / 100));

  console.log('\n== POSSIBLE TRANSFERS (same amount, opposite direction, different account, within 2 days) ==');
  let pairs = 0, shown = 0;
  const byAmt = {};
  all.forEach((t) => (byAmt[t.amount_minor] = byAmt[t.amount_minor] || []).push(t));
  for (const arr of Object.values(byAmt)) {
    for (const a of arr) for (const b of arr) {
      if (a.direction === 'debit' && b.direction === 'credit' && a.account_id !== b.account_id &&
          Math.abs(new Date(a.occurred_at) - new Date(b.occurred_at)) < 172800000) {
        pairs++;
        if (shown++ < 6) console.log(a.merchant, '|', b.merchant, '|', a.amount_minor, '|', a.account_id, '->', b.account_id);
      }
    }
  }
  console.log('candidate pairs:', pairs);
})();
