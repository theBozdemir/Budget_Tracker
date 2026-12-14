import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isExpression, parseAmountExpression } from '../src/entry/amount.js'
import { frequentCategories } from '../src/entry/frequent.js'
import { buildCategorySuggester, keywords, normalizeText } from '../src/entry/suggest.js'

describe('parseAmountExpression', () => {
  it('reads plain amounts', () => {
    assert.equal(parseAmountExpression('12'), 12)
    assert.equal(parseAmountExpression('12.5'), 12.5)
    assert.equal(parseAmountExpression('.99'), 0.99)
    assert.equal(parseAmountExpression(' $45.10 '), 45.1)
  })

  it('accepts a comma as the decimal mark, and thousands separators', () => {
    assert.equal(parseAmountExpression('12,50'), 12.5)
    assert.equal(parseAmountExpression('1,234.56'), 1234.56)
    assert.equal(parseAmountExpression('1,234'), 1234)
  })

  it('does simple sums', () => {
    assert.equal(parseAmountExpression('12.50+3.20'), 15.7)
    assert.equal(parseAmountExpression('3*4.99'), 14.97)
    assert.equal(parseAmountExpression('3x4.99'), 14.97)
    assert.equal(parseAmountExpression('(20+5)/2'), 12.5)
    assert.equal(parseAmountExpression('100-15.25'), 84.75)
    assert.equal(parseAmountExpression('0.1+0.2'), 0.3)
  })

  it('rejects anything that is not a number or a sum', () => {
    for (const bad of ['', 'abc', '12+', '1/0', '(1+2', 'alert(1)', '2**3', '12..5']) {
      assert.equal(parseAmountExpression(bad), null, bad)
    }
  })

  it('tells sums apart from plain numbers', () => {
    assert.equal(isExpression('12.50+3'), true)
    assert.equal(isExpression('12.50'), false)
    assert.equal(isExpression('-5'), false)
  })
})

describe('category suggestions', () => {
  const history = [
    { type: 'expense', category: 'Groceries', note: 'Costco run' },
    { type: 'expense', category: 'Groceries', note: 'COSTCO' },
    { type: 'expense', category: 'Shopping', note: 'Costco TV' },
    { type: 'expense', category: 'Dining', note: 'Tim Hortons coffee' },
    { type: 'expense', category: 'Dining', note: 'Starbucks coffee' },
    { type: 'expense', category: 'Transport', note: 'Shell gas' },
    { type: 'income', category: 'Salary', note: 'Payroll ACME' },
    { type: 'expense', category: 'Groceries', note: '' },
  ]
  const suggest = buildCategorySuggester(history)

  it('normalizes text and picks keywords', () => {
    assert.equal(normalizeText('  Café-Latte!! '), 'cafe latte')
    assert.deepEqual(keywords('POS purchase at Costco 1234'), ['costco'])
  })

  it('uses an identical earlier note first', () => {
    assert.deepEqual(suggest('costco tv', 'expense'), { category: 'Shopping', reason: 'exact' })
  })

  it('matches on shared words, preferring the most common category', () => {
    assert.equal(suggest('Costco groceries', 'expense').category, 'Groceries')
    assert.equal(suggest('coffee with Sam', 'expense').category, 'Dining')
    assert.equal(suggest('gas station', 'expense').category, 'Transport')
  })

  it('keeps expense and income separate', () => {
    assert.equal(suggest('Payroll ACME', 'expense'), null)
    assert.equal(suggest('Payroll ACME', 'income').category, 'Salary')
  })

  it('only suggests categories that still exist', () => {
    assert.equal(suggest('coffee', 'expense', ['Groceries', 'Transport']), null)
    assert.equal(suggest('Costco', 'expense', ['Shopping']).category, 'Shopping')
  })

  it('returns nothing when there is nothing to go on', () => {
    assert.equal(suggest('', 'expense'), null)
    assert.equal(suggest('something new', 'expense'), null)
  })
})

describe('frequentCategories', () => {
  const now = new Date('2026-12-14T12:00:00')
  const day = (n) => new Date(now.getTime() - n * 86400000)
  const txs = [
    { type: 'expense', category: 'Dining', timestamp: day(1) },
    { type: 'expense', category: 'Dining', timestamp: day(2) },
    { type: 'expense', category: 'Groceries', timestamp: day(3) },
    { type: 'expense', category: 'Rent', timestamp: day(200) },
    { type: 'expense', category: 'Removed', timestamp: day(1) },
    { type: 'income', category: 'Salary', timestamp: day(1) },
  ]
  const allowed = ['Groceries', 'Rent', 'Dining', 'Transport']

  it('ranks recent use, ignores old entries, other types and removed categories', () => {
    assert.deepEqual(frequentCategories(txs, 'expense', allowed, 5, now), ['Dining', 'Groceries'])
    assert.deepEqual(frequentCategories(txs, 'expense', allowed, 1, now), ['Dining'])
  })
})
