import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildImportRows, detectColumns, parseCsv, parseDateCell, parseMoney } from '../src/entry/csv.js'

const day = (date) => date && `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, CRLF and a BOM', () => {
    const rows = parseCsv('﻿Date,Description,Amount\r\n2026-12-03,"COSTCO, #12 ""BIG""",-45.10\r\n\r\n')
    assert.deepEqual(rows, [
      ['Date', 'Description', 'Amount'],
      ['2026-12-03', 'COSTCO, #12 "BIG"', '-45.10'],
    ])
  })

  it('detects semicolon and tab separators', () => {
    assert.deepEqual(parseCsv('a;b;c\n1;2,5;3'), [['a', 'b', 'c'], ['1', '2,5', '3']])
    assert.deepEqual(parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']])
  })
})

describe('parseMoney', () => {
  it('reads common formats', () => {
    assert.equal(parseMoney('1,234.56'), 1234.56)
    assert.equal(parseMoney('-12.00'), -12)
    assert.equal(parseMoney('(12.00)'), -12)
    assert.equal(parseMoney('$12.00'), 12)
    assert.equal(parseMoney('12,50'), 12.5)
    assert.equal(parseMoney('1.234,56 €'), 1234.56)
    assert.equal(parseMoney('12.00 DR'), -12)
    assert.equal(parseMoney('12.00 CR'), 12)
    assert.equal(parseMoney('12.00-'), -12)
    assert.equal(parseMoney('CAD 5'), 5)
  })

  it('rejects text and empty cells', () => {
    assert.equal(parseMoney(''), null)
    assert.equal(parseMoney('POS 1234 COSTCO'), null)
    assert.equal(parseMoney('12/03/2026'), null)
  })
})

describe('parseDateCell', () => {
  it('reads ISO, slashed, compact and named dates', () => {
    assert.equal(day(parseDateCell('2026-12-03')), '2026-12-3')
    assert.equal(day(parseDateCell('2026/12/03 14:22')), '2026-12-3')
    assert.equal(day(parseDateCell('20261203')), '2026-12-3')
    assert.equal(day(parseDateCell('12/03/2026')), '2026-12-3')
    assert.equal(day(parseDateCell('03/12/2026', 'dmy')), '2026-12-3')
    assert.equal(day(parseDateCell('03.12.26', 'dmy')), '2026-12-3')
    assert.equal(day(parseDateCell('Dec 3, 2026')), '2026-12-3')
    assert.equal(day(parseDateCell('3 December 2026')), '2026-12-3')
    assert.equal(day(parseDateCell('03-Dec-2026')), '2026-12-3')
    assert.equal(parseDateCell('2026-02-30'), null)
    assert.equal(parseDateCell('Costco'), null)
  })
})

describe('detectColumns + buildImportRows', () => {
  it('maps a statement with one signed amount column', () => {
    const rows = parseCsv(
      'Transaction Date,Description,Amount,Balance\n' +
        '12/03/2026,POS COSTCO WHOLESALE #123,-45.10,1000.00\n' +
        '12/05/2026,PAYROLL ACME,2100.00,3100.00\n' +
        '12/15/2026,SHELL 5555,-60.00,3040.00\n'
    )
    const detected = detectColumns(rows)
    assert.equal(detected.hasHeader, true)
    assert.deepEqual(
      { date: detected.mapping.date, description: detected.mapping.description, amount: detected.mapping.amount },
      { date: 0, description: 1, amount: 2 }
    )
    assert.equal(detected.mapping.dateOrder, 'mdy')
    const { entries, skipped } = buildImportRows(rows, detected)
    assert.equal(skipped, 0)
    assert.deepEqual(
      entries.map((e) => [day(e.date), e.type, e.amount, e.note]),
      [
        ['2026-12-3', 'expense', 45.1, 'POS COSTCO WHOLESALE #123'],
        ['2026-12-5', 'income', 2100, 'PAYROLL ACME'],
        ['2026-12-15', 'expense', 60, 'SHELL 5555'],
      ]
    )
  })

  it('maps debit and credit columns and day-first dates', () => {
    const rows = parseCsv(
      'Date;Details;Money out;Money in\n' + '03/12/2026;Tesco;12,50;\n' + '25/11/2026;Salary;;2.000,00\n'
    )
    const detected = detectColumns(rows)
    assert.equal(detected.mapping.dateOrder, 'dmy')
    assert.equal(detected.mapping.amount, -1)
    assert.equal(detected.mapping.debit, 2)
    assert.equal(detected.mapping.credit, 3)
    const { entries } = buildImportRows(rows, detected)
    assert.deepEqual(
      entries.map((e) => [day(e.date), e.type, e.amount]),
      [
        ['2026-12-3', 'expense', 12.5],
        ['2026-11-25', 'income', 2000],
      ]
    )
  })

  it('works without a header row and flips credit card signs on request', () => {
    const rows = parseCsv('2026-12-01,Netflix,15.99\n2026-12-02,Payment thank you,-200\n')
    const detected = detectColumns(rows)
    assert.equal(detected.hasHeader, false)
    detected.mapping.positiveIsExpense = true
    const { entries } = buildImportRows(rows, detected)
    assert.deepEqual(entries.map((e) => [e.type, e.amount, e.note]), [
      ['expense', 15.99, 'Netflix'],
      ['income', 200, 'Payment thank you'],
    ])
  })

  it('skips unreadable rows and flags entries already in the household', () => {
    const rows = parseCsv(
      'Date,Description,Amount\n2026-12-03,Coffee,-4.50\n2026-12-03,Coffee,-4.50\nPending,Hotel,-90\n2026-12-04,Zero,0\n'
    )
    const existing = [{ type: 'expense', amount: 4.5, timestamp: new Date(2026, 11, 3, 8, 15) }]
    const { entries, skipped } = buildImportRows(rows, detectColumns(rows), existing)
    assert.equal(skipped, 2)
    assert.deepEqual(entries.map((e) => [e.line, e.duplicate]), [
      [2, true],
      [3, false],
    ])
  })
})
