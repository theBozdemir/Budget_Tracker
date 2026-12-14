// Turns one line like "45 groceries costco yesterday" (typed or spoken) into an
// entry: amount, type, category, date and note. Runs on the device; English words.
import { normalizeText } from './suggest.js'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }

// Words that mean money came in
const INCOME_WORDS = new Set(['income', 'salary', 'paycheck', 'payroll', 'received', 'refund', 'earned', 'bonus'])
// Words that only connect the sentence ("spent 20 on lunch at cafe")
const FILLER = new Set([
  'spent', 'spend', 'paid', 'pay', 'bought', 'buy', 'for', 'on', 'at', 'in', 'from', 'to', 'the', 'a', 'an',
  'of', 'my', 'some', 'dollars', 'dollar', 'bucks', 'buck', 'cad', 'usd', 'eur', 'got', 'and', 'expense', 'was',
])

function atTimeOf(day, reference) {
  const date = new Date(day)
  date.setHours(reference.getHours(), reference.getMinutes(), 0, 0)
  return date
}

function addDays(date, days) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

// A day-of-month like "the 5th": this month, or last month if that day is still ahead
function dayOfMonth(day, now) {
  if (day < 1 || day > 31) return null
  let date = new Date(now.getFullYear(), now.getMonth(), day)
  if (date.getDate() !== day || date > now) {
    date = new Date(now.getFullYear(), now.getMonth() - 1, day)
    if (date.getDate() !== day) return null
  }
  return date
}

// "dec 3" / "3 december": this year, or last year if that date is still ahead
function monthDay(monthIndex, day, now) {
  let date = new Date(now.getFullYear(), monthIndex, day)
  if (date.getMonth() !== monthIndex) return null
  if (date > addDays(now, 1)) date = new Date(now.getFullYear() - 1, monthIndex, day)
  return date
}

function monthIndexOf(word) {
  const index = MONTHS.indexOf(word.slice(0, 3))
  return index >= 0 && word.length >= 3 ? index : -1
}

// Finds a date phrase in the words and returns { date, used: Set(index) }
function findDate(words, now) {
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]
    const nextWord = words[i + 1]
    if (word === 'today' || word === 'tonight') return { date: now, used: [i] }
    if (word === 'yesterday') return { date: addDays(now, -1), used: [i] }
    if (word === 'tomorrow') return { date: addDays(now, 1), used: [i] }

    // "3 days ago", "two days ago", "1 week ago"
    const count = /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS[word]
    if (count && (nextWord === 'days' || nextWord === 'day') && words[i + 2] === 'ago') {
      return { date: addDays(now, -count), used: [i, i + 1, i + 2] }
    }
    if (count && (nextWord === 'weeks' || nextWord === 'week') && words[i + 2] === 'ago') {
      return { date: addDays(now, -7 * count), used: [i, i + 1, i + 2] }
    }

    // "last friday", "friday", "on monday": the most recent such day (today counts only without "last")
    const weekday = WEEKDAYS.indexOf(word === 'last' ? nextWord : word)
    if (weekday >= 0) {
      const isLast = word === 'last'
      let back = (now.getDay() - weekday + 7) % 7
      if (isLast && back === 0) back = 7
      return { date: addDays(now, -back), used: isLast ? [i, i + 1] : [i] }
    }

    // "1st", "15th", "the 3rd"
    const ordinal = /^(\d{1,2})(st|nd|rd|th)$/.exec(word)
    if (ordinal) {
      const monthAfter = nextWord ? monthIndexOf(nextWord) : -1
      if (monthAfter >= 0) {
        const date = monthDay(monthAfter, Number(ordinal[1]), now)
        if (date) return { date, used: [i, i + 1] }
      }
      const date = dayOfMonth(Number(ordinal[1]), now)
      if (date) return { date, used: [i] }
    }

    // "dec 3", "december 3rd"
    const month = monthIndexOf(word)
    if (month >= 0 && nextWord) {
      const day = /^(\d{1,2})(st|nd|rd|th)?$/.exec(nextWord)
      if (day) {
        const date = monthDay(month, Number(day[1]), now)
        if (date) return { date, used: [i, i + 1] }
      }
    }
    // "3 dec"
    if (/^\d{1,2}$/.test(word) && nextWord && monthIndexOf(nextWord) >= 0) {
      const date = monthDay(monthIndexOf(nextWord), Number(word), now)
      if (date) return { date, used: [i, i + 1] }
    }

    // "2026-12-03"
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(word)
    if (iso) {
      const date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
      if (date.getDate() === Number(iso[3])) return { date, used: [i] }
    }
  }
  return null
}

