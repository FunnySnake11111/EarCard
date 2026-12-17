import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

/**
 * 底部弹层，支持点背景或 Esc 关闭。
 */
export default function Sheet({
  title,
  hint,
  theme = 'light',
  modal = false,
  backLabel,
  onBack,
  onClose,
  topOverlay,
  children,
}: {
  title: string
  hint?: string
  theme?: 'light' | 'dark'
  modal?: boolean
  backLabel?: string
  onBack?: () => void
  onClose: () => void
  topOverlay?: ReactNode
  children: ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = dialogRef.current
    if (!modal || !dialog) return
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [modal])

  const content = (
    <div className={`sheet theme-${theme}`} role={modal ? undefined : 'dialog'} aria-label={modal ? undefined : title}>
      <div className="sheetGrab" />
      <div className="sheetHead">
        <div className="sheetHeadLeft">
          {onBack ? (
            <button type="button" className="btn small ghost sheetBackBtn" onClick={onBack}>
              ‹ {backLabel ?? '返回'}
            </button>
          ) : null}
          <div>
            <div className="sheetTitle">{title}</div>
            {hint ? <div className="sheetHint">{hint}</div> : null}
          </div>
        </div>
        <button type="button" className="btn small ghost" onClick={onClose}>
          完成
        </button>
      </div>
      <div className="sheetBody">{children}</div>
    </div>
  )

  if (modal) {
    return (
      <dialog
        ref={dialogRef}
        className={topOverlay ? 'sheetBack sheetDialog hasTopOverlay' : 'sheetBack sheetDialog'}
        aria-label={title}
        onCancel={(e) => { e.preventDefault(); onClose() }}
        onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      >
        {topOverlay}
        {content}
      </dialog>
    )
  }

  return (
    <div
      className={topOverlay ? 'sheetBack hasTopOverlay' : 'sheetBack'}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
      }}
      role="presentation"
    >
      {topOverlay}
      {content}
    </div>
  )
}
