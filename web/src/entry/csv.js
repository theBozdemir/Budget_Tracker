// Reads a bank statement exported as CSV and turns its rows into entries.
// Everything here runs on the device: the file never leaves it.
import { normalizeText } from './suggest.js'

// Splits CSV text into rows of cells. Handles quoted cells (with commas,
// line breaks and "" escapes), a byte-order mark, CRLF line endings, and
// comma, semicolon or tab separators (picked from the first lines).
export function parseCsv(text) {
  const source = String(text ?? '').replace(/^﻿/, '')
  const delimiter = detectDelimiter(source)
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"'
          i += 1
        } else {
          quoted = false
        }
      } else {
        cell += char
      }
    } else if (char === '"' && cell.trim() === '') {
      quoted = true
      cell = ''
    } else if (char === delimiter) {
      row.push(cell.trim())
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1
      row.push(cell.trim())
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += char
    }
  }
  if (cell !== '' || row.length) {
    row.push(cell.trim())
    rows.push(row)
  }
  return rows.filter((cells) => cells.some((value) => value !== ''))
}

function detectDelimiter(text) {
  const sample = text.split(/\r?\n/).slice(0, 5).join('\n')
  const counts = [',', ';', '\t'].map((d) => [d, countOutsideQuotes(sample, d)])
  counts.sort((a, b) => b[1] - a[1])
  return counts[0][1] > 0 ? counts[0][0] : ','
}

function countOutsideQuotes(text, delimiter) {
  let count = 0
  let quoted = false
  for (const char of text) {
    if (char === '"') quoted = !quoted
    else if (char === delimiter && !quoted) count += 1
  }
  return count
}

// ---- Amounts ----

// "1,234.56", "-12.00", "(12.00)", "$12.00", "12,50", "1.234,56", "12.00 CR"
export function parseMoney(value) {
  let text = String(value ?? '').trim()
  if (!text) return null
  let negative = false
  if (/^\(.*\)$/.test(text)) {
    negative = true
    text = text.slice(1, -1)
  }
  if (/\b(dr|debit)\b\.?$/i.test(text)) {
    negative = true
    text = text.replace(/\b(dr|debit)\b\.?$/i, '')
  } else {
    text = text.replace(/\b(cr|credit)\b\.?$/i, '')
  }
  // Only currency signs, codes and spaces may sit around the number
  text = text.replace(/[$€£¥₹₺\s]|\b(cad|usd|eur|gbp|try|aud)\b/gi, '')
  if (/[^\d.,\-+]/.test(text)) return null
  if (text.startsWith('-') || text.endsWith('-')) {
    negative = !negative
    text = text.replace(/-/g, '')
  }
  text = text.replace(/\+/g, '')
  if (!/\d/.test(text)) return null

  const lastComma = text.lastIndexOf(',')
  const lastDot = text.lastIndexOf('.')
  if (lastComma > lastDot) {
    // Comma is the decimal mark when 1–2 digits follow it ("12,50", "1.234,56")
    const decimals = text.length - lastComma - 1
    text = decimals > 0 && decimals <= 2 ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '')
  } else {
    text = text.replace(/,/g, '')
  }
  if (!/^\d*\.?\d+$/.test(text)) return null
  const amount = Math.round(Number(text) * 100) / 100
  if (!Number.isFinite(amount)) return null
  return negative ? -amount : amount
}

// ---- Dates ----

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function makeDate(year, month, day) {
  if (year < 100) year += 2000
  const date = new Date(year, month - 1, day, 12, 0, 0)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return date
}