// Splits the raw text into words, keeping amounts like "12.50", "$12,50" and dates like "2026-12-03" whole
function splitWords(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[$€£₺₹¥]/g, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean)
}

function parseAmountWord(word) {
  if (/^\d+,\d{1,2}$/.test(word)) return Number(word.replace(',', '.'))
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(word)) return Number(word.replace(/,/g, ''))
  if (/^\d+(\.\d+)?$/.test(word)) return Number(word)
  return null
}

function singular(word) {
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2)
  if (word.endsWith('s') && word.length > 3) return word.slice(0, -1)
  return word
}

// Matches words against category names: "grocery" -> Groceries, "eating out" -> "Eating Out"
function findCategory(words, used, categories) {
  let best = null
  for (const category of categories) {
    const target = normalizeText(category).split(' ').map(singular)
    if (!target.length || !target[0]) continue
    for (let i = 0; i + target.length <= words.length; i += 1) {
      const span = words.slice(i, i + target.length)
      if (span.some((_, k) => used.has(i + k))) continue
      const matches = span.every((word, k) => {
        const w = singular(normalizeText(word))
        return w === target[k] || (target[k].length >= 5 && w.length >= 4 && target[k].startsWith(w))
      })
      if (matches && (!best || target.length > best.length)) {
        best = { category, indexes: span.map((_, k) => i + k), length: target.length }
      }
    }
  }
  return best
}

// categories: { expense: [...], income: [...] }; suggest: optional history-based
// suggester from suggest.js. Returns null when there's no amount.
export function parseQuickEntry(text, { categories, suggest, now = new Date() } = {}) {
  const words = splitWords(text)
  if (!words.length) return null
  const used = new Set()

  const dateMatch = findDate(words, now)
  if (dateMatch) dateMatch.used.forEach((i) => used.add(i))

  let amount = null
  for (let i = 0; i < words.length; i += 1) {
    if (used.has(i)) continue
    const value = parseAmountWord(words[i])
    if (value != null && value > 0) {
      amount = Math.round(value * 100) / 100
      used.add(i)
      break
    }
  }
  if (amount == null) return null

  const incomeWord = words.findIndex((word, i) => !used.has(i) && INCOME_WORDS.has(word))
  const expenseList = categories?.expense || []
  const incomeList = categories?.income || []

  // A category named in the sentence decides the type when no income word does
  const incomeCategory = findCategory(words, used, incomeList)
  const expenseCategory = findCategory(words, used, expenseList)
  let type = incomeWord >= 0 ? 'income' : 'expense'
  let categoryMatch = type === 'income' ? incomeCategory : expenseCategory
  if (!categoryMatch && type === 'expense' && incomeCategory && !expenseCategory) {
    type = 'income'
    categoryMatch = incomeCategory
  }
  if (categoryMatch) categoryMatch.indexes.forEach((i) => used.add(i))
  if (incomeWord >= 0) used.add(incomeWord)

  const noteWords = words.filter((word, i) => !used.has(i) && !FILLER.has(word))
  const note = noteWords.join(' ')

  let category = categoryMatch?.category || null
  let categorySource = category ? 'named' : null
  if (!category && suggest && note) {
    const suggestion = suggest(note, type, type === 'income' ? incomeList : expenseList)
    if (suggestion) {
      category = suggestion.category
      categorySource = 'history'
    }
  }

  return {
    amount,
    type,
    category,
    categorySource,
    date: dateMatch ? atTimeOf(dateMatch.date, now) : null,
    note: note ? note.charAt(0).toUpperCase() + note.slice(1) : '',
  }
}
