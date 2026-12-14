import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseQuickEntry } from '../src/entry/quick.js'
import { buildCategorySuggester } from '../src/entry/suggest.js'

// Monday 14 December 2026, 17:30
const now = new Date(2026, 11, 14, 17, 30)
const categories = {
  expense: ['Groceries', 'Rent', 'Utilities', 'Transport', 'Eating Out', 'Entertainment', 'Other'],
  income: ['Salary', 'Freelance', 'Other'],
}
const suggest = buildCategorySuggester([
  { type: 'expense', category: 'Transport', note: 'Shell gas' },
  { type: 'expense', category: 'Groceries', note: 'Costco' },
])
const parse = (text) => parseQuickEntry(text, { categories, suggest, now })
const day = (date) => date && `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`

describe('parseQuickEntry', () => {
  it('reads amount, category, note and date', () => {
    const r = parse('45 groceries costco yesterday')
    assert.equal(r.amount, 45)
    assert.equal(r.type, 'expense')
    assert.equal(r.category, 'Groceries')
    assert.equal(r.categorySource, 'named')
    assert.equal(r.note, 'Costco')
    assert.equal(day(r.date), '2026-12-13')
    assert.equal(r.date.getHours(), 17)
  })

  it('handles natural sentences and currency symbols', () => {
    const r = parse('Spent $12.50 on eating out at Tim Hortons')
    assert.equal(r.amount, 12.5)
    assert.equal(r.category, 'Eating Out')
    assert.equal(r.note, 'Tim hortons')
    assert.equal(r.date, null)
  })

  it('accepts comma decimals and thousands separators', () => {
    assert.equal(parse('12,50 coffee').amount, 12.5)
    assert.equal(parse('1,800 rent').amount, 1800)
  })

  it('falls back to history when no category is named', () => {
    const r = parse('60 shell')
    assert.equal(r.category, 'Transport')
    assert.equal(r.categorySource, 'history')
  })

  it('recognises income', () => {
    const r = parse('got paid 4200 salary on the 1st')
    assert.equal(r.type, 'income')
    assert.equal(r.category, 'Salary')
    assert.equal(r.amount, 4200)
    assert.equal(day(r.date), '2026-12-1')
    assert.equal(parse('received 300 refund').type, 'income')
    // An income category alone makes it income
    assert.equal(parse('500 freelance').type, 'income')
  })

  it('understands relative and named dates', () => {
    assert.equal(day(parse('20 lunch today').date), '2026-12-14')
    assert.equal(day(parse('20 lunch 3 days ago').date), '2026-12-11')
    assert.equal(day(parse('20 lunch two days ago').date), '2026-12-12')
    assert.equal(day(parse('20 lunch last friday').date), '2026-12-11')
    assert.equal(day(parse('20 lunch monday').date), '2026-12-14')
    assert.equal(day(parse('20 lunch last monday').date), '2026-12-7')
    assert.equal(day(parse('20 lunch dec 3').date), '2026-12-3')
    assert.equal(day(parse('20 lunch 3 dec').date), '2026-12-3')
    assert.equal(day(parse('20 lunch december 3rd').date), '2026-12-3')
    assert.equal(day(parse('20 lunch 2026-11-30').date), '2026-11-30')
    // A day still ahead this month means last month
    assert.equal(day(parse('20 lunch on the 20th').date), '2026-11-20')
    // A month still ahead this year means last year
    assert.equal(day(parse('20 lunch jan 5').date), '2026-1-5')
  })

  it('does not take the day number as the amount', () => {
    const r = parse('rent 1800 on the 1st')
    assert.equal(r.amount, 1800)
    assert.equal(day(r.date), '2026-12-1')
    assert.equal(parse('dec 3 50 groceries').amount, 50)
  })

  it('returns null without an amount', () => {
    assert.equal(parse('groceries yesterday'), null)
    assert.equal(parse(''), null)
  })
})
