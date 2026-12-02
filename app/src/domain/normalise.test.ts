import { rupeesToMinor, searchKeyOf } from './normalise';

describe('rupeesToMinor', () => {
  it('converts rupees and paise exactly', () => {
    expect(rupeesToMinor('516.49')).toBe(51649);
    expect(rupeesToMinor('516')).toBe(51600);
    expect(rupeesToMinor('0.05')).toBe(5);
  });
  it('pads a single decimal digit', () => {
    expect(rupeesToMinor('516.5')).toBe(51650);
  });
  it('ignores commas and spaces', () => {
    expect(rupeesToMinor(' 1,234.50 ')).toBe(123450);
  });
  it('handles negatives and numbers', () => {
    expect(rupeesToMinor('-10.25')).toBe(-1025);
    expect(rupeesToMinor(99.5)).toBe(9950);
  });
  it('returns null for bad input', () => {
    expect(rupeesToMinor('abc')).toBeNull();
    expect(rupeesToMinor('')).toBeNull();
    expect(rupeesToMinor(null)).toBeNull();
    expect(rupeesToMinor('10.999')).toBeNull();
  });
});

describe('searchKeyOf', () => {
  it('keeps lowercase letters and digits only', () => {
    expect(searchKeyOf('UPI/CHAI POINT')).toBe('upichaipoint');
    expect(searchKeyOf('  Zomato-123 ')).toBe('zomato123');
  });
  it('strips accents', () => {
    expect(searchKeyOf('Caf\u00e9')).toBe('cafe');
  });
  it('handles an empty string', () => {
    expect(searchKeyOf('')).toBe('');
  });
});