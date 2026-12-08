// Money is always a decimal string + currency. Calculations use decimal.js, never JS numbers.
import Decimal from 'decimal.js'

export const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })
export type Dec = InstanceType<typeof D>

export const CURRENCIES = ['MYR', 'USD', 'EUR', 'CNY'] as const
export type Currency = (typeof CURRENCIES)[number]
export const PER_VALUES = [1, 100, 1000] as const

/** Up to 12 integer digits and up to 6 decimals, no sign, no exponent. */
export const DECIMAL_RE = /^\d{1,12}(\.\d{1,6})?$/

export function dec(v: string | number | Dec): Dec {
  if (typeof v === 'number') throw new TypeError('money must not be a JS number; pass a decimal string')
  return new D(v)
}

/** Half-up rounding to `dp` places, returned as a fixed string. */
export function fixed(v: Dec | string, dp: number): string {
  return new D(v).toDecimalPlaces(dp, D.ROUND_HALF_UP).toFixed(dp)
}

export const round = (v: Dec, dp: number): Dec => v.toDecimalPlaces(dp, D.ROUND_HALF_UP)

/** Normalise a typed price ("1,234.50" is rejected; "001.50" -> "1.5"). */
export function normaliseDecimal(s: string): string {
  return new D(s.trim()).toFixed()
}

/** Percentage change old -> new, 2 dp, or null when old is zero. */
export function pctChange(oldV: Dec, newV: Dec): Dec | null {
  if (oldV.isZero()) return null
  return round(newV.minus(oldV).div(oldV).times(100), 2)
}
