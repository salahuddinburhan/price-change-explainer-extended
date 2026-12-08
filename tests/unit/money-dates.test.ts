import { describe, expect, it } from 'vitest'
import { submissionSchema, decisionSchema, createUserSchema } from '../../shared/utils/schemas'
import { dec, fixed, normaliseDecimal, pctChange, D } from '../../shared/utils/money'
import { isValidIsoDate, sapDate, todayMyt, toSapDate } from '../../shared/utils/dates'
import { euDecimal, excelDate } from '../../server/jobs/parsers/common'
import { invertedDate } from '../../server/jobs/parsers/se16'
import { emptyDb, sub } from './helpers'

describe('money', () => {
  it('never accepts a JS number and keeps decimals exact', () => {
    expect(() => dec(0.1 as unknown as string)).toThrow()
    expect(new D('0.1').plus('0.2').toFixed()).toBe('0.3')
    expect(fixed('2.345', 2)).toBe('2.35') // half-up
    expect(fixed('0.6513', 2)).toBe('0.65')
    expect(normaliseDecimal('007.50')).toBe('7.5')
    expect(pctChange(new D('2.46'), new D('2.95'))!.toFixed()).toBe('19.92')
  })
  it('parses SAP European numbers (minus after the number, thousands dot)', () => {
    expect(euDecimal('0,70012')!.toFixed()).toBe('0.70012')
    expect(euDecimal('1.000')!.toFixed()).toBe('1000')
    expect(euDecimal('3,45-')!.toFixed()).toBe('-3.45')
  })
  it('validates a submitted price on the server with the same schema as the page', () => {
    const ok = submissionSchema.safeParse(sub({ price: '12.50' }))
    expect(ok.success).toBe(true)
    for (const bad of ['', 'abc', '-1', '0', '1e3', '1,50', '12.1234567', '1.2.3', ' 12.5x']) {
      expect(submissionSchema.safeParse(sub({ price: bad })).success, `price "${bad}"`).toBe(false)
    }
    expect(submissionSchema.safeParse({ ...sub(), per: 10 }).success).toBe(false)
    expect(submissionSchema.safeParse({ ...sub(), currency: 'GBP' }).success).toBe(false)
    expect(submissionSchema.safeParse(sub({ reason: '   short  ' })).success).toBe(false)
    expect(submissionSchema.safeParse({ ...sub(), idempotencyKey: 'x' }).success).toBe(false)
  })
  it('the database itself refuses a price that is not a decimal string', () => {
    const db = emptyDb()
    expect(() => db.$client.prepare(`INSERT INTO sap_prices (vendor_id, material_id, net_price_sap, net_price, price_source, currency, per, valid_from, valid_to, source_ref)
      VALUES ('1','1','1.5','1.5e3','sap','MYR',1,'2026-01-01','9999-12-31','x')`).run()).toThrow(/CHECK/)
  })
  it('rejection needs a reason; supplier accounts need a vendor', () => {
    expect(decisionSchema.safeParse({ submissionId: 1, decision: 'rejected', reason: '' }).success).toBe(false)
    expect(decisionSchema.safeParse({ submissionId: 1, decision: 'approved' }).success).toBe(true)
    expect(createUserSchema.safeParse({ email: 'a@b.co', name: 'Ab', role: 'supplier' }).success).toBe(false)
  })
})

describe('dates (effective dates are Malaysia calendar dates)', () => {
  it('today in MYT differs from UTC after 16:00 UTC', () => {
    expect(todayMyt(new Date('2026-12-31T15:59:59Z'))).toBe('2026-12-31')
    expect(todayMyt(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01')
  })
  it('validates real calendar dates only', () => {
    expect(isValidIsoDate('2027-02-28')).toBe(true)
    expect(isValidIsoDate('2027-02-29')).toBe(false)
    expect(isValidIsoDate('2027-13-01')).toBe(false)
    expect(submissionSchema.safeParse(sub({ effectiveDate: '01/01/2027' })).success).toBe(false)
  })
  it('SAP formats: dd.mm.yyyy and TCURR inverted dates', () => {
    expect(sapDate('31.12.9999')).toBe('9999-12-31')
    expect(toSapDate('2027-01-01')).toBe('01.01.2027')
    expect(invertedDate('79759898')).toBe('2024-01-01')
  })
  it('price-list slash dates are read day/month and flagged when ambiguous', () => {
    expect(excelDate('01/04/2026')).toMatchObject({ value: '2026-04-01', ambiguous: true })
    expect(excelDate('25/04/2026')).toMatchObject({ value: '2026-04-25', ambiguous: false })
    expect(excelDate('01-Jan-27')).toMatchObject({ value: '2027-01-01' })
  })
})
