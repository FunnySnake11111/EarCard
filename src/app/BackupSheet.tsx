import { useEffect, useRef, useState } from 'react'
import {
  createBackupArchive,
  exportBackupToPlatform,
  formatBytes,
  inspectBackupFile,
  isBackupNative,
  restoreBackup,
  saveNativeBackupToDevice,
  shareNativeBackup,
  type BackupStats,
  type ParsedBackup,
} from './backup'
import ConfirmSheet from './ConfirmSheet'
import { getStorageStatsSafe, migrateLegacyCardsSafe, type StorageStats } from './store'

function fmtDateTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export default function BackupSheet({
  onRestored,
  onToast,
}: {
  onRestored: (message: string) => void
  onToast: (message: string) => void
}) {
  const [stats, setStats] = useState<StorageStats | null>(null)
  const [busyText, setBusyText] = useState('')
  const [busyPct, setBusyPct] = useState(0)
  const [migrating, setMigrating] = useState(false)
  const [lastExport, setLastExport] = useState<{
    filename: string
    size: number
    stats: BackupStats
    nativePath?: string
  } | null>(null)
  const [parsed, setParsed] = useState<ParsedBackup | null>(null)
  const [restoreMode, setRestoreMode] = useState<'merge' | 'overwrite'>('merge')
  const [restoreSettings, setRestoreSettings] = useState(true)
  const [confirmOverwrite, setConfirmOverwrite] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const refreshStats = () => {
    getStorageStatsSafe()
      .then(setStats)
      .catch(() => setStats(null))
  }

  useEffect(() => {
    refreshStats()
  }, [])

  const isBusy = Boolean(busyText) || migrating

  const handleMigrate = async () => {
    if (isBusy) return
    setErrorMsg('')
    setMigrating(true)
    setBusyText('正在压缩并拆分旧卡大图…')
    setBusyPct(0)
    try {
      const done = await migrateLegacyCardsSafe((cur, total) => {
        setBusyText(`正在优化旧卡 (${cur}/${total})…`)
        setBusyPct(Math.round((cur / Math.max(1, total)) * 100))
      })
      refreshStats()
      onToast(done > 0 ? `已优化 ${done} 项图片存储` : '当前数据已是最优结构')
    } catch (e) {
      setErrorMsg(`存储优化失败：${(e as Error).message}`)
    } finally {
      setMigrating(false)
      setBusyText('')
      setBusyPct(0)
    }
  }

  const handleExport = async () => {
    if (isBusy) return
    setErrorMsg('')
    setBusyText('准备打包备份…')
    setBusyPct(5)
    try {
      const archive = await createBackupArchive((stage, pct) => {
        setBusyText(stage)
        setBusyPct(pct)
      })
      const out = await exportBackupToPlatform(archive.blob, archive.filename, (stage, pct) => {
        setBusyText(stage)
        setBusyPct(pct)
      })
      setLastExport({
        filename: archive.filename,
        size: archive.blob.size,
        stats: archive.stats,
        nativePath: out.nativePath,
      })
      if (out.downloaded) {
        onToast('备份文件已开始下载')
      } else {
        onToast('备份已生成，请保存到文件或分享')
      }
      refreshStats()
    } catch (e) {
      setErrorMsg(`导出备份失败：${(e as Error).message}`)
    } finally {
      setBusyText('')
      setBusyPct(0)
    }
  }

  const handleSaveNative = async () => {
    if (!lastExport?.nativePath) return
    setErrorMsg('')
    try {
      const res = await saveNativeBackupToDevice(lastExport.nativePath, lastExport.filename)
      if (res.saved) onToast('备份已保存到手机文件')
    } catch (e) {
      setErrorMsg(`保存失败：${(e as Error).message}`)
    }
  }

  const handleShareNative = async () => {
    if (!lastExport?.nativePath) return
    setErrorMsg('')
    try {
      await shareNativeBackup(lastExport.nativePath)
    } catch (e) {
      setErrorMsg(`分享未完成：${(e as Error).message}`)
    }
  }

  const handlePickFile = async (file?: File) => {
    if (!file) return
    setErrorMsg('')
    setParsed(null)
    setBusyText('正在校验备份文件…')
    setBusyPct(40)
    try {
      const info = await inspectBackupFile(file)
      setParsed(info)
      setRestoreMode('merge')
      setRestoreSettings(Boolean(info.manifest.stats.hasTheme))
    } catch (e) {
      setErrorMsg((e as Error).message || '无法识别该备份文件')
    } finally {
      setBusyText('')
      setBusyPct(0)
    }
  }

  const executeRestore = async (mode: 'merge' | 'overwrite') => {
    if (!parsed || isBusy) return
    setErrorMsg('')
    setConfirmOverwrite(false)
    setBusyText(mode === 'overwrite' ? '正在覆盖恢复全部数据…' : '正在合并导入备份…')
    setBusyPct(20)
    try {
      const res = await restoreBackup(parsed, {
        mode,
        restoreSettings: mode === 'overwrite' ? true : restoreSettings,
        onProgress: (stage, pct) => {
          setBusyText(stage)
          setBusyPct(pct)
        },
      })
      const c = res.counts
      setParsed(null)
      refreshStats()
      const msg =
        mode === 'overwrite'
          ? `已覆盖恢复 ${c.cardsAdded} 张卡片`
          : `已合并：新增 ${c.cardsAdded} 张，更新 ${c.cardsUpdated} 张`
      onRestored(msg)
    } catch (e) {
      setErrorMsg(`恢复失败：${(e as Error).message}`)
    } finally {
      setBusyText('')
      setBusyPct(0)
    }
  }

  return (
    <div className="bkBody">
      {/* 1. 本机数据与存储健康 */}
      <section className="bkCard">
        <div className="bkCardHead">
          <span className="bkSecTitle">本机数据概览</span>
          {stats ? (
            stats.legacyUnmigrated > 0 ? (
              <span className="bkStatusPill warn">待优化 {stats.legacyUnmigrated} 项</span>
            ) : (
              <span className="bkStatusPill ok">存储已优化</span>
            )
          ) : null}
        </div>
        {stats ? (
          <div className="bkStatGrid">
            <div className="bkStatItem">
              <span className="bkStatVal">{stats.cards}</span>
              <span className="bkStatLbl">卡片{stats.trash > 0 ? ` (+${stats.trash} 回收)` : ''}</span>
            </div>
            <div className="bkStatItem">
              <span className="bkStatVal">{stats.reviewers}</span>
              <span className="bkStatLbl">评测人</span>
            </div>
            <div className="bkStatItem">
              <span className="bkStatVal">{stats.brands}</span>
              <span className="bkStatLbl">品牌</span>
            </div>
            <div className="bkStatItem">
              <span className="bkStatVal">{stats.mediaCount}</span>
              <span className="bkStatLbl">独立图片 · {formatBytes(stats.mediaBytes)}</span>
            </div>
          </div>
        ) : (
          <div className="bkHint">正在统计本机存储…</div>
        )}
        {stats && stats.legacyUnmigrated > 0 ? (
          <div className="bkMigrateBar">
            <div className="bkMigrateText">
              检测到 {stats.legacyUnmigrated} 项旧数据仍内嵌大图，优化后可大幅提升卡片库加载速度。
            </div>
            <button
              type="button"
              className="btn ghost tiny"
              disabled={isBusy}
              onClick={() => void handleMigrate()}
            >
              立即优化
            </button>
          </div>
        ) : null}
      </section>

      {busyText ? (
        <div className="bkProgressBox" role="status" aria-live="polite">
          <div className="bkProgressRow">
            <span>{busyText}</span>
            <span className="bkProgressPct">{busyPct}%</span>
          </div>
          <div className="bkProgressTrack">
            <div className="bkProgressFill" style={{ width: `${Math.max(4, busyPct)}%` }} />
          </div>
        </div>
      ) : null}

      {errorMsg ? (
        <div className="bkErrorBox" role="alert">
          {errorMsg}
        </div>
      ) : null}

      {/* 2. 导出完整备份 */}
      <section className="bkCard">
        <div className="bkSecTitle">导出完整备份</div>
        <p className="bkHint">
          打包全部卡片、回收站、评测人、品牌库、耳机档案、草稿及外观配色，生成通用的 <code>.earcard.zip</code> 文件（手机与网页互通）。
        </p>
        <button
          type="button"
          className="btn bkPrimaryBtn"
          disabled={isBusy}
          onClick={() => void handleExport()}
        >
          导出完整备份（.earcard.zip）
        </button>

        {lastExport ? (
          <div className="bkDoneBox">
            <div className="bkDoneMeta">
              <span className="bkDoneName">{lastExport.filename}</span>
              <span className="bkDoneSub">
                {formatBytes(lastExport.size)} · 含 {lastExport.stats.cards} 张卡 / {lastExport.stats.mediaCount} 张图
              </span>
            </div>
            {isBackupNative() && lastExport.nativePath ? (
              <div className="bkDoneActs">
                <button type="button" className="btn small" onClick={() => void handleSaveNative()}>
                  保存到手机文件
                </button>
                <button type="button" className="btn ghost small" onClick={() => void handleShareNative()}>
                  分享备份
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* 3. 从备份恢复 */}
      <section className="bkCard">
        <div className="bkSecTitle">从备份恢复</div>
        <p className="bkHint">
          选择之前导出的 <code>.earcard.zip</code>，先预览备份摘要，再决定「合并导入」或「覆盖恢复」。
        </p>
        <input
          ref={fileInputRef}
          type="file"
          className="fileInput"
          accept=".zip,.earcard,application/zip,application/octet-stream"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            void handlePickFile(f)
          }}
        />
        <button
          type="button"
          className="btn ghost bkPrimaryBtn"
          disabled={isBusy}
          onClick={() => fileInputRef.current?.click()}
        >
          {parsed ? '重新选择备份文件' : '选择备份文件（.earcard.zip）'}
        </button>

        {parsed ? (
          <div className="bkPreviewBox">
            <div className="bkPreviewHead">
              <div>
                <div className="bkPreviewName">{parsed.filename}</div>
                <div className="bkPreviewSub">
                  {fmtDateTime(parsed.manifest.exportedAt)} · {formatBytes(parsed.fileSize)}
                </div>
              </div>
              <button
                type="button"
                className="btn ghost tiny"
                onClick={() => setParsed(null)}
              >
                取消
              </button>
            </div>
            <div className="bkPreviewStats">
              <span>卡片 {parsed.manifest.stats.cards} 张</span>
              {parsed.manifest.stats.trash > 0 ? <span>回收站 {parsed.manifest.stats.trash} 张</span> : null}
              <span>评测人 {parsed.manifest.stats.reviewers} 个</span>
              <span>品牌 {parsed.manifest.stats.brands} 个</span>
              <span>图片 {parsed.manifest.stats.mediaCount} 张</span>
              {parsed.manifest.stats.drafts > 0 ? <span>草稿 {parsed.manifest.stats.drafts} 份</span> : null}
              {parsed.manifest.stats.hasTheme ? <span>含外观配色</span> : null}
            </div>
            {parsed.missingMediaCount > 0 ? (
              <div className="bkWarnNote">
                提示：备份包中有 {parsed.missingMediaCount} 张图片缺失，已禁用覆盖恢复。合并时将跳过缺图卡片和相关草稿。
              </div>
            ) : null}

            <div className="bkModeGroup" role="radiogroup" aria-label="恢复方式">
              <button
                type="button"
                role="radio"
                aria-checked={restoreMode === 'merge'}
                className={restoreMode === 'merge' ? 'bkModeOpt on' : 'bkModeOpt'}
                onClick={() => setRestoreMode('merge')}
              >
                <span className="bkModeTitle">合并导入（推荐）</span>
                <span className="bkModeDesc">按 ID 合并较新的记录，保留本机有草稿的卡片，跳过过期草稿</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={restoreMode === 'overwrite'}
                className={restoreMode === 'overwrite' ? 'bkModeOpt danger on' : 'bkModeOpt danger'}
                disabled={parsed.missingMediaCount > 0}
                onClick={() => setRestoreMode('overwrite')}
              >
                <span className="bkModeTitle">覆盖恢复</span>
                <span className="bkModeDesc">清空本机当前全部数据，按此备份 1:1 完整还原</span>
              </button>
            </div>

            {restoreMode === 'merge' && parsed.manifest.stats.hasTheme ? (
              <label className="bkCheckRow">
                <input
                  type="checkbox"
                  checked={restoreSettings}
                  onChange={(e) => setRestoreSettings(e.target.checked)}
                />
                <span>同时应用备份中的外观配色与视图偏好</span>
              </label>
            ) : null}

            <button
              type="button"
              className={restoreMode === 'overwrite' ? 'btn bkDangerBtn' : 'btn bkPrimaryBtn'}
              disabled={isBusy}
              onClick={() => {
                if (restoreMode === 'overwrite') setConfirmOverwrite(true)
                else void executeRestore('merge')
              }}
            >
              {restoreMode === 'overwrite' ? '覆盖恢复全部数据' : '开始合并导入'}
            </button>
          </div>
        ) : null}
      </section>

      <ConfirmSheet
        open={confirmOverwrite}
        title="确定覆盖本机全部数据？"
        description={
          parsed
            ? `将清空当前本机全部卡片、评测人、品牌和草稿，并还原为备份中的 ${parsed.manifest.stats.cards} 张卡片。建议先导出一份当前备份。`
            : '将清空当前本机全部数据并按备份覆盖。'
        }
        confirmLabel="确定覆盖恢复"
        onConfirm={() => void executeRestore('overwrite')}
        onCancel={() => setConfirmOverwrite(false)}
      />
    </div>
  )
}