// order: 'mdy' or 'dmy' for dates like 03/12/2026. Entries get noon so time
// zones never move them to another day.
export function parseDateCell(value, order = 'mdy') {
  const text = String(value ?? '').trim().toLowerCase()
  if (!text) return null
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text)
  if (match) return makeDate(Number(match[1]), Number(match[2]), Number(match[3]))
  match = /^(\d{4})(\d{2})(\d{2})$/.exec(text)
  if (match) return makeDate(Number(match[1]), Number(match[2]), Number(match[3]))
  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/.exec(text)
  if (match) {
    const [first, second, year] = [Number(match[1]), Number(match[2]), Number(match[3])]
    return order === 'dmy' ? makeDate(year, second, first) : makeDate(year, first, second)
  }
  // "Dec 3, 2026", "3 Dec 2026", "03-Dec-2026"
  match = /^([a-z]{3,})\.?[\s-]+(\d{1,2}),?[\s-]+(\d{2}|\d{4})\b/.exec(text)
  if (match && MONTHS.includes(match[1].slice(0, 3))) {
    return makeDate(Number(match[3]), MONTHS.indexOf(match[1].slice(0, 3)) + 1, Number(match[2]))
  }
  match = /^(\d{1,2})[\s-]+([a-z]{3,})\.?,?[\s-]+(\d{2}|\d{4})\b/.exec(text)
  if (match && MONTHS.includes(match[2].slice(0, 3))) {
    return makeDate(Number(match[3]), MONTHS.indexOf(match[2].slice(0, 3)) + 1, Number(match[1]))
  }
  return null
}

// Looks at every date in a column: a first number over 12 means day first
export function detectDateOrder(values) {
  let dayFirst = 0
  let monthFirst = 0
  for (const value of values) {
    const match = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(String(value ?? '').trim())
    if (!match) continue
    if (Number(match[1]) > 12) dayFirst += 1
    if (Number(match[2]) > 12) monthFirst += 1
  }
  return dayFirst > monthFirst ? 'dmy' : 'mdy'
}

// ---- Columns ----

const HEADER_WORDS = {
  date: ['date', 'transaction date', 'posted date', 'posting date', 'trans date', 'value date', 'booking date'],
  description: ['description', 'details', 'payee', 'merchant', 'memo', 'name', 'narrative', 'transaction', 'reference', 'particulars'],
  amount: ['amount', 'transaction amount', 'value', 'amount cad', 'amount usd', 'cad', 'usd'],
  debit: ['debit', 'withdrawal', 'withdrawals', 'money out', 'paid out', 'debit amount', 'charges'],
  credit: ['credit', 'deposit', 'deposits', 'money in', 'paid in', 'credit amount', 'payments'],
}

function headerScore(header, field) {
  const text = normalizeText(header)
  if (!text) return 0
  let best = 0
  for (const word of HEADER_WORDS[field]) {
    if (text === word) best = Math.max(best, 3)
    else if (text.startsWith(word) || text.endsWith(word)) best = Math.max(best, 2)
    else if (text.includes(word)) best = Math.max(best, 1)
  }
  return best
}

function columnShare(rows, index, test) {
  const values = rows.map((row) => row[index]).filter((value) => value != null && value !== '')
  if (!values.length) return 0
  return values.filter(test).length / values.length
}

