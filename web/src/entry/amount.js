// Turns what someone typed in the amount box into a number.
// Accepts plain amounts ("12.50", "12,50", "1,234.56") and simple sums
// ("12.50+3.20", "3*4.99", "(20+5)/2"). Returns null when it isn't valid.

function normalizeNumber(text) {
  // "12,50" (comma as the decimal mark) -> "12.50"; "1,234.56" -> "1234.56"
  if (/^\d+,\d{1,2}$/.test(text)) return text.replace(',', '.')
  return text.replace(/,/g, '')
}

function tokenize(input) {
  const tokens = []
  const pattern = /\s*(\d[\d,]*(?:\.\d+)?|\.\d+|[-+*/()x×])\s*/gy
  let match
  let consumed = 0
  while ((match = pattern.exec(input)) !== null) {
    if (match[0] === '') break
    consumed = pattern.lastIndex
    const token = match[1]
    if (/^[\d.]/.test(token)) {
      const value = Number(normalizeNumber(token))
      if (!Number.isFinite(value)) return null
      tokens.push({ type: 'number', value })
    } else {
      tokens.push({ type: 'op', value: token === 'x' || token === '×' ? '*' : token })
    }
  }
  return consumed === input.length ? tokens : null
}

export function parseAmountExpression(raw) {
  const input = String(raw ?? '').replace(/[$€£₺₹¥\s]/g, '').trim()
  if (!input) return null
  const tokens = tokenize(input)
  if (!tokens || tokens.length === 0) return null

  let position = 0
  const peek = () => tokens[position]
  const next = () => tokens[position++]

  // expression := term (('+' | '-') term)*
  // term       := factor (('*' | '/') factor)*
  // factor     := number | '(' expression ')' | '-' factor
  function expression() {
    let value = term()
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = next().value
      const right = term()
      value = op === '+' ? value + right : value - right
    }
    return value
  }

  function term() {
    let value = factor()
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = next().value
      const right = factor()
      if (op === '/' && right === 0) throw new Error('divide by zero')
      value = op === '*' ? value * right : value / right
    }
    return value
  }

  function factor() {
    const token = next()
    if (!token) throw new Error('unexpected end')
    if (token.type === 'number') return token.value
    if (token.value === '(') {
      const value = expression()
      if (next()?.value !== ')') throw new Error('missing )')
      return value
    }
    if (token.value === '-') return -factor()
    throw new Error('unexpected token')
  }

  try {
    const value = expression()
    if (position !== tokens.length || !Number.isFinite(value)) return null
    return Math.round(value * 100) / 100
  } catch {
    return null
  }
}

// True when the text is a calculation rather than a single number
export function isExpression(raw) {
  return /\d\s*[-+*/x×]\s*[\d(.]/.test(String(raw ?? '').replace(/^\s*-/, ''))
}
