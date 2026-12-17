import { useEffect } from 'react'

export interface ConfirmPreview {
  title: string
  subtitle?: string
  coverUrl?: string
}

export default function ConfirmSheet({
  open,
  title,
  description,
  preview,
  confirmLabel,
  cancelLabel = '取消',
  danger = true,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  description: string
  preview?: ConfirmPreview
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
  onConfirm: () => void | Promise<void>
  onCancel: () => void
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onCancel])

  if (!open) return null

  return (
    <div
      className="whoBack confirmBack"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
    >
      <div
        className="pfPanel confirmPanel"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheetGrab" />
        <div className="confirmHead">
          <div className="confirmTitle">{title}</div>
          <div className="confirmDesc">{description}</div>
        </div>
        {preview ? (
          <div className="confirmPreview">
            {preview.coverUrl ? (
              <span
                className="confirmThumb"
                style={{ backgroundImage: `url("${preview.coverUrl}")` }}
                aria-hidden="true"
              />
            ) : null}
            <div className="confirmPreviewText">
              <div className="confirmPreviewTitle">{preview.title}</div>
              {preview.subtitle ? <div className="confirmPreviewSub">{preview.subtitle}</div> : null}
            </div>
          </div>
        ) : null}
        <div className="confirmActions">
          <button
            type="button"
            className={danger ? 'confirmBtn danger' : 'confirmBtn'}
            onClick={() => void onConfirm()}
          >
            {confirmLabel}
          </button>
          <button type="button" className="confirmCancel" onClick={onCancel}>
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
