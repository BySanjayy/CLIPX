import { describe, expect, it } from 'vitest';
import { formatInr, MoneyParseError, paiseToString, parsePaise, rupeesToPaise } from './money';

describe('parsePaise', () => {
  it('parses integer strings to bigint', () => {
    expect(parsePaise('5000000')).toBe(5000000n);
    expect(parsePaise('0')).toBe(0n);
    expect(parsePaise('-150')).toBe(-150n);
  });
  it('handles values beyond Number.MAX_SAFE_INTEGER exactly', () => {
    expect(parsePaise('9007199254740993')).toBe(9007199254740993n);
  });
  it.each(['1.5', '1e3', ' 10', '', '01', '-0', 'abc', '+5'])('rejects %j', (bad) => {
    expect(() => parsePaise(bad)).toThrow(MoneyParseError);
  });
  it('round-trips to string', () => {
    expect(paiseToString(parsePaise('123456789012345'))).toBe('123456789012345');
  });
});

describe('rupeesToPaise', () => {
  it('converts without floating point error', () => {
    expect(rupeesToPaise('0.1')).toBe(10n);
    expect(rupeesToPaise('1234.5')).toBe(123450n);
    expect(rupeesToPaise('1234.05')).toBe(123405n);
    expect(rupeesToPaise('-2')).toBe(-200n);
  });
  it.each(['1.234', '1.', '.5', '-0'])('rejects %j', (bad) => {
    expect(() => rupeesToPaise(bad)).toThrow(MoneyParseError);
  });
});

describe('formatInr', () => {
  it('uses Indian digit grouping', () => {
    expect(formatInr(123456789n)).toBe('₹12,34,567.89');
    expect(formatInr(5000000n)).toBe('₹50,000.00');
    expect(formatInr(99n)).toBe('₹0.99');
    expect(formatInr(100000000000n)).toBe('₹1,00,00,00,000.00');
  });
  it('supports negatives and options', () => {
    expect(formatInr(-12345n)).toBe('-₹123.45');
    expect(formatInr(5000000n, { trimZeroPaise: true })).toBe('₹50,000');
    expect(formatInr(5000050n, { trimZeroPaise: true, symbol: false })).toBe('50,000.50');
  });
});
