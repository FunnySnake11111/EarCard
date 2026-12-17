import { useEffect, useRef, useState } from 'react'
import ConfirmSheet from './ConfirmSheet'
import {
  deleteBrandSafe,
  formatBrandDisplayName,
  mergeBrandSafe,
  parseBrandInput,
  renameBrandSafe,
  type BrandRecord,
  type CardRecord,
} from './store'

export type BrandManageTarget =
  | { mode: 'single'; brandId: string }
  | { mode: 'all' }

function initialBrandParts(brand: BrandRecord): { zh: string; en: string } {
  if (brand.zhName || brand.enName) {
    return { zh: brand.zhName ?? '', en: brand.enName ?? '' }
  }
  const parsed = parseBrandInput(brand.name)
  return { zh: parsed.zhName ?? '', en: parsed.enName ?? '' }
}

function SingleBrandPanel({
  brand,
  brands,
  cards,
  busy,
  onSetBusy,
  onAskConfirm,
  onSwitchAll,
  onClose,
  onChanged,
}: {
  brand: BrandRecord
  brands: BrandRecord[]
  cards: CardRecord[]
  busy: boolean
  onSetBusy: (v: boolean) => void
  onAskConfirm: (
    action:
      | { kind: 'merge'; source: BrandRecord; target: BrandRecord; count: number }
      | { kind: 'delete'; brand: BrandRecord; count: number },
  ) => void
  onSwitchAll: () => void
  onClose: () => void
  onChanged: (toastMsg: string) => void | Promise<void>
}) {
  const init = initialBrandParts(brand)
  const [zhName, setZhName] = useState(init.zh)
  const [enName, setEnName] = useState(init.en)
  const [errorMsg, setErrorMsg] = useState('')

  const countForBrand = (brandId: string) =>
    cards.filter((c) => c.brandId === brandId && !c.deletedAt).length

  const previewDisplayName = formatBrandDisplayName(zhName, enName)
  const otherBrands = brands.filter((b) => b.id !== brand.id)
  const brandCardCount = countForBrand(brand.id)

  const submitRename = async () => {
    if (busy) return
    setErrorMsg('')
    onSetBusy(true)
    try {
      const res = await renameBrandSafe(brand.id, { zhName, enName })
      if (!res.ok) {
        if (res.reason === 'empty') {
          setErrorMsg('中文名和英文名请至少填写一项')
        } else if (res.reason === 'conflict' && res.conflict) {
          setErrorMsg(`已存在同名品牌「${res.conflict.name}」，请使用下方合并功能`)
        } else {
          setErrorMsg('未找到该品牌，请刷新重试')
        }
        return
      }
      await onChanged(`已更新品牌为「${res.brand.name}」`)
      onClose()
    } finally {
      onSetBusy(false)
    }
  }

  return (
    <>
      <div className="pfHead">
        <div>
          <div className="pfTitle">{brand.name}</div>
          <div className="pfSub">名下共 {brandCardCount} 张卡片</div>
        </div>
        <button type="button" className="btn ghost tiny" onClick={onClose} disabled={busy}>
          关闭
        </button>
      </div>

      <div className="bmSection">
        <div className="bmSecTitle">品牌名称（中文名 + 英文名）</div>
        <div className="bmNameGrid">
          <label className="bmField">
            <span className="bmFieldLabel">中文名</span>
            <input
              className="input bmInput"
              data-brand-zh-input
              value={zhName}
              onChange={(e) => {
                setZhName(e.target.value)
                if (errorMsg) setErrorMsg('')
              }}
              placeholder="如：声研"
              disabled={busy}
            />
          </label>
          <label className="bmField">
            <span className="bmFieldLabel">英文名</span>
            <input
              className="input bmInput"
              data-brand-en-input
              value={enName}
              onChange={(e) => {
                setEnName(e.target.value)
                if (errorMsg) setErrorMsg('')
              }}
              placeholder="如：Acoustic"
              disabled={busy}
            />
          </label>
        </div>
        <div className="bmPreviewLine">
          展示名称：{previewDisplayName || '未填写'} · 写卡填中文名或英文名均可自动归入
        </div>
        {errorMsg ? <div className="bmError">{errorMsg}</div> : null}
        <button
          type="button"
          className="bmSaveBtn"
          data-brand-save-btn
          disabled={busy || !previewDisplayName}
          onClick={() => void submitRename()}
        >
          保存名称
        </button>
      </div>

      {otherBrands.length ? (
        <div className="bmSection">
          <div className="bmSecTitle">合并到其他品牌</div>
          <div className="bmSecSub">把当前品牌下的卡片全部合并到已有品牌</div>
          <div className="bmMergeChips">
            {otherBrands.map((other) => (
              <button
                key={other.id}
                type="button"
                className="bmMergeChip"
                disabled={busy}
                onClick={() =>
                  onAskConfirm({
                    kind: 'merge',
                    source: brand,
                    target: other,
                    count: brandCardCount,
                  })
                }
              >
                并入「{other.name}」
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="bmSection">
        <div className="bmSecTitle">删除品牌</div>
        <button
          type="button"
          className="bmDangerBtn"
          data-brand-delete-btn
          disabled={busy}
          onClick={() =>
            onAskConfirm({
              kind: 'delete',
              brand,
              count: brandCardCount,
            })
          }
        >
          移除该品牌
        </button>
      </div>

      <button type="button" className="bmAllLink" disabled={busy} onClick={onSwitchAll}>
        管理全部品牌（共 {brands.length} 个） ›
      </button>
    </>
  )
}

export default function BrandManageSheet({
  target,
  brands,
  cards,
  onSwitchTarget,
  onClose,
  onChanged,
}: {
  target: BrandManageTarget | null
  brands: BrandRecord[]
  cards: CardRecord[]
  onSwitchTarget: (next: BrandManageTarget) => void
  onClose: () => void
  onChanged: (
    toastMsg: string,
    opts?: { removedBrandId?: string; mergedFromId?: string; mergedIntoId?: string },
  ) => void | Promise<void>
}) {
  const brand =
    target?.mode === 'single' ? brands.find((b) => b.id === target.brandId) ?? null : null

  const [busy, setBusy] = useState(false)
  const backdropArmedRef = useRef(false)
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'merge'; source: BrandRecord; target: BrandRecord; count: number }
    | { kind: 'delete'; brand: BrandRecord; count: number }
    | null
  >(null)

  useEffect(() => {
    if (!target || confirmAction) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [target, confirmAction, onClose])

  if (!target) return null

  const countForBrand = (brandId: string) =>
    cards.filter((c) => c.brandId === brandId && !c.deletedAt).length

  return (
    <>
      <div
        className="whoBack"
        onPointerDown={(e) => {
          backdropArmedRef.current = e.target === e.currentTarget
        }}
        onClick={(e) => {
          if (!busy && backdropArmedRef.current && e.target === e.currentTarget) {
            setConfirmAction(null)
            onClose()
          }
          backdropArmedRef.current = false
        }}
      >
        <div
          className="pfPanel bmPanel"
          role="dialog"
          aria-modal="true"
          aria-label={target.mode === 'single' ? '管理品牌' : '品牌库管理'}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sheetGrab" />
          {target.mode === 'single' && brand ? (
            <SingleBrandPanel
              key={`${brand.id}:${brand.updatedAt}`}
              brand={brand}
              brands={brands}
              cards={cards}
              busy={busy}
              onSetBusy={setBusy}
              onAskConfirm={setConfirmAction}
              onSwitchAll={() => {
                setConfirmAction(null)
                onSwitchTarget({ mode: 'all' })
              }}
              onClose={() => {
                setConfirmAction(null)
                onClose()
              }}
              onChanged={(msg) => onChanged(msg)}
            />
          ) : (
            <>
              <div className="pfHead">
                <div>
                  <div className="pfTitle">品牌库管理</div>
                  <div className="pfSub">点任一品牌可设置中文名 + 英文名、合并或移除</div>
                </div>
                <button
                  type="button"
                  className="btn ghost tiny"
                  onClick={() => {
                    setConfirmAction(null)
                    onClose()
                  }}
                >
                  完成
                </button>
              </div>

              {brands.length === 0 ? (
                <div className="bmEmpty">
                  品牌库暂无品牌，新建卡片时填写「耳机品牌」即可自动加入。
                </div>
              ) : (
                <div className="bmAllList">
                  {brands.map((b) => {
                    const count = countForBrand(b.id)
                    const bilingualSub =
                      b.zhName && b.enName
                        ? `中文：${b.zhName} · 英文：${b.enName}`
                        : b.zhName
                          ? '仅中文名（可补充英文名）'
                          : b.enName
                            ? '仅英文名（可补充中文名）'
                            : ''
                    return (
                      <button
                        key={b.id}
                        type="button"
                        className="bmBrandRow"
                        data-brand-manage-id={b.id}
                        onClick={() => {
                          setConfirmAction(null)
                          onSwitchTarget({ mode: 'single', brandId: b.id })
                        }}
                      >
                        <div className="bmBrandRowText">
                          <div className="bmBrandRowName">{b.name}</div>
                          <div className="bmBrandRowSub">
                            {count} 张卡片{bilingualSub ? ` · ${bilingualSub}` : ''}
                          </div>
                        </div>
                        <span className="bmBrandRowAct">管理 ›</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <ConfirmSheet
        open={Boolean(confirmAction)}
        title={
          confirmAction?.kind === 'merge'
            ? `将「${confirmAction.source.name}」合并到「${confirmAction.target.name}」？`
            : confirmAction?.kind === 'delete'
              ? `移除品牌「${confirmAction.brand.name}」？`
              : ''
        }
        description={
          confirmAction?.kind === 'merge'
            ? `「${confirmAction.source.name}」名下的 ${confirmAction.count} 张卡片将全部归入「${confirmAction.target.name}」，原品牌条目会被移除。`
            : confirmAction?.kind === 'delete'
              ? `仅移除品牌条目，名下 ${confirmAction.count} 张卡片会保留在「未分类」，不会被删除。`
              : ''
        }
        confirmLabel={confirmAction?.kind === 'merge' ? '确认合并' : '确认移除'}
        danger={confirmAction?.kind === 'delete'}
        onCancel={() => {
          if (!busy) setConfirmAction(null)
        }}
        onConfirm={async () => {
          if (!confirmAction || busy) return
          setBusy(true)
          try {
            if (confirmAction.kind === 'merge') {
              await mergeBrandSafe(confirmAction.source.id, confirmAction.target.id)
              setConfirmAction(null)
              await onChanged(`已合并到「${confirmAction.target.name}」`, {
                mergedFromId: confirmAction.source.id,
                mergedIntoId: confirmAction.target.id,
              })
              onClose()
            } else {
              await deleteBrandSafe(confirmAction.brand.id)
              setConfirmAction(null)
              await onChanged(`已移除品牌「${confirmAction.brand.name}」`, {
                removedBrandId: confirmAction.brand.id,
              })
              onClose()
            }
          } finally {
            setBusy(false)
          }
        }}
      />
    </>
  )
}
