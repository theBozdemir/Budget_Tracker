import { useEffect, useMemo, useRef, useState } from 'react'
import { parseQuickEntry } from '../entry/quick.js'
import { buildCategorySuggester } from '../entry/suggest.js'
import { categoriesForHouseholdType } from '../services/categories'

function speechRecognition() {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

// One line to add an entry: "45 groceries yesterday", typed or spoken.
// The result opens in the Add form so it can be checked before saving.
export default function QuickEntry({ household, transactions, onParsed }) {
  const [text, setText] = useState('')
  const [hint, setHint] = useState('')
  const [listening, setListening] = useState(false)
  const recognition = useRef(null)
  const Recognition = speechRecognition()

  const suggest = useMemo(() => buildCategorySuggester(transactions), [transactions])
  const categories = useMemo(
    () => ({
      expense: categoriesForHouseholdType(household, 'expense'),
      income: categoriesForHouseholdType(household, 'income'),
    }),
    [household]
  )

  useEffect(() => () => recognition.current?.abort(), [])

  function submit(value) {
    const parsed = parseQuickEntry(value, { categories, suggest })
    if (!parsed) {
      setHint('Start with an amount, like "45 groceries yesterday".')
      return
    }
    setHint('')
    setText('')
    onParsed({ ...parsed, quick: true })
  }

  function startListening() {
    if (listening) {
      recognition.current?.stop()
      return
    }
    const recognizer = new Recognition()
    recognizer.lang = navigator.language || 'en-US'
    recognizer.interimResults = true
    recognizer.maxAlternatives = 1
    let finalText = ''
    recognizer.onresult = (event) => {
      const heard = Array.from(event.results)
        .map((result) => result[0].transcript)
        .join(' ')
      setText(heard)
      if (event.results[event.results.length - 1].isFinal) finalText = heard
    }
    recognizer.onerror = (event) => {
      setHint(
        event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'Microphone access is off. Allow it in your browser or device settings.'
          : event.error === 'no-speech'
            ? "Didn't catch that. Try again."
            : 'Voice input stopped. You can type instead.'
      )
    }
    recognizer.onend = () => {
      setListening(false)
      recognition.current = null
      if (finalText) submit(finalText)
    }
    recognition.current = recognizer
    setHint('')
    setText('')
    setListening(true)
    try {
      recognizer.start()
    } catch {
      setListening(false)
      setHint('Voice input is not available right now. You can type instead.')
    }
  }

  return (
    <form
      className="quick-entry"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim()) submit(text)
      }}
    >
      <div className="quick-entry-row">
        <input
          type="text"
          enterKeyHint="go"
          autoComplete="off"
          aria-label="Quick entry"
          placeholder={listening ? 'Listening…' : '45 groceries yesterday'}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            if (hint) setHint('')
          }}
        />
        {Recognition && (
          <button
            type="button"
            className={`quick-entry-mic${listening ? ' listening' : ''}`}
            aria-label={listening ? 'Stop listening' : 'Say an entry'}
            aria-pressed={listening}
            title={listening ? 'Stop listening' : 'Say an entry'}
            onClick={startListening}
          >
            🎤
          </button>
        )}
        <button type="submit" className="btn small primary" disabled={!text.trim()}>
          Add
        </button>
      </div>
      {hint && <p className="quick-entry-hint">{hint}</p>}
    </form>
  )
}
