import { normaliseRow, istMonth } from './normalise';

const legacyRow = {
  id: 't1',
  account: 'hdfc',
  txn_time: 1767225600, // seconds
  type: 'DR',
  amount: '516.49',
  merchant: ' UPI/CHAI POINT ',
  category: 'food',
};

const newRow = {
  id: 't2',
  account_id: 'acc_sbi',
  occurred_at: '2026-01-01T00:00:00Z',
  direction: 'credit',
  amount_minor: 250000,
  currency: 'inr',
  merchant_name: 'Salary',
  status: 'posted',
  updated_at: '2026-01-02T00:00:00Z',
};

describe('normaliseRow: legacy rows', () => {
  it('converts a legacy row', () => {
    expect(normaliseRow(legacyRow)).toMatchObject({
      id: 't1',
      accountId: 'acc_hdfc',
      at: 1767225600000,
      direction: 'debit',
      amountMinor: 51649,
      currency: 'INR',
      inrMinor: 51649,
      merchant: 'UPI/CHAI POINT',
      searchKey: 'upichaipoint',
      category: 'food',
      status: 'POSTED',
      updatedAt: 0,
      isOwnTransfer: false,
    });
  });
  it('accepts milliseconds as well as seconds', () => {
    const r: any = normaliseRow({ ...legacyRow, txn_time: 1767225600000 });
    expect(r.at).toBe(1767225600000);
  });
  it('returns null for a bad amount', () => {
    expect(normaliseRow({ ...legacyRow, amount: 'abc' })).toBeNull();
  });
  it('returns null for a missing time', () => {
    expect(normaliseRow({ ...legacyRow, txn_time: undefined })).toBeNull();
  });
});

describe('normaliseRow: new rows', () => {
  it('converts a new row', () => {
    expect(normaliseRow(newRow)).toMatchObject({
      id: 't2',
      accountId: 'acc_sbi',
      at: 1767225600000,
      direction: 'credit',
      amountMinor: 250000,
      currency: 'INR',
      inrMinor: 250000,
      merchant: 'Salary',
      status: 'POSTED',
      updatedAt: 1767312000000,
    });
  });
  it('adds the acc_ prefix when missing', () => {
    const r: any = normaliseRow({ ...newRow, account_id: 'sbi' });
    expect(r.accountId).toBe('acc_sbi');
  });
  it('uses the fx value for foreign currency', () => {
    const r: any = normaliseRow({
      ...newRow,
      currency: 'usd',
      amount_minor: 1000,
      fx: { inr_minor: 83000 },
    });
    expect(r.currency).toBe('USD');
    expect(r.inrMinor).toBe(83000);
  });
  it('leaves inrMinor null for foreign currency without fx', () => {
    const r: any = normaliseRow({ ...newRow, currency: 'usd' });
    expect(r.inrMinor).toBeNull();
  });
  it('returns null for a fractional amount_minor', () => {
    expect(normaliseRow({ ...newRow, amount_minor: 10.5 })).toBeNull();
  });
  it('returns null for a missing amount_minor', () => {
    expect(normaliseRow({ ...newRow, amount_minor: undefined })).toBeNull();
  });
  it('returns null for an unknown direction', () => {
    expect(normaliseRow({ ...newRow, direction: 'sideways' })).toBeNull();
  });
  it('returns null for a bad date', () => {
    expect(normaliseRow({ ...newRow, occurred_at: 'nope' })).toBeNull();
  });
});

describe('normaliseRow: special cases', () => {
  it('returns a Removed marker for deleted rows', () => {
    expect(normaliseRow({ id: 't9', deleted: true })).toEqual({
      id: 't9',
      deleted: true,
    });
  });
  it('returns null when there is no usable id', () => {
    expect(normaliseRow(null)).toBeNull();
    expect(normaliseRow({})).toBeNull();
    expect(normaliseRow({ id: 5 })).toBeNull();
  });
  it('flags own-account transfers', () => {
    const a: any = normaliseRow({
      ...newRow,
      counterparty: { type: 'OWN_ACCOUNT' },
    });
    const b: any = normaliseRow({ ...newRow, linked_account: 'acc_x' });
    const c: any = normaliseRow(newRow);
    expect(a.isOwnTransfer).toBe(true);
    expect(b.isOwnTransfer).toBe(true);
    expect(c.isOwnTransfer).toBe(false);
  });
});

describe('istMonth', () => {
  it('rolls over to the next month in India time', () => {
    // 31 Jan 19:00 UTC is 1 Feb 00:30 IST
    expect(istMonth(Date.UTC(2026, 0, 31, 19, 0))).toBe('2026-02');
  });
  it('stays in the same month before the cutoff', () => {
    // 31 Jan 18:00 UTC is 31 Jan 23:30 IST
    expect(istMonth(Date.UTC(2026, 0, 31, 18, 0))).toBe('2026-01');
  });
});