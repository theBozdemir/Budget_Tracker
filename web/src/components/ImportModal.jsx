import { useEffect, useMemo, useState } from 'react'
import { formatCurrency } from '../constants'
import { buildImportRows, detectColumns, parseCsv } from '../entry/csv.js'
import { buildCategorySuggester } from '../entry/suggest.js'
import { categoriesForHouseholdType } from '../services/categories'
import { addTransactions } from '../services/transactions'

const MAX_FILE_BYTES = 5 * 1024 * 1024

function fallbackCategory(household, type) {
  const list = categoriesForHouseholdType(household, type)
  return list.includes('Other') ? 'Other' : list[0] || 'Other'
}

function shortDate(date) {
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

// Imports entries from a bank statement exported as CSV. The file is read on
// the device; only the entries left ticked are saved.
export default function ImportModal({ household, user, profile, transactions, currency, onClose, onImported }) {
  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState(null)
  const [detected, setDetected] = useState(null)
  const [picked, setPicked] = useState({}) // line -> true/false, when changed by hand
  const [categories, setCategories] = useState({}) // line -> category, when changed by hand
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, saving])

  const suggest = useMemo(() => buildCategorySuggester(transactions), [transactions])

  const result = useMemo(
    () => (rows && detected ? buildImportRows(rows, detected, transactions) : { entries: [], skipped: 0 }),
    [rows, detected, transactions]
  )

  const entries = useMemo(
    () =>
      result.entries.map((entry) => {
        const allowed = categoriesForHouseholdType(household, entry.type)
        const suggested = entry.note ? suggest(entry.note, entry.type, allowed) : null
        const chosen = categories[entry.line]
        return {
          ...entry,
          category: chosen && allowed.includes(chosen) ? chosen : suggested?.category || fallbackCategory(household, entry.type),
          suggested: Boolean(suggested) && !chosen,
          selected: picked[entry.line] ?? !entry.duplicate,
        }
      }),
    [result, household, suggest, categories, picked]
  )

  const selected = entries.filter((entry) => entry.selected)
  const duplicates = entries.filter((entry) => entry.duplicate).length
  const mapping = detected?.mapping
  const separateColumns = mapping ? mapping.amount < 0 : false

  async function handleFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    if (file.size > MAX_FILE_BYTES) {
      setError('That file is too large. Export a shorter date range from your bank.')
      return
    }
    try {
      const parsed = parseCsv(await file.text())
      const columns = detectColumns(parsed)
      if (columns.mapping.date < 0 || (columns.mapping.amount < 0 && columns.mapping.debit < 0)) {
        setError("Couldn't find dates and amounts in this file. Make sure it's a CSV export from your bank.")
        return
      }
      setFileName(file.name)
      setRows(parsed)
      setDetected(columns)
      setPicked({})
      setCategories({})
    } catch (err) {
      setError(`Couldn't read that file: ${err.message}`)
    }
  }

  function changeMapping(changes) {
    setDetected((prev) => ({ ...prev, mapping: { ...prev.mapping, ...changes } }))
    setPicked({})
  }

  function setAll(value) {
    setPicked(Object.fromEntries(entries.map((entry) => [entry.line, value])))
  }

  async function handleImport() {
    if (!selected.length) return
    setSaving(true)
    setError('')
    try {
      const createdByName = profile?.displayName || user.displayName || 'User'
      const added = await addTransactions(
        selected.map((entry) => ({
          householdId: household.id,
          amount: entry.amount,
          type: entry.type,
          category: entry.category,
          note: entry.note,
          timestamp: entry.date,
          createdBy: user.uid,
          createdByName,
        }))
      )
      onImported(added)
    } catch (err) {
      setError(err.message || 'Import failed. Nothing was saved from the batch that failed.')
      setSaving(false)
    }
  }

  const columnOptions = (detected?.headers || []).map((header, index) => (
    <option key={index} value={index}>
      {header || `Column ${index + 1}`}
    </option>
  ))

  return (
    <div className="modal-backdrop" onClick={saving ? undefined : onClose}>
      <div
        className="modal import-modal"
        role="dialog"
        aria-label="Import from your bank"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-modal-header">
          <h2>Import from your bank</h2>
          <button type="button" className="popover-close" onClick={onClose} disabled={saving} aria-label="Close">
            ×
          </button>
        </div>

        {!rows && (
          <div className="import-start">
            <ol className="import-steps">
              <li>On your bank's website, download your transactions as a <strong>CSV</strong> file.</li>
              <li>Choose the file here. You'll check every entry before anything is saved.</li>
            </ol>
            <p className="muted small">The file is read on this device. Only the entries you import are saved.</p>
            <label className="btn primary import-file">
              Choose CSV file
              <input type="file" accept=".csv,text/csv,text/plain" onChange={handleFile} />
            </label>
          </div>
        )}

        {rows && mapping && (
          <>
            <p className="import-summary">
              <strong>{fileName}</strong>: {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
              {duplicates > 0 && ` · ${duplicates} already added`}
              {result.skipped > 0 && ` · ${result.skipped} ${result.skipped === 1 ? 'row' : 'rows'} skipped (no date or amount)`}
            </p>

            <details className="import-columns">
              <summary>Columns and format</summary>
              <div className="import-columns-grid">
                <label>
                  Date
                  <select value={mapping.date} onChange={(e) => changeMapping({ date: Number(e.target.value) })}>
                    {columnOptions}
                  </select>
                </label>
                <label>
                  Date format
                  <select value={mapping.dateOrder} onChange={(e) => changeMapping({ dateOrder: e.target.value })}>
                    <option value="mdy">Month/Day (12/31)</option>
                    <option value="dmy">Day/Month (31/12)</option>
                  </select>
                </label>
                <label>
                  Description
                  <select
                    value={mapping.description}
                    onChange={(e) => changeMapping({ description: Number(e.target.value) })}
                  >
                    <option value={-1}>None</option>
                    {columnOptions}
                  </select>
                </label>
                <label>
                  Amounts
                  <select
                    value={separateColumns ? 'split' : 'one'}
                    onChange={(e) =>
                      changeMapping(
                        e.target.value === 'split'
                          ? { amount: -1, debit: mapping.debit >= 0 ? mapping.debit : 0, credit: mapping.credit >= 0 ? mapping.credit : 0 }
                          : { amount: mapping.amount >= 0 ? mapping.amount : Math.max(mapping.debit, 0) }
                      )
                    }
                  >
                    <option value="one">One column</option>
                    <option value="split">Money out / money in columns</option>
                  </select>
                </label>
                {separateColumns ? (
                  <>
                    <label>
                      Money out
                      <select value={mapping.debit} onChange={(e) => changeMapping({ debit: Number(e.target.value) })}>
                        {columnOptions}
                      </select>
                    </label>
                    <label>
                      Money in
                      <select value={mapping.credit} onChange={(e) => changeMapping({ credit: Number(e.target.value) })}>
                        {columnOptions}
                      </select>
                    </label>
                  </>
                ) : (
                  <label>
                    Amount
                    <select value={mapping.amount} onChange={(e) => changeMapping({ amount: Number(e.target.value) })}>
                      {columnOptions}
                    </select>
                  </label>
                )}
              </div>
              {!separateColumns && (
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={mapping.positiveIsExpense}
                    onChange={(e) => changeMapping({ positiveIsExpense: e.target.checked })}
                  />
                  Positive amounts are spending (credit card statements)
                </label>
              )}
            </details>

            {entries.length > 0 ? (
              <>
                <div className="import-toolbar">
                  <span className="muted small">
                    {selected.length} of {entries.length} selected
                  </span>
                  <span>
                    <button type="button" className="link-button" onClick={() => setAll(true)}>
                      All
                    </button>
                    {' · '}
                    <button type="button" className="link-button" onClick={() => setAll(false)}>
                      None
                    </button>
                  </span>
                </div>
                <ul className="import-list">
                  {entries.map((entry) => (
                    <li key={entry.line} className={`import-row${entry.selected ? '' : ' unselected'}`}>
                      <input
                        type="checkbox"
                        aria-label={`Import ${entry.note || 'entry'} on ${shortDate(entry.date)}`}
                        checked={entry.selected}
                        onChange={(e) => setPicked((prev) => ({ ...prev, [entry.line]: e.target.checked }))}
                      />
                      <div className="import-row-main">
                        <div className="import-row-top">
                          <span className="import-note" title={entry.note}>
                            {entry.note || '(no description)'}
                          </span>
                          <strong className={entry.type === 'income' ? 'positive' : 'negative'}>
                            {entry.type === 'income' ? '+' : '−'}
                            {formatCurrency(entry.amount, currency)}
                          </strong>
                        </div>
                        <div className="import-row-bottom">
                          <span className="muted small">{shortDate(entry.date)}</span>
                          {entry.duplicate && <span className="import-badge">Already added</span>}
                          <select
                            aria-label="Category"
                            value={entry.category}
                            className={entry.suggested ? 'suggested' : undefined}
                            onChange={(e) => {
                              const value = e.target.value
                              setCategories((prev) => ({ ...prev, [entry.line]: value }))
                            }}
                          >
                            {categoriesForHouseholdType(household, entry.type).map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="muted">No entries found with these columns. Check "Columns and format" above.</p>
            )}
          </>
        )}

        {error && <p className="error-text">{error}</p>}

        <div className="row-actions">
          {rows && (
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => {
                setRows(null)
                setDetected(null)
                setFileName('')
              }}
            >
              Other file
            </button>
          )}
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          {rows && (
            <button type="button" className="btn primary" disabled={saving || !selected.length} onClick={handleImport}>
              {saving ? 'Importing…' : `Import ${selected.length}`}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
