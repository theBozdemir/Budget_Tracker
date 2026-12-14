import { useMemo, useRef, useState } from 'react'
import { formatCurrency, toDate } from '../constants'
import { isExpression, parseAmountExpression } from '../entry/amount.js'
import { frequentCategories } from '../entry/frequent.js'
import { buildCategorySuggester } from '../entry/suggest.js'
import { firestoreErrorMessage } from '../firestoreErrors'
import { monthKeyOf } from '../months'
import { categoriesForHouseholdType } from '../services/categories'
import { addTransaction, updateTransaction } from '../services/transactions'

export function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// The last type and category used in a household, so the next entry starts there
function lastEntryKey(householdId) {
  return `entry.last.${householdId}`
}

function readLastEntry(householdId) {
  try {
    return JSON.parse(localStorage.getItem(lastEntryKey(householdId))) || {}
  } catch {
    return {}
  }
}

function saveLastEntry(householdId, value) {
  try {
    localStorage.setItem(lastEntryKey(householdId), JSON.stringify(value))
  } catch {
    // Only a convenience; nothing breaks without it
  }
}

function firstCategory(household, type) {
  return categoriesForHouseholdType(household, type)[0] || 'Other'
}

// Adds a new entry, or edits `transaction` when given.
// `prefill` ({ type, amount, category, note }) starts a new entry from an earlier one ("Add again").
// A prefill with `quick: true` comes from the one-line quick entry and may also carry a `date`.
export default function TransactionModal({
  household,
  user,
  profile,
  transaction,
  prefill,
  transactions = [],
  currency,
  defaultDate,
  onClose,
  onSaved,
  onAdded,
  onDelete,
  onCreateRecurring,
  onSaveFavorite,
}) {
  const editing = Boolean(transaction)
  // A prefill with a category is a copy of an earlier entry; one with only a
  // type (from the home-screen shortcut) is a fresh entry of that type
  const copying = Boolean(prefill?.category)
  const quick = Boolean(prefill?.quick)
  const start = useMemo(() => {
    if (transaction) return transaction
    if (copying) return prefill
    const last = readLastEntry(household.id)
    const type = prefill?.type || (last.type === 'income' ? 'income' : 'expense')
    const category = categoriesForHouseholdType(household, type).includes(last.category)
      ? last.category
      : firstCategory(household, type)
    return { ...(quick ? prefill : {}), type, category }
  }, [quick, transaction, prefill, copying, household])

  const [type, setType] = useState(start.type || 'expense')
  const [amount, setAmount] = useState(start.amount ? String(Math.abs(start.amount)) : '')
  const [category, setCategory] = useState(start.category || firstCategory(household, start.type || 'expense'))
  const [note, setNote] = useState(start.note || '')
  const [timestamp, setTimestamp] = useState(
    toLocalInputValue(transaction ? toDate(transaction.timestamp) : prefill?.date || defaultDate || new Date())
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [repeatMonthly, setRepeatMonthly] = useState(false)
  const [saveAsFavorite, setSaveAsFavorite] = useState(false)
  // Once someone picks a category themselves, suggestions stop changing it
  const [categoryChosen, setCategoryChosen] = useState(Boolean(transaction || copying))
  const [suggested, setSuggested] = useState(false)
  const [savedMessage, setSavedMessage] = useState('')
  const amountRef = useRef(null)
  const addAnother = useRef(false)

  const suggest = useMemo(() => buildCategorySuggester(transactions), [transactions])
  const typeCategories = categoriesForHouseholdType(household, type)
  // Keep an entry's old category selectable even if it was removed from the list since
  const categoryOptions =
    editing && type === transaction.type && !typeCategories.includes(transaction.category)
      ? [transaction.category, ...typeCategories]
      : typeCategories
  const frequent = useMemo(
    () => (editing ? [] : frequentCategories(transactions, type, categoriesForHouseholdType(household, type))),
    [editing, transactions, type, household]
  )
  const parsedAmount = parseAmountExpression(amount)
  const showTotal = isExpression(amount) && parsedAmount != null

  function chooseCategory(next) {
    setCategory(next)
    setCategoryChosen(true)
    setSuggested(false)
  }

  function handleTypeChange(nextType) {
    setType(nextType)
    setSuggested(false)
    if (editing && nextType === transaction.type) {
      setCategory(transaction.category)
      return
    }
    const fromNote = suggest(note, nextType, categoriesForHouseholdType(household, nextType))
    if (fromNote) {
      setCategory(fromNote.category)
      setSuggested(true)
    } else {
      setCategory(firstCategory(household, nextType))
    }
  }

  function handleNoteChange(value) {
    setNote(value)
    if (categoryChosen || editing) return
    const fromNote = suggest(value, type, typeCategories)
    if (fromNote) {
      setCategory(fromNote.category)
      setSuggested(true)
    } else if (suggested) {
      setSuggested(false)
    }
  }

  function resetForNext(saved) {
    setAmount('')
    setNote('')
    setRepeatMonthly(false)
    setSaveAsFavorite(false)
    setCategoryChosen(false)
    setSuggested(false)
    setSavedMessage(`✓ Saved ${saved.category} ${formatCurrency(saved.amount, currency)}`)
    amountRef.current?.focus()
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const another = addAnother.current
    addAnother.current = false
    if (!parsedAmount || parsedAmount <= 0) {
      setError('Enter a valid amount, like 12.50 or 12.50+3.20')
      return
    }
    const fields = {
      amount: parsedAmount,
      type,
      category,
      note: note.trim(),
      timestamp: new Date(timestamp),
    }
    setSaving(true)
    setError('')
    setSavedMessage('')
    try {
      if (editing) {
        await updateTransaction(transaction.id, fields, user.uid)
        onSaved({ ...fields, updatedAt: new Date(), updatedBy: user.uid })
        return
      }

      const createdByName = profile?.displayName || user.displayName || 'User'
      const entryMonth = monthKeyOf(fields.timestamp)
      const isDue = fields.timestamp <= new Date()
      let recurringId = null
      if (repeatMonthly && onCreateRecurring) {
        // A future date just sets up the template; its first entry is added on the day
        recurringId = await onCreateRecurring({
          householdId: household.id,
          type,
          amount: parsedAmount,
          category,
          note: fields.note,
          dayOfMonth: fields.timestamp.getDate(),
          startMonth: entryMonth,
          ...(isDue ? { lastPostedMonth: entryMonth } : {}),
          createdBy: user.uid,
          createdByName,
        })
      }
      if (!recurringId || isDue) {
        const added = await addTransaction({
          ...fields,
          householdId: household.id,
          createdBy: user.uid,
          createdByName,
          ...(recurringId ? { recurringId } : {}),
        })
        onAdded?.(added)
      }
      let favoriteFailed = false
      if (saveAsFavorite && onSaveFavorite) {
        try {
          await onSaveFavorite({ householdId: household.id, type, amount: parsedAmount, category, note: fields.note })
        } catch (err) {
          // The entry itself is saved; keep the form open so the reason is visible
          favoriteFailed = true
          setError(`Entry saved, but not added to favorites: ${err.message}`)
        }
      }
      saveLastEntry(household.id, { type, category })

      if (another || favoriteFailed) {
        resetForNext(fields)
      } else {
        onSaved?.()
      }
    } catch (err) {
      setError(firestoreErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    setError('')
    try {
      await onDelete()
    } catch (err) {
      setError(firestoreErrorMessage(err))
    } finally {
      setDeleting(false)
    }
  }

  const busy = saving || deleting

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{editing ? 'Edit Entry' : quick ? 'Check & Save' : copying ? 'Add Again' : 'Add Entry'}</h2>
        {editing && <p className="muted small modal-subtitle">Added by {transaction.createdByName}</p>}
        <form onSubmit={handleSubmit} className="stack">
          <div className="segmented">
            <button type="button" className={type === 'expense' ? 'active' : ''} onClick={() => handleTypeChange('expense')}>
              Expense
            </button>
            <button type="button" className={type === 'income' ? 'active' : ''} onClick={() => handleTypeChange('income')}>
              Income
            </button>
          </div>

          <label>
            Amount
            <input
              ref={amountRef}
              className="amount-input"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              autoFocus={!editing}
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
            {showTotal && (
              <span className="amount-total">= {formatCurrency(parsedAmount, currency)}</span>
            )}
          </label>

          <div className="category-field">
            <label htmlFor="entry-category">Category</label>
            {frequent.length > 0 && (
              <div className="category-quick" role="group" aria-label="Most used categories">
                {frequent.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={`chip-button${category === item ? ' active' : ''}`}
                    aria-pressed={category === item}
                    onClick={() => chooseCategory(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
            <select id="entry-category" value={category} onChange={(e) => chooseCategory(e.target.value)}>
              {categoryOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            {suggested && <span className="field-hint suggested-hint">✨ Suggested from earlier entries</span>}
          </div>

          <label>
            Note (optional)
            <input
              value={note}
              onChange={(e) => handleNoteChange(e.target.value)}
              placeholder="Store or what it was for, e.g. Costco"
            />
          </label>

          <label>
            Date & Time
            <input type="datetime-local" value={timestamp} onChange={(e) => setTimestamp(e.target.value)} required />
          </label>

          {!editing && onCreateRecurring && (
            <label className="checkbox-row repeat-row">
              <input type="checkbox" checked={repeatMonthly} onChange={(e) => setRepeatMonthly(e.target.checked)} />
              <span>
                Repeat every month
                {repeatMonthly && timestamp && <span className="muted small"> on day {new Date(timestamp).getDate()}</span>}
              </span>
            </label>
          )}
          {!editing && onSaveFavorite && (
            <label className="checkbox-row">
              <input type="checkbox" checked={saveAsFavorite} onChange={(e) => setSaveAsFavorite(e.target.checked)} />
              <span>⭐ Save as a one-tap favorite</span>
            </label>
          )}

          {savedMessage && <p className="success-text">{savedMessage}</p>}
          {error && <p className="error-text">{error}</p>}

          <div className="row-actions">
            <button type="button" className="btn" onClick={onClose} disabled={busy}>
              {savedMessage ? 'Done' : 'Cancel'}
            </button>
            <button className="btn primary" disabled={busy}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Save'}
            </button>
          </div>
          {!editing && (
            <button
              type="submit"
              className="link-btn save-another"
              disabled={busy}
              onClick={() => {
                addAnother.current = true
              }}
            >
              Save &amp; add another
            </button>
          )}
          {editing && onDelete && (
            <button type="button" className="btn danger full" onClick={handleDelete} disabled={busy}>
              {deleting ? 'Deleting...' : 'Delete Entry'}
            </button>
          )}
        </form>
      </div>
    </div>
  )
}
