import { useEffect, useState } from 'react'
import { listReviewersSafe, saveReviewerSafe } from './store'
import type { ReviewerRecord } from './store'

/** 选择评测人（恢复卡片、改归属时用）；可直接新建一条档案。 */
export default function ReviewerPick({
  title,
  hint,
  onPick,
  onClose,
}: {
  title: string
  hint?: string
  onPick: (reviewer: ReviewerRecord) => void | Promise<void>
  onClose: () => void
}) {
  const [rows, setRows] = useState<ReviewerRecord[]>([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () => {
    listReviewersSafe()
      .then(setRows)
      .catch(() => setRows([]))
  }

  useEffect(load, [])

  const create = async () => {
    const n = name.trim()
    if (!n || busy) return
    setBusy(true)
    try {
      const rv = await saveReviewerSafe({ name: n })
      await onPick(rv)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="whoBack" onClick={onClose} />
      <div className="pfPanel pkPanel" role="dialog" aria-label={title}>
        <div className="pfHead">
          <div>
            <div className="pfTitle">{title}</div>
            {hint ? <div className="pfSub">{hint}</div> : null}
          </div>
          <button className="btn ghost" onClick={onClose}>
            取消
          </button>
        </div>

        <div className="pfRows">
          {rows.map((rv) => (
            <button key={rv.id} className="pfRow pkRow" onClick={() => onPick(rv)}>
              <span className="whoAv">
                {rv.avatarUrl ? <img src={rv.avatarUrl} alt="" /> : (rv.name || '·').slice(0, 1)}
              </span>
              <span className="pfMain">
                <span className="pfName">{rv.name || '未命名评测人'}</span>
                <span className="pfMeta">选择后这张卡归到该身份</span>
              </span>
              <span className="pkArrow" aria-hidden />
            </button>
          ))}
          {rows.length === 0 ? <div className="pfEmpty">还没有评测人档案，在下面新建一个。</div> : null}
        </div>

        <div className="pkNew">
          <input
            className="input"
            value={name}
            placeholder="新评测人名字"
            onChange={(e) => setName(e.target.value)}
          />
          <button className="btn" disabled={!name.trim() || busy} onClick={create}>
            新建并选用
          </button>
        </div>
      </div>
    </>
  )
}
