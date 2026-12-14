import { useEffect, useRef } from 'react'

// A short message at the bottom of the screen, with an optional action such as Undo
export default function Toast({ message, actionLabel, onAction, onClose, duration = 5000 }) {
  // Keep the latest onClose without restarting the timer on every render
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const timer = setTimeout(() => close.current(), duration)
    return () => clearTimeout(timer)
  }, [message, duration])

  return (
    <div className="toast" role="status" aria-live="polite">
      <span>{message}</span>
      {actionLabel && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            onAction()
            onClose()
          }}
        >
          {actionLabel}
        </button>
      )}
    </div>
  )
}
