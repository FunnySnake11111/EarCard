import { useEffect, useState } from 'react'
import { deleteCardSafe, getCardPreviewCover, listTrashSafe } from './store'
import type { CardRecord } from './store'
import ConfirmSheet from './ConfirmSheet'

/** 回收站：列出已删除的卡，可恢复（恢复时必须重新选评测人）或彻底删除。 */
export default function TrashPanel({
  onClose,
  onRestore,
  onEmpty,
  refreshKey,
}: {
  onClose: () => void
  onRestore: (rec: CardRecord) => void
  onEmpty: () => Promise<void> | void
  refreshKey: number
}) {
  const [rows, setRows] = useState<CardRecord[] | null>(null)
  const [confirmTarget, setConfirmTarget] = useState<CardRecord | 'empty' | null>(null)

  const load = () => {
    listTrashSafe()
      .then(setRows)
      .catch(() => setRows([]))
  }

  useEffect(load, [refreshKey])

  return (
    <>
      <div className="whoBack" onClick={onClose} />
      <div className="pfPanel trPanel" role="dialog" aria-label="回收站">
        <div className="sheetGrab" />
        <div className="pfHead">
          <div>
            <div className="pfTitle">回收站</div>
            <div className="pfSub">{rows ? `${rows.length} 张 · 恢复后需要重新选择评测人` : '读取中…'}</div>
          </div>
          <button className="btn ghost tiny" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="pfRows">
          {rows && rows.length === 0 ? <div className="pfEmpty">回收站是空的。</div> : null}
          {rows?.map((rec) => (
            <div key={rec.id} className="trRow">
              <span className="trThumb" style={{ backgroundImage: `url(${getCardPreviewCover(rec)})` }} />
              <span className="pfMain">
                <span className="pfName">{rec.title}</span>
                <span className="pfMeta">
                  原归属：{rec.trashedReviewerName || '未指定'} · 删除于 {fmtDay(rec.deletedAt)}
                </span>
              </span>
              <span className="trBtns">
                <button className="btn ghost tiny" onClick={() => onRestore(rec)}>
                  恢复
                </button>
                <button
                  className="btn ghost tiny danger"
                  onClick={() => setConfirmTarget(rec)}
                >
                  彻底删除
                </button>
              </span>
            </div>
          ))}
        </div>

        <div className="trFoot">
          <button
            className="btn ghost danger"
            disabled={!rows || rows.length === 0}
            onClick={() => {
              if (!rows || rows.length === 0) return
              setConfirmTarget('empty')
            }}
          >
            清空回收站
          </button>
        </div>
      </div>

      <ConfirmSheet
        open={Boolean(confirmTarget)}
        title={confirmTarget === 'empty' ? '清空回收站？' : '彻底删除这张卡？'}
        description={
          confirmTarget === 'empty'
            ? `将永久删除回收站内的 ${rows?.length ?? 0} 张卡片，无法恢复。`
            : '彻底删除后无法再从回收站找回。'
        }
        preview={
          confirmTarget && confirmTarget !== 'empty'
            ? {
                title: confirmTarget.title,
                subtitle: `原归属：${confirmTarget.trashedReviewerName || '未指定'}`,
                coverUrl: getCardPreviewCover(confirmTarget) || undefined,
              }
            : undefined
        }
        confirmLabel={confirmTarget === 'empty' ? '清空全部' : '彻底删除'}
        onConfirm={async () => {
          if (confirmTarget === 'empty') {
            await onEmpty()
          } else if (confirmTarget) {
            await deleteCardSafe(confirmTarget.id)
          }
          setConfirmTarget(null)
          load()
        }}
        onCancel={() => setConfirmTarget(null)}
      />
    </>
  )
}

function fmtDay(ts?: number) {
  if (!ts) return '—'
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`
}
