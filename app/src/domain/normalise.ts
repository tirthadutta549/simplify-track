export type Direction = 'debit' | 'credit';

export type Txn = {
  id: string;
  accountId: string;
  at: number; // UTC instant, epoch ms
  direction: Direction;
  amountMinor: number; // minor units, in the original currency
  currency: string;
  inrMinor: number | null; // paise used for totals (fx value for USD)
  merchant: string;
  searchKey: string;
  category: string | null;
  status: string;
  updatedAt: number; // epoch ms, 0 when the row has none
  isOwnTransfer: boolean;
  raw: unknown; // original row, for the detail screen
};

export type Removed = { id: string; deleted: true };

/** "516.49" -> 51649. Exact, no floats. null if it can't be parsed. */
export function rupeesToMinor(input: unknown): number | null {
  const s = String(input ?? '').trim().replace(/[,\s₹]/g, '');
  const m = s.match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  const minor =
    parseInt(m[2], 10) * 100 + parseInt((m[3] ?? '0').padEnd(2, '0'), 10);
  return m[1] ? -minor : minor;
}

/** Lowercase letters and digits only, so "UPI/CHAI POINT" matches "chai". */
export function searchKeyOf(s: string): string {
  return s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Accepts seconds or milliseconds. */
function toEpochMs(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n < 1e11 ? n * 1000 : n;
}

/** Month bucket in India time (IST is UTC+5:30, no daylight saving). */
export function istMonth(atMs: number): string {
  return new Date(atMs + 330 * 60 * 1000).toISOString().slice(0, 7);
}

/** One API row (either shape, or a deletion) -> Txn | Removed. null = unusable row. */
export function normaliseRow(r: any): Txn | Removed | null {
  if (!r || typeof r.id !== 'string') return null;
  if (r.deleted === true) return { id: r.id, deleted: true };

  const legacy = r.account_id === undefined;

  const at = legacy ? toEpochMs(r.txn_time) : Date.parse(String(r.occurred_at ?? ''));
  if (at === null || Number.isNaN(at)) return null;

  const dirRaw = String((legacy ? r.type : r.direction) ?? '').toLowerCase();
  const direction: Direction | null =
    dirRaw === 'dr' || dirRaw === 'debit'
      ? 'debit'
      : dirRaw === 'cr' || dirRaw === 'credit'
        ? 'credit'
        : null;
  if (!direction) return null;

  const amountMinor = legacy
    ? rupeesToMinor(r.amount)
    : r.amount_minor == null
      ? null
      : Number(r.amount_minor);
  if (amountMinor === null || !Number.isInteger(amountMinor)) return null;

  const accRaw = String((legacy ? r.account : r.account_id) ?? '');
  const accountId = accRaw.startsWith('acc_') ? accRaw : 'acc_' + accRaw;

  const currency = String(r.currency ?? 'INR').toUpperCase();
  const inrMinor =
    currency === 'INR'
      ? amountMinor
      : Number.isInteger(r.fx?.inr_minor)
        ? (r.fx.inr_minor as number)
        : null;

  const merchant = String(r.merchant ?? r.merchant_name ?? '').trim();
  const u = Date.parse(String(r.updated_at ?? ''));

  return {
    id: r.id,
    accountId,
    at,
    direction,
    amountMinor,
    currency,
    inrMinor,
    merchant,
    searchKey: searchKeyOf(merchant),
    category: r.category ?? null,
    status: String(r.status ?? 'POSTED').toUpperCase(),
    updatedAt: Number.isNaN(u) ? 0 : u,
    isOwnTransfer: r.counterparty?.type === 'OWN_ACCOUNT' || !!r.linked_account,
    raw: r,
  };
}