// Picks the date, description and amount columns (or debit and credit
// columns). Works with or without a header row.
export function detectColumns(rows) {
  const width = Math.max(0, ...rows.map((row) => row.length))
  const first = rows[0] || []
  const sample = rows.slice(1, 50)
  // A header row has no dates or amounts in it, but the rows under it do
  const hasHeader =
    first.length > 0 &&
    first.every((cell) => parseDateCell(cell) == null && parseMoney(cell) == null) &&
    sample.some((row) => row.some((cell) => parseDateCell(cell) != null))
  const body = hasHeader ? rows.slice(1) : rows
  const check = body.slice(0, 50)
  const headers = hasHeader ? first : first.map((_, i) => `Column ${i + 1}`)

  const pick = (field, test, taken) => {
    let best = -1
    let bestScore = 0
    for (let i = 0; i < width; i += 1) {
      if (taken.includes(i)) continue
      const share = columnShare(check, i, test)
      if (share < 0.6) continue
      const score = (hasHeader ? headerScore(headers[i] || '', field) * 10 : 0) + share
      if (score > bestScore) {
        best = i
        bestScore = score
      }
    }
    return best
  }

  const isDate = (value) => parseDateCell(value) != null || parseDateCell(value, 'dmy') != null
  const isMoney = (value) => parseMoney(value) != null && !isDate(value)
  const date = pick('date', isDate, [])
  const taken = [date]

  // Separate debit and credit columns: named that way, and each often empty
  let debit = -1
  let credit = -1
  if (hasHeader) {
    const named = (field) => {
      let found = -1
      let score = 0
      headers.forEach((header, i) => {
        const s = headerScore(header, field)
        if (!taken.includes(i) && s > score && columnShare(check, i, isMoney) >= 0.9) {
          found = i
          score = s
        }
      })
      return found
    }
    debit = named('debit')
    credit = named('credit')
    if (debit === credit) credit = -1
  }
  let amount = -1
  if (debit < 0 || credit < 0) {
    debit = -1
    credit = -1
    amount = pick('amount', isMoney, taken)
    taken.push(amount)
  } else {
    taken.push(debit, credit)
  }

  // Description: the column with the most varied text
  let description = -1
  let bestText = 0
  for (let i = 0; i < width; i += 1) {
    if (taken.includes(i)) continue
    const values = check.map((row) => row[i] || '').filter((value) => /[a-z]/i.test(value))
    const score = new Set(values).size + (hasHeader ? headerScore(headers[i] || '', 'description') * 100 : 0)
    if (values.length && score > bestText) {
      description = i
      bestText = score
    }
  }

  return {
    hasHeader,
    headers,
    mapping: {
      date,
      description,
      amount,
      debit,
      credit,
      dateOrder: detectDateOrder(body.map((row) => row[date])),
      // Credit card statements often list purchases as positive amounts
      positiveIsExpense: false,
    },
  }
}

// ---- Rows to entries ----

export function cleanDescription(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1000)
}

function dayKey(date) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

function duplicateKey(type, amount, date) {
  return `${type}|${Math.abs(amount).toFixed(2)}|${dayKey(date)}`
}

// Turns CSV rows into import candidates: { line, date, amount, type, note,
// duplicate }. Rows without a date or amount are counted in `skipped`.
// An entry is a duplicate when the household already has one of the same
// type, amount and day; two identical coffees in the file match two existing
// entries, not one.
export function buildImportRows(rows, { hasHeader, mapping }, existing = []) {
  const counts = new Map()
  for (const tx of existing) {
    const date = tx.timestamp?.toDate ? tx.timestamp.toDate() : new Date(tx.timestamp)
    if (Number.isNaN(date?.getTime?.())) continue
    const key = duplicateKey(tx.type, tx.amount, date)
    counts.set(key, (counts.get(key) || 0) + 1)
  }

  const entries = []
  let skipped = 0
  const body = hasHeader ? rows.slice(1) : rows
  body.forEach((row, index) => {
    const date = parseDateCell(row[mapping.date], mapping.dateOrder)
    let signed = null
    if (mapping.amount >= 0) {
      const value = parseMoney(row[mapping.amount])
      if (value != null) signed = mapping.positiveIsExpense ? -value : value
    } else {
      const out = parseMoney(row[mapping.debit])
      const into = parseMoney(row[mapping.credit])
      if (out) signed = -Math.abs(out)
      else if (into) signed = Math.abs(into)
    }
    if (!date || signed == null || signed === 0) {
      skipped += 1
      return
    }
    const type = signed < 0 ? 'expense' : 'income'
    const amount = Math.abs(signed)
    const key = duplicateKey(type, amount, date)
    const left = counts.get(key) || 0
    if (left > 0) counts.set(key, left - 1)
    entries.push({
      line: index + (hasHeader ? 2 : 1),
      date,
      amount,
      type,
      note: mapping.description >= 0 ? cleanDescription(row[mapping.description]) : '',
      duplicate: left > 0,
    })
  })
  return { entries, skipped }
}
