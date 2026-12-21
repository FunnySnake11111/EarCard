import { useEffect, useRef, useState } from 'react'
import ConfirmSheet from './ConfirmSheet'
import { processAvatarFile } from './media'
import {
  listReviewersSafe,
  saveReviewerSafe,
  deleteReviewerSafe,
  getActiveReviewerId,
  setActiveReviewerId,
  trashCardsByReviewerSafe,
  type ReviewerRecord,
} from './store'

type Editing = { id?: string; name: string; avatarUrl?: string } | null

const readAvatar = (f: File, cb: (url: string) => void) => {
  void processAvatarFile(f)
    .then(cb)
    .catch(() => {
      const r = new FileReader()
      r.onload = () => cb(String(r.result))
      r.readAsDataURL(f)
    })
}

export default function Profiles({
  onClose,
  seed,
}: {
  onClose: () => void
  seed?: boolean
}) {
  const [rvs, setRvs] = useState<ReviewerRecord[] | null>(null)
  const [editing, setEditing] = useState<Editing>(null)
  const [pendingDelete, setPendingDelete] = useState<{ id: string; label: string } | null>(null)
  const [notice, setNotice] = useState('')
  const busy = useRef(false)

  const refresh = async () => {
    const r = await listReviewersSafe()
    setRvs(r)
    return r
  }

  useEffect(() => {
    ;(async () => {
      const r = await refresh()
      if (seed && r.length === 0) {
        await saveReviewerSafe({ name: '示例评测人' })
        await refresh()
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const commit = async () => {
    if (!editing || busy.current) return
    if (!editing.name.trim()) return
    busy.current = true
    await saveReviewerSafe({
      id: editing.id,
      name: editing.name.trim(),
      avatarUrl: editing.avatarUrl,
    })
    busy.current = false
    setEditing(null)
    await refresh()
  }

  const confirmDelete = async () => {
    if (!pendingDelete) return
    const { id, label } = pendingDelete
    const n = await trashCardsByReviewerSafe(id, label)
    await deleteReviewerSafe(id)
    if (getActiveReviewerId() === id) setActiveReviewerId('')
    setPendingDelete(null)
    await refresh()
    if (n > 0) setNotice(`已将「${label}」名下的 ${n} 张卡移入回收站`)
  }

  return (
    <div className="pfBack" onClick={onClose}>
      <div className="pfPanel" onClick={(e) => e.stopPropagation()}>
        <div className="sheetGrab" />
        <div className="pfHead">
          <div>
            <div className="pfTitle">评测人档案</div>
            <div className="pfSub">建一次，写评测时一键带入名字和头像</div>
          </div>
          <button className="pfClose" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <div className="pfBody">
          {notice ? <div className="pfNotice">{notice}</div> : null}
          {editing ? (
            <div className="pfEdit">
              <div className="fieldLabel">名字</div>
              <input
                className="input"
                placeholder="输入你的署名或昵称"
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
              <div className="fieldLabel">头像</div>
              <div className="pfAvatarRow">
                {editing.avatarUrl ? (
                  <img className="pfAvatar" src={editing.avatarUrl} alt="" />
                ) : (
                  <div className="pfAvatar pfAvatarEmpty">
                    {(editing.name || '?').slice(0, 1)}
                  </div>
                )}
                <label className="btn ghost pfUpload">
                  上传头像
                  <input
                    className="fileInput"
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) readAvatar(f, (url) => setEditing({ ...editing, avatarUrl: url }))
                      e.target.value = ''
                    }}
                  />
                </label>
                {editing.avatarUrl ? (
                  <button
                    className="btn ghost"
                    onClick={() => setEditing({ ...editing, avatarUrl: undefined })}
                  >
                    清除
                  </button>
                ) : null}
              </div>
              <div className="pfEditBtns">
                <button className="btn ghost" onClick={() => setEditing(null)}>
                  取消
                </button>
                <button className="btn" onClick={commit}>
                  保存
                </button>
              </div>
            </div>
          ) : null}

          {rvs?.length ? (
            rvs.map((r) => (
              <div className="pfRow" key={r.id}>
                {r.avatarUrl ? (
                  <img className="pfAvatar" src={r.avatarUrl} alt="" />
                ) : (
                  <div className="pfAvatar pfAvatarEmpty">{(r.name || '?').slice(0, 1)}</div>
                )}
                <div className="pfMain">
                  <div className="pfName">{r.name || '未命名'}</div>
                  <div className="pfMeta">{r.avatarUrl ? '带头像' : '无头像'}</div>
                </div>
                <div className="pfActs">
                  <button
                    className="pfAct"
                    onClick={() => setEditing({ id: r.id, name: r.name, avatarUrl: r.avatarUrl })}
                  >
                    编辑
                  </button>
                  <button className="pfAct danger" onClick={() => setPendingDelete({ id: r.id, label: r.name })}>
                    删除
                  </button>
                </div>
              </div>
            ))
          ) : (
            <p className="pfEmpty">还没有评测人档案。点下面的按钮建一条，或在卡片署名弹层里点「存入档案」。</p>
          )}

          <button className="pfAdd" onClick={() => setEditing({ name: '', avatarUrl: undefined })}>
            ＋ 新建评测人档案
          </button>
        </div>
      </div>

      <ConfirmSheet
        open={Boolean(pendingDelete)}
        title={pendingDelete ? `删除评测人「${pendingDelete.label}」？` : '删除评测人？'}
        description="该评测人名下的卡片会一起进入回收站，恢复时需要重新选择评测人。"
        confirmLabel="删除评测人"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  )
}
