/**
 * Money helpers (D-012). INR amounts are integer paise held as `bigint`.
 * Over the wire they are decimal strings, e.g. "5000000" = Rs 50,000.00.
 * No floating point is used anywhere in this module.
 */
export type Paise = bigint;

const MONEY_STRING = /^-?(0|[1-9][0-9]*)$/;

export class MoneyParseError extends Error {
  constructor(input: unknown) {
    super(`Invalid money amount: ${String(input)}`);
    this.name = 'MoneyParseError';
  }
}

/** Parse a decimal paise string (or bigint) into bigint paise. Rejects floats, exponents, whitespace. */
export function parsePaise(input: string | bigint): Paise {
  if (typeof input === 'bigint') return input;
  if (typeof input !== 'string' || !MONEY_STRING.test(input) || input === '-0') {
    throw new MoneyParseError(input);
  }
  return BigInt(input);
}

/** Serialize bigint paise to the wire format. */
export function paiseToString(amount: Paise): string {
  return amount.toString();
}

/** Convert a rupee decimal string like "1234.50" to paise without floats. Max 2 decimals. */
export function rupeesToPaise(rupees: string): Paise {
  const m = /^(-)?(0|[1-9][0-9]*)(?:\.([0-9]{1,2}))?$/.exec(rupees);
  if (!m) throw new MoneyParseError(rupees);
  const neg = m[1];
  const whole = m[2] ?? '0';
  const frac = (m[3] ?? '').padEnd(2, '0');
  const value = BigInt(whole) * 100n + BigInt(frac);
  if (neg && value === 0n) throw new MoneyParseError(rupees);
  return neg ? -value : value;
}

/** Group digits Indian style: 12,34,56,789. */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
}

export interface FormatInrOptions {
  /** Hide ".00" when the amount is whole rupees. Default false. */
  trimZeroPaise?: boolean;
  /** Include the rupee symbol. Default true. */
  symbol?: boolean;
}

/** Format paise as INR with Indian digit grouping, e.g. 123456789n -> "₹12,34,567.89". */
export function formatInr(amount: Paise, opts: FormatInrOptions = {}): string {
  const { trimZeroPaise = false, symbol = true } = opts;
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const rupees = abs / 100n;
  const paise = abs % 100n;
  let out = groupIndian(rupees.toString());
  if (!(trimZeroPaise && paise === 0n)) out += '.' + paise.toString().padStart(2, '0');
  return (negative ? '-' : '') + (symbol ? '₹' : '') + out;
}
