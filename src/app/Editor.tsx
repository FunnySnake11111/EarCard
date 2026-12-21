import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import './editor.css'
import './editor.skin.css'
import './onboarding.css'
import CardSurface from './CardSurface'
import type { Hit } from './CardSurface'
import Sheet from './Sheet'
import CropDialog from './CropDialog'
import {
  deleteDraft,
  deleteReviewerSafe,
  findMatchingBrand,
  getActiveReviewerId,
  getDraft,
  listBrandsSafe,
  listReviewersSafe,
  saveCardSafe as saveCard,
  saveReviewerSafe,
  writeDraft,
  type BrandRecord,
  type ReviewerRecord,
} from './store'
import { isNative, prepareExport, saveToGallery, shareExport } from './exportCard'
import { nativeToast } from './nativeToast'
import { processAvatarFile, processCoverFile } from './media'
import type { ExportedCard } from './exportCard'
import { RadarEditor, RatingEditor } from './ui'
import { EqLoaderBars, PaletteIcon } from './BrandMarks'
import { SHELL_TONES, useShellTheme } from './shellTone'
import { ThemePaletteBody } from './ThemePaletteSheet'
import ConfirmSheet from './ConfirmSheet'
import { PALETTES } from '../render/tokens'
import type { RatioKey } from '../render/tokens'
import { formatPrice } from '../render/types'
import type { CardModel, RadarAxisKey } from '../render/types'

type Reviewer = NonNullable<CardModel['reviewer']>
import { DIMENSIONS, dimByKey, isKnownValue, paramFor } from './lexicon'
import { createDemoCardModel } from './demoCard'
import type { CardLayout } from '../render/layout'

const todayISO = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const DRAFT: CardModel = {
  brand: 'EarCard',
  title: '',
  spec: '',
  price: '',
  stars: 0,
  body: '',
  params: DIMENSIONS.map((dim) => paramFor(dim, '')),
  placeholders: true,
  paramsVisible: true,
  radar: { treble: 4.2, mid: 3.2, bass: 3.3, soundstage: 3.3, quality: 4.0 },
  coverUrl: '',
  reviewer: { name: '', date: todayISO() },
  pill: '短评',
  theme: 'light',
  ratio: 'native',
}

function hasCardContent(model: CardModel): boolean {
  if ((model.eyebrow ?? '').trim()) return true
  if (model.title.trim()) return true
  if ((model.hpBrand ?? '').trim() || (model.hpModel ?? '').trim()) return true
  if ((model.spec ?? '').trim()) return true
  if (formatPrice(model.price)) return true
  if (model.body.trim()) return true
  if (model.coverUrl.trim()) return true
  if (model.stars > 0) return true
  if ((model.pill ?? '').trim() && (model.pill ?? '').trim() !== DRAFT.pill) return true
  if (model.brand.trim() && model.brand.trim() !== DRAFT.brand) return true
  if (model.brandLogoUrl) return true
  if (
    model.params.some(
      (p) => Boolean(p.value?.trim() || p.primary?.trim() || (p.extras && p.extras.length > 0)),
    )
  ) {
    return true
  }
  const r = model.radar
  const d = DRAFT.radar
  if (
    r.treble !== d.treble ||
    r.mid !== d.mid ||
    r.bass !== d.bass ||
    r.soundstage !== d.soundstage ||
    r.quality !== d.quality
  ) {
    return true
  }
  return false
}

const QS = new URLSearchParams(window.location.search)
function composeTitle(brand?: string, model?: string): string {
  const b = (brand ?? '').trim()
  const m = (model ?? '').trim()
  if (b && m) return `${b} ${m}`
  return b || m
}

function splitTitle(title: string): { hpBrand?: string; hpModel?: string } {
  const t = (title ?? '').trim()
  if (!t) return {}
  const parts = t.split(/\s*[\/／]\s*/)
  if (parts.length >= 2) return { hpBrand: parts[0], hpModel: parts.slice(1).join(' / ') }
  return { hpModel: t }
}

function switchPriceCurrency(raw: string | undefined, unit: string): string {
  const rest = (raw ?? '')
    .trim()
    .replace(/^(?:HK\$|NT\$|US\$|[¥￥$€£₩]|(?:RMB|CNY|USD|HKD|NTD|TWD|EUR|GBP|JPY)\s*)/i, '')
    .trimStart()
  return rest ? `${unit}${rest}` : unit
}

const INIT: CardModel = {
  ...DRAFT,
  theme: QS.get('theme') === 'dark' ? 'dark' : 'light',
  ratio: QS.get('ratio') === 'r3x4' ? 'r3x4' : QS.get('ratio') === 'r9x16' ? 'r9x16' : 'native',
  fitPref: QS.get('fit') === 'cover' ? 'cover' : QS.get('fit') === 'even' ? 'even' : 'content',
  coverFeather: QS.get('feather') === '1' ? true : false,
  paramsVisible: QS.get('params') === '0' ? false : true,
  stars: QS.get('stars') ? Math.max(0, Math.min(5, Number(QS.get('stars')) || 0)) : DRAFT.stars,
}

type SheetState =
  | { kind: 'layout' | 'palette' | 'cover' | 'brand' | 'body' | 'rating' | 'radar' | 'footer' | 'tools' }
  | { kind: 'title'; focus?: 'eyebrow' | 'title' | 'spec'; focusSeq?: number }
  | { kind: 'param' }
  | null

const RATIO_LABEL: Record<RatioKey, string> = {
  native: '长图 1080×2344',
  r9x16: '竖屏 1080×1920',
  r3x4: '方形 1080×1440',
}

const SHEET_TITLE: Record<string, string> = {
  layout: '版式',
  palette: '自定义调色板',
  tools: '卡片操作',
  cover: '封面',
  brand: '标语与角标',
  title: '耳机名称、售价与规格',
  body: '正文',
  rating: '评分',
  radar: '雷达五轴（满分 5）',
  footer: '署名',
}

function initSheet(): SheetState {
  const s = QS.get('sheet')
  if (s === 'param') return { kind: 'param' }
  if (s && ['layout', 'cover', 'brand', 'title', 'body', 'rating', 'radar', 'footer'].includes(s)) {
    return { kind: s as 'layout' }
  }
  return QS.get('crop') === '1' ? { kind: 'cover' } : null
}

export type OnboardingEditorContext = {
  reviewerId?: string
  reviewerName: string
  reviewerAvatar?: string
}

const GUIDE_HIT_LABEL: Record<Hit['kind'], string> = {
  cover: '封面图与裁剪',
  brand: '标语与角标',
  eyebrow: '标题上方眉标',
  title: '耳机名称、售价与规格',
  spec: '规格配置',
  rating: '主观评分',
  body: '正文',
  param: '10 项听感标尺',
  radar: '雷达五轴调分',
  footer: '署名与日期',
  pill: '右上角标签',
}

export default function Editor({
  initial,
  cardId,
  prefillBrand,
  onboarding,
  onFinishOnboarding,
  onBack,
}: {
  initial?: CardModel
  cardId?: string | null
  prefillBrand?: string
  onboarding?: OnboardingEditorContext
  onFinishOnboarding?: (dest: 'library' | 'new-card') => void
  onBack?: () => void
} = {}) {
  const isOnboarding = Boolean(onboarding)
  const [guideStep, setGuideStep] = useState<1 | 2 | 3>(1)
  const [savedId, setSavedId] = useState<string | null>(cardId ?? null)
  const [reviewerId] = useState(getActiveReviewerId)
  const [selectedReviewerId, setSelectedReviewerId] = useState<string | undefined>(undefined)
  const draftEnabled = !isOnboarding && QS.get('editor') !== '1'
  const draftKey = savedId ? `card:${savedId}` : `new:${reviewerId}`
  const [draftReady, setDraftReady] = useState(!draftEnabled)
  const [draftChanged, setDraftChanged] = useState(false)
  const [restoredDraft, setRestoredDraft] = useState(false)
  const { spec: shellSpec, derived: shellDerived, canvasPalette, savedCustom, setSpec: setShellSpec } =
    useShellTheme()
  const [model, setModelState] = useState<CardModel>(() => {
    if (onboarding) {
      return createDemoCardModel({
        reviewerName: onboarding.reviewerName,
        reviewerAvatar: onboarding.reviewerAvatar,
        theme: shellDerived.isDark ? 'dark' : 'light',
        palette: {
          bg: shellDerived.bg,
          surface: shellDerived.surface,
          ink: shellDerived.ink,
          accent: shellDerived.accent,
        },
      })
    }
    if (initial) return { ...initial, placeholders: true }
    if (QS.get('sample') === '1') {
      return createDemoCardModel({
        reviewerName: '示例评测人',
        theme: INIT.theme,
        overrides: {
          theme: INIT.theme,
          ratio: INIT.ratio,
          fitPref: INIT.fitPref,
          coverFeather: INIT.coverFeather,
          paramsVisible: INIT.paramsVisible,
          stars: QS.get('stars') ? INIT.stars : 4.5,
          placeholders: true,
        },
      })
    }
    if (prefillBrand) {
      return { ...INIT, hpBrand: prefillBrand }
    }
    return INIT
  })
  const setModel = (update: (current: CardModel) => CardModel) => {
    setModelState(update)
    setDraftChanged(true)
  }
  const [sheet, setSheet] = useState<SheetState>(isOnboarding ? null : initSheet())
  const eyebrowInputRef = useRef<HTMLInputElement | null>(null)
  const focusSeqRef = useRef(0)
  useEffect(() => {
    if (sheet?.kind !== 'title' || sheet.focus !== 'eyebrow') return
    const timer = window.setTimeout(() => {
      const el = eyebrowInputRef.current
      if (!el) return
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      el.focus()
      const len = el.value.length
      el.setSelectionRange(len, len)
    }, 60)
    return () => window.clearTimeout(timer)
  }, [sheet])
  const toolsOpen = sheet?.kind === 'tools'
  const [hintOn, setHintOn] = useState(true)
  useEffect(() => {
    const t = window.setTimeout(() => setHintOn(false), 3600)
    return () => window.clearTimeout(t)
  }, [])
  const [cropOpen, setCropOpen] = useState(QS.get('crop') === '1')
  const [showHits, setShowHits] = useState(QS.get('hits') === '0' ? false : true)
  const [layout, setLayout] = useState<CardLayout | null>(null)
  const [toast, setToast] = useState<string | null>(QS.get('toast'))
  const notify = (msg: string) => {
    if (nativeToast(msg)) return
    setToast(msg)
  }
  const [exporting, setExporting] = useState(false)
  const [reviewers, setReviewers] = useState<ReviewerRecord[]>([])
  const [brands, setBrands] = useState<BrandRecord[]>([])
  const [pendingOverwrite, setPendingOverwrite] = useState<{ ids: string[]; name: string; avatarUrl?: string } | null>(
    null,
  )
  const activeToneLabel = useMemo(() => {
    const matched = SHELL_TONES.find((t) => t.id === shellSpec.id)
    if (matched) return matched.label
    if (
      savedCustom &&
      shellSpec.bg === savedCustom.bg &&
      shellSpec.accent === savedCustom.accent &&
      shellSpec.surfaceOverride === savedCustom.surfaceOverride &&
      shellSpec.inkOverride === savedCustom.inkOverride
    ) {
      return '我的预设'
    }
    return '自定义配色'
  }, [shellSpec, savedCustom])

  // 开发用：?seed=profiles 时保证有两枚评测人，便于无头核对署名弹层的列表样式
  useEffect(() => {
    if (QS.get('seed') !== 'profiles') return
    void (async () => {
      const rows = await listReviewersSafe()
      if (rows.length) return
      await saveReviewerSafe({ name: '示例评测人 A', avatarUrl: undefined })
      await saveReviewerSafe({ name: '示例评测人 B', avatarUrl: undefined })
      setReviewers(await listReviewersSafe())
    })()
  }, [])


  const patch = (p: Partial<CardModel>) => setModel((m) => ({ ...m, ...p }))
  const patchReviewer = (p: Partial<Reviewer>) =>
    setModel((m) => ({ ...m, reviewer: { name: '', date: '', ...m.reviewer, ...p } }))

  useEffect(() => {
    let alive = true
    void (async () => {
      const [rv, br] = await Promise.all([
        listReviewersSafe(),
        listBrandsSafe().catch(() => [] as BrandRecord[]),
      ])
      if (!alive) return
      setReviewers(rv)
      setBrands(br)
    })()
    return () => {
      alive = false
    }
  }, [])
  const patchParam = (index: number, primary: string, extras?: string[]) =>
    setModel((m) => ({
      ...m,
      params: m.params.map((p, i) => {
        if (i !== index) return p
        const dim = dimByKey(p.dim ?? '') ?? DIMENSIONS[i]
        return paramFor(dim, primary, extras)
      }),
    }))
  const setRadar = (axis: RadarAxisKey, value: number) =>
    setModel((m) => ({ ...m, radar: { ...m.radar, [axis]: value } }))

  useEffect(() => {
    if (!toast) return
    if (QS.get('toast')) return
    const t = window.setTimeout(() => setToast(null), 1600)
    return () => window.clearTimeout(t)
  }, [toast])

  const readFile = (file: File | undefined, cb: (url: string) => void) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') cb(reader.result)
    }
    reader.onerror = () => notify('图片读取失败')
    reader.readAsDataURL(file)
  }

  const pickCoverFile = (file: File | undefined) => {
    if (!file) return
    void processCoverFile(file)
      .then(({ previewUrl }) => {
        patch({ coverUrl: previewUrl })
      })
      .catch(() => {
        readFile(file, (url) => patch({ coverUrl: url }))
      })
  }

  const pickAvatarFile = (file: File | undefined) => {
    if (!file) return
    void processAvatarFile(file)
      .then((url) => {
        patchReviewer({ avatarUrl: url })
      })
      .catch(() => {
        readFile(file, (url) => patchReviewer({ avatarUrl: url }))
      })
  }

  const onHit = (hit: Hit) => {
    if (isOnboarding) {
      setToast(`点这里可编辑「${GUIDE_HIT_LABEL[hit.kind]}」✓`)
      return
    }
    switch (hit.kind) {
      case 'cover':
      case 'brand':
      case 'body':
      case 'footer':
        setSheet({ kind: hit.kind })
        break
      case 'eyebrow':
        setSheet({ kind: 'title', focus: 'eyebrow', focusSeq: ++focusSeqRef.current })
        break
      case 'title':
        setSheet({ kind: 'title', focus: 'title', focusSeq: ++focusSeqRef.current })
        break
      case 'spec':
        setSheet({ kind: 'title', focus: 'spec', focusSeq: ++focusSeqRef.current })
        break
      case 'rating':
        setSheet({ kind: 'rating' })
        break
      case 'radar':
        setSheet({ kind: 'radar' })
        break
      case 'param':
        setSheet({ kind: 'param' })
        break
      default:
        break
    }
  }

  useEffect(() => {
    let active = true
    const restore = async () => {
      if (draftEnabled) {
        try {
          const key = cardId ? `card:${cardId}` : `new:${reviewerId}`
          const draft = await getDraft(key)
          if (!active) return
          if (draft) {
            setModelState({ ...draft, placeholders: true })
            setRestoredDraft(true)
            setHintOn(false)
            setToast('已恢复草稿')
            return
          }
        } catch {
          if (active) setToast('读取草稿失败')
        }
      }
      if (cardId || !reviewerId) return
      const rows = await listReviewersSafe()
      const reviewer = rows.find((row) => row.id === reviewerId)
      if (active && reviewer) {
        setModelState((current) => ({
          ...current,
          reviewer: {
            name: current.reviewer?.name || reviewer.name,
            date: current.reviewer?.date || todayISO(),
            avatarUrl: current.reviewer?.avatarUrl || reviewer.avatarUrl,
          },
        }))
      }
    }
    void restore().catch(() => {
      if (active) setToast('读取评测人失败')
    }).finally(() => {
      if (active) setDraftReady(true)
    })
    return () => { active = false }
  }, [cardId, draftEnabled, reviewerId])

  const draftPendingRef = useRef<{ key: string; model: CardModel } | null>(null)
  const draftTimerRef = useRef<number | null>(null)

  const flushPendingDraft = () => {
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current)
      draftTimerRef.current = null
    }
    const pending = draftPendingRef.current
    if (!pending) return
    draftPendingRef.current = null
    void writeDraft(pending.key, pending.model).catch(() => {
      /* 静默避免卸载/切后台后的状态更新警告 */
    })
  }

  useEffect(() => {
    if (!draftEnabled || !draftReady || !draftChanged) return
    draftPendingRef.current = { key: draftKey, model }
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current)
    }
    let active = true
    draftTimerRef.current = window.setTimeout(() => {
      draftTimerRef.current = null
      const pending = draftPendingRef.current
      if (!pending) return
      draftPendingRef.current = null
      void writeDraft(pending.key, pending.model).catch(() => {
        if (active) setToast('草稿保存失败，请手动保存')
      })
    }, 350)
    return () => {
      active = false
      if (draftTimerRef.current !== null) {
        window.clearTimeout(draftTimerRef.current)
        draftTimerRef.current = null
      }
    }
  }, [draftEnabled, draftReady, draftChanged, draftKey, model])

  useEffect(() => {
    if (!draftEnabled) return
    const onVis = () => {
      if (document.visibilityState === 'hidden') flushPendingDraft()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      flushPendingDraft()
    }
  }, [draftEnabled])

  const [sampleOn, setSampleOn] = useState(false)

  const toggleSample = () => {
    const next = !sampleOn
    setSampleOn(next)
    setModel((m) =>
      next
        ? createDemoCardModel({
            reviewerName: m.reviewer?.name || '示例评测人',
            reviewerAvatar: m.reviewer?.avatarUrl,
            theme: m.theme,
            palette: activeCanvasPalette
              ? {
                  bg: shellDerived.bg,
                  surface: shellDerived.surface,
                  ink: shellDerived.ink,
                  accent: shellDerived.accent,
                }
              : undefined,
            overrides: {
              coverFeather: m.coverFeather,
              theme: m.theme,
              ratio: m.ratio,
              placeholders: true,
              paramsVisible: true,
            },
          })
        : {
            ...DRAFT,
            theme: m.theme,
            ratio: m.ratio,
            coverFeather: m.coverFeather,
            paramsVisible: m.paramsVisible,
          },
    )
  }

  const [saving, setSaving] = useState(false)
  const [exported, setExported] = useState<ExportedCard | null>(null)
  const handleNativeBack = useEffectEvent(() => {
    if (isOnboarding) {
      if (guideStep === 3) {
        setSheet(null)
        setGuideStep(2)
      } else if (guideStep === 2) {
        setGuideStep(1)
      } else {
        onFinishOnboarding?.('library')
      }
      return
    }
    if (saving) return
    if (cropOpen) setCropOpen(false)
    else if (exported) setExported(null)
    else if (sheet) setSheet(null)
    else void handleBack()
  })
  useEffect(() => {
    if (!isNative()) return
    const listener = CapacitorApp.addListener('backButton', () => handleNativeBack()).catch(() => undefined)
    return () => { void listener.then((subscription) => subscription?.remove()).catch(() => {}) }
  }, [])

  const doExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const exp = await prepareExport(model, ratio, activeCanvasPalette)
      setSheet((current) => current?.kind === 'tools' ? null : current)
      setExported(exp)
    } catch (e) {
      notify(`导出失败：${(e as Error).message}`)
      window.setTimeout(() => notify(''), 2400)
    } finally {
      setExporting(false)
    }
  }

  // 开发用：?exp=1 直接生成一次导出结果，便于截图核对导出面板
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('exp') !== '1') return
    void prepareExport(model, ratio, activeCanvasPalette).then(setExported).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const saveGalleryNow = async () => {
    if (!exported) return
    try {
      const ok = await saveToGallery(exported)
      setExported({ ...exported, gallery: ok })
      notify(ok ? '已保存到相册' : '保存到相册失败')
    } catch (e) {
      notify(`保存失败：${(e as Error).message}`)
    }
    window.setTimeout(() => notify(''), 1800)
  }

  const shareNow = async () => {
    if (!exported) return
    try {
      await shareExport(exported)
    } catch {
      notify('分享未完成')
      window.setTimeout(() => notify(''), 1800)
    }
  }

  function resolveTargetReviewerId(): string | undefined {
    if (selectedReviewerId) return selectedReviewerId
    const name = (model.reviewer?.name ?? '').trim()
    if (name) {
      const matched = reviewers.find((r) => r.name.trim() === name)
      if (matched) return matched.id
    }
    return savedId ? undefined : reviewerId || undefined
  }

  async function commitSave() {
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current)
      draftTimerRef.current = null
    }
    draftPendingRef.current = null
    const normalizedModel = { ...model, price: formatPrice(model.price) }
    const rec = await saveCard(
      normalizedModel,
      savedId ?? undefined,
      resolveTargetReviewerId(),
      draftEnabled ? draftKey : undefined,
    )
    setDraftChanged(false)
    setRestoredDraft(false)
    setSavedId(rec.id)
    return rec
  }

  async function persist() {
    if (saving) return
    setSaving(true)
    try {
      await commitSave()
      setSheet((current) => current?.kind === 'tools' ? null : current)
      notify('已保存到卡片库')
      window.setTimeout(() => notify(''), 1800)
    } catch {
      notify('保存失败，请重试')
      window.setTimeout(() => notify(''), 2200)
    } finally {
      setSaving(false)
    }
  }

  async function handleBack() {
    if (saving) return
    const untouchedPrefill = !savedId && Boolean(prefillBrand) && !draftChanged && !restoredDraft
    const shouldSave = savedId
      ? draftChanged
      : !untouchedPrefill && hasCardContent(model)
    if (!shouldSave) {
      if (!savedId && draftEnabled && (draftChanged || restoredDraft)) {
        await deleteDraft(draftKey).catch(() => {})
      }
      onBack?.()
      return
    }
    setSaving(true)
    try {
      await commitSave()
      nativeToast('已自动保存')
      onBack?.()
    } catch {
      notify('保存失败，请重试')
      window.setTimeout(() => notify(''), 2200)
    } finally {
      setSaving(false)
    }
  }

  const urlThemeForced = QS.get('theme') === 'dark' || QS.get('theme') === 'light'
  const activeCanvasPalette = urlThemeForced ? undefined : canvasPalette
  if (!draftReady) {
    return (
      <div
        className="app"
        aria-busy="true"
        style={{ background: (activeCanvasPalette ?? PALETTES[model.theme]).bg }}
      />
    )
  }

  const ratio = model.ratio
  const effectiveTheme = activeCanvasPalette ? (shellDerived.isDark ? 'dark' : 'light') : model.theme
  const activeStagePalette = activeCanvasPalette ?? PALETTES[model.theme]
  const titleParts =
    model.hpBrand || model.hpModel
      ? { hpBrand: model.hpBrand, hpModel: model.hpModel }
      : splitTitle(model.title)

  return (
    <div
      className="app"
      data-theme={effectiveTheme}
      data-ratio={ratio}
      data-canvas-sync={activeCanvasPalette ? '1' : '0'}
      style={{ background: activeStagePalette.bg }}
    >
      {isOnboarding ? (
        <div className="obGuideBar">
          <span>新手演练 · 不会存入卡片库</span>
          <button
            type="button"
            className="obGuideSkip"
            data-onboarding-skip
            onClick={() => onFinishOnboarding?.('library')}
          >
            跳过引导
          </button>
        </div>
      ) : null}
      <div
        className={
          isOnboarding && guideStep === 1
            ? 'sheetWrap isGuideHits'
            : isOnboarding && guideStep === 2
              ? 'sheetWrap isGuideDots'
              : 'sheetWrap'
        }
      >
        <CardSurface
          model={model}
          ratio={ratio}
          palette={activeCanvasPalette}
          showHits={isOnboarding ? true : showHits}
          onHit={onHit}
          onLayout={setLayout}
          onActions={() => {
            if (isOnboarding) setGuideStep(3)
            setSheet({ kind: 'tools' })
          }}
          actionsOpen={toolsOpen}
        />
      </div>

      {isOnboarding && guideStep === 1 ? (
        <div className="obCoachCard bottom" role="dialog" aria-label="引导第 1 步">
          <div className="obCoachHead">
            <span className="obStepDots">
              <span className="dot active" />
              <span className="dot" />
              <span className="dot" />
              <span className="obStepNum">1 / 3 · 编辑内容</span>
            </span>
            <span className="obCoachTag">点画布直接改</span>
          </div>
          <div className="obCoachTitle">卡片上每块虚线框，都能直接点开修改</div>
          <p className="obCoachDesc">
            没有复杂的顶部工具栏。点封面换图裁剪，点标题、评分、雷达五轴或正文就能实时编辑。现在也可以先点一下卡片试试看。
          </p>
          <div className="obCoachBtns">
            <button
              type="button"
              className="obGhostAction"
              onClick={() => onFinishOnboarding?.('library')}
            >
              跳过
            </button>
            <button
              type="button"
              className="obNextAction"
              onClick={() => setGuideStep(2)}
            >
              下一步：看版式与导出 →
            </button>
          </div>
        </div>
      ) : null}

      {isOnboarding && guideStep === 2 ? (
        <div className="obCoachCard upper" role="dialog" aria-label="引导第 2 步">
          <div className="obCoachHead">
            <span className="obStepDots">
              <span className="dot done" />
              <span className="dot active" />
              <span className="dot" />
              <span className="obStepNum">2 / 3 · 工具总入口</span>
            </span>
            <span className="obCoachTag">底部 ··· 按钮</span>
          </div>
          <div className="obCoachTitle">底部居中「···」藏着版式、保存和导出</div>
          <p className="obCoachDesc">
            想切换画幅比例、配色，或保存、导出高清长图时，点卡片最底部中间的「···」就能拉起操作栏。你可以直接点下方高亮的 ···。
          </p>
          <div className="obCoachBtns">
            <button
              type="button"
              className="obGhostAction"
              onClick={() => setGuideStep(1)}
            >
              上一步
            </button>
            <button
              type="button"
              className="obNextAction"
              onClick={() => {
                setGuideStep(3)
                setSheet({ kind: 'tools' })
              }}
            >
              点开 ··· 看看 →
            </button>
          </div>
        </div>
      ) : null}

    {exported ? (
      <>
        <div className="whoBack" onClick={() => setExported(null)} />
        <div className="pfPanel expPanel" role="dialog" aria-label="导出完成">
          <div className="pfHead">
            <div>
              <div className="pfTitle">导出完成</div>
              <div className="pfSub">
                {exported.name} · 1080px 宽 PNG
              </div>
            </div>
            <button className="btn ghost" onClick={() => setExported(null)}>
              关闭
            </button>
          </div>
          <div className="expPreview">
            <img src={exported.data} alt="导出预览" />
          </div>
          <div className="expActs">
            <button className="btn" onClick={() => void shareNow()}>
              分享
            </button>
            {isNative() ? (
              exported.gallery ? (
                <span className="expDone">已存入相册</span>
              ) : (
                <button className="btn ghost" onClick={() => void saveGalleryNow()}>
                  保存到相册
                </button>
              )
            ) : null}
          </div>
        </div>
      </>
    ) : null}

      {!toast && hintOn && showHits === false ? (
        <div className="dockToast hintToast">点卡片上的字直接改，点星改分，雷达可拖</div>
      ) : null}
      {toast ? <div className="dockToast">{toast}</div> : null}

      {sheet ? (
        <Sheet
          title={sheet.kind === 'param' ? '听感标签（10 项）' : SHEET_TITLE[sheet.kind]}
          hint={
            sheet.kind === 'tools'
              ? undefined
              : sheet.kind === 'palette'
                ? '自由调色盘 · 即时同步卡片库与长图'
                : sheet.kind === 'param'
                  ? '点卡片听感标签区任意位置都能打开这里'
                  : '改动会立刻反映到卡片上'
          }
          theme={effectiveTheme}
          modal={toolsOpen}
          backLabel={sheet.kind === 'palette' ? '版式' : undefined}
          onBack={sheet.kind === 'palette' ? () => setSheet({ kind: 'layout' }) : undefined}
          topOverlay={
            isOnboarding && guideStep === 3 && sheet.kind === 'tools' ? (
              <div className="obCoachCard inDialog" role="region" aria-label="引导第 3 步">
                <div className="obCoachHead">
                  <span className="obStepDots">
                    <span className="dot done" />
                    <span className="dot done" />
                    <span className="dot active" />
                    <span className="obStepNum">3 / 3 · 调整与导出</span>
                  </span>
                  <span className="obCoachTag">操作栏</span>
                </div>
                <div className="obCoachTitle">调版式 · 自动存草稿 · 一键导出</div>
                <p className="obCoachDesc">
                  「版式」可切长图 / 9:16 / 3:4 与调色盘；写到一半离开会自动存草稿；完成后点「导出」生成 1080px 成品图。
                </p>
                <div className="obCoachBtns split">
                  <button
                    type="button"
                    className="obGhostAction"
                    data-onboarding-finish="library"
                    onClick={() => {
                      setSheet(null)
                      onFinishOnboarding?.('library')
                    }}
                  >
                    先回卡片库
                  </button>
                  <button
                    type="button"
                    className="obNextAction"
                    data-onboarding-finish="new-card"
                    onClick={() => {
                      setSheet(null)
                      onFinishOnboarding?.('new-card')
                    }}
                  >
                    开始写第一张卡
                  </button>
                </div>
              </div>
            ) : undefined
          }
          onClose={() => {
            if (isOnboarding) {
              setSheet(null)
              setGuideStep(2)
              return
            }
            if (!saving) setSheet(null)
          }}
        >
          {sheet.kind === 'tools' ? (
            <>
              <div className={isOnboarding && guideStep === 3 ? 'dockActions isGuideHighlight' : 'dockActions'}>
                <button
                  className="dockBtn"
                  onClick={() => {
                    if (isOnboarding) {
                      setToast('「版式」可切换长图 / 9:16 / 3:4、深浅与配色')
                      return
                    }
                    setSheet({ kind: 'layout' })
                  }}
                  disabled={saving}
                  aria-haspopup="dialog"
                >
                  版式
                </button>
                <button
                  className="dockBtn"
                  onClick={() => {
                    if (isOnboarding) {
                      setToast('编辑时离开会自动保留草稿，也可点此手动存库')
                      return
                    }
                    void persist()
                  }}
                  disabled={saving}
                >
                  {saving ? '保存中' : '保存'}
                </button>
                <button
                  className="dockBtn dockExport"
                  onClick={() => {
                    if (isOnboarding) {
                      setToast('「导出」会渲染 1080px 宽成品 PNG 供保存或分享')
                      return
                    }
                    void doExport()
                  }}
                  disabled={exporting || saving}
                >
                  {exporting ? (
                    <>
                      <EqLoaderBars animating accent="currentColor" height={14} />
                      <span>显影中…</span>
                    </>
                  ) : (
                    '导出'
                  )}
                </button>
              </div>
              <div className="dockTools">
                <button
                  className="btn ghost"
                  onClick={() => {
                    if (isOnboarding) {
                      setToast('「收起轮廓」可隐藏虚线框方便预览整体观感')
                      return
                    }
                    setShowHits((v) => !v)
                  }}
                  disabled={saving}
                  aria-pressed={showHits}
                >
                  {showHits ? '收起轮廓' : '显示轮廓'}
                </button>
                <button
                  className="btn ghost"
                  onClick={() => {
                    if (isOnboarding) {
                      setToast('正式编辑时点「示例」可一键填入参考样板')
                      return
                    }
                    toggleSample()
                    setSheet(null)
                  }}
                  disabled={saving}
                  aria-pressed={sampleOn}
                >
                  {sampleOn ? '清空示例' : '示例'}
                </button>
                {onBack ? (
                  <button
                    className="btn ghost"
                    onClick={() => {
                      if (isOnboarding) {
                        setSheet(null)
                        onFinishOnboarding?.('library')
                        return
                      }
                      void handleBack()
                    }}
                    disabled={saving}
                  >
                    返回卡片库
                  </button>
                ) : null}
              </div>
              {layout ? (
                <span className="dockMeta" role="status">
                  {RATIO_LABEL[ratio]}
                  {layout.hideParams ? ' · 听感标签已隐藏' : ''}
                  {layout.overflow ? ' · 内容超出' : ''}
                </span>
              ) : null}
            </>
          ) : null}
          {sheet.kind === 'layout' ? (
            <div className="lySheet">
              <div className="lySection">
                <div className="lySectionLabel">画幅比例</div>
                <div className="lyRatioGrid">
                  {(
                    [
                      { key: 'native', name: '长图', dim: '1080×2344', w: 12, h: 24 },
                      { key: 'r9x16', name: '9:16', dim: '1080×1920', w: 13, h: 22 },
                      { key: 'r3x4', name: '3:4', dim: '1080×1440', w: 16, h: 21 },
                    ] as const
                  ).map((item) => {
                    const active = ratio === item.key
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={active ? 'lyRatioCard on' : 'lyRatioCard'}
                        aria-pressed={active}
                        onClick={() => patch({ ratio: item.key })}
                      >
                        <span
                          className="lyRatioFrame"
                          style={{ width: item.w, height: item.h }}
                          aria-hidden="true"
                        />
                        <span className="lyRatioName">{item.name}</span>
                        <span className="lyRatioDim">{item.dim}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {ratio === 'r3x4' ? (
                <div className="lySection">
                  <div className="lySectionLabel">3:4 空间取舍</div>
                  <div className="lySeg">
                    {([['content', '内容优先'], ['even', '平衡'], ['cover', '封面优先']] as const).map(
                      ([k, label]) => {
                        const active = (model.fitPref ?? 'content') === k
                        return (
                          <button
                            key={k}
                            type="button"
                            className={active ? 'lySegBtn on' : 'lySegBtn'}
                            aria-pressed={active}
                            onClick={() => patch({ fitPref: k })}
                          >
                            {label}
                          </button>
                        )
                      },
                    )}
                  </div>
                </div>
              ) : null}

              <div className="lySection">
                <div className="lySectionLabel">卡片外观</div>
                <div className="lySeg">
                  <button
                    type="button"
                    className={shellSpec.syncCanvas ? 'lySegBtn on' : 'lySegBtn'}
                    aria-pressed={shellSpec.syncCanvas}
                    onClick={() => setShellSpec((cur) => ({ ...cur, syncCanvas: true }))}
                  >
                    <span
                      className="lySegDot"
                      style={{ background: shellDerived.accent }}
                      aria-hidden="true"
                    />
                    跟随全局
                  </button>
                  <button
                    type="button"
                    className={!shellSpec.syncCanvas && model.theme === 'light' ? 'lySegBtn on' : 'lySegBtn'}
                    aria-pressed={!shellSpec.syncCanvas && model.theme === 'light'}
                    onClick={() => {
                      if (shellSpec.syncCanvas) {
                        setShellSpec((cur) => ({ ...cur, syncCanvas: false }))
                      }
                      patch({ theme: 'light' })
                    }}
                  >
                    <span
                      className="lySegDot"
                      style={{ background: '#F4F5F6' }}
                      aria-hidden="true"
                    />
                    经典浅色
                  </button>
                  <button
                    type="button"
                    className={!shellSpec.syncCanvas && model.theme === 'dark' ? 'lySegBtn on' : 'lySegBtn'}
                    aria-pressed={!shellSpec.syncCanvas && model.theme === 'dark'}
                    onClick={() => {
                      if (shellSpec.syncCanvas) {
                        setShellSpec((cur) => ({ ...cur, syncCanvas: false }))
                      }
                      patch({ theme: 'dark' })
                    }}
                  >
                    <span
                      className="lySegDot"
                      style={{ background: '#15171A' }}
                      aria-hidden="true"
                    />
                    经典深色
                  </button>
                </div>
                <button
                  type="button"
                  className="lyPaletteBtn"
                  onClick={() => setSheet({ kind: 'palette' })}
                >
                  <span className="lyPaletteLeft">
                    <span className="lyPaletteIcon" aria-hidden="true">
                      <PaletteIcon size={15} />
                    </span>
                    <span className="lyPaletteText">
                      <span className="lyPaletteTitle">自定义调色板</span>
                      <span className="lyPaletteSub">当前：{activeToneLabel}</span>
                    </span>
                  </span>
                  <span className="lyPaletteRight">
                    <span
                      className="libToneSwatch"
                      aria-hidden="true"
                      style={{
                        background: `linear-gradient(135deg, ${shellSpec.bg} 50%, ${shellSpec.accent} 50%)`,
                      }}
                    />
                    <span className="lyPaletteChev" aria-hidden="true">›</span>
                  </span>
                </button>
              </div>

              <div className="lySwitchGroup">
                <button
                  type="button"
                  role="switch"
                  aria-checked={model.paramsVisible !== false}
                  className="lySwitchRow"
                  onClick={() => patch({ paramsVisible: !(model.paramsVisible !== false) })}
                >
                  <span className="lySwitchText">
                    <span className="lySwitchTitle">显示听感标签</span>
                    <span className="lySwitchSub">卡片底部 10 项听感参数</span>
                  </span>
                  <span
                    className={model.paramsVisible !== false ? 'lySwitchTrack on' : 'lySwitchTrack'}
                    aria-hidden="true"
                  >
                    <span className="lySwitchThumb" />
                  </span>
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(model.coverFeather)}
                  className="lySwitchRow"
                  onClick={() => patch({ coverFeather: !model.coverFeather })}
                >
                  <span className="lySwitchText">
                    <span className="lySwitchTitle">封面底边渐隐</span>
                    <span className="lySwitchSub">底边柔和淡出至纸面背景</span>
                  </span>
                  <span
                    className={model.coverFeather ? 'lySwitchTrack on' : 'lySwitchTrack'}
                    aria-hidden="true"
                  >
                    <span className="lySwitchThumb" />
                  </span>
                </button>
              </div>

              <div className="lyNote">
                自动适配压缩档位 {layout?.level ?? 0}
                {layout?.hideParams ? ' · 听感标签已自动隐藏' : ''}
              </div>
            </div>
          ) : null}

          {sheet.kind === 'palette' ? <ThemePaletteBody /> : null}

          {sheet.kind === 'cover' ? (
            <>
              <div className="coverRow">
                {model.coverUrl ? (
                  <img className="coverThumb" src={model.coverUrl} alt="当前封面" />
                ) : (
                  <div className="coverThumb coverEmpty">未上传</div>
                )}
                <div className="coverBtns">
                  <label className="btn">
                    {model.coverUrl ? '更换图片' : '选择图片'}
                    <input
                      className="fileInput"
                      type="file"
                      accept="image/*"
                      onChange={(e) => pickCoverFile(e.target.files?.[0])}
                    />
                  </label>
                  <button
                    className="btn ghost"
                    disabled={!model.coverUrl}
                    onClick={() => setCropOpen(true)}
                  >
                    拖动取景
                  </button>
                </div>
              </div>
              <p className="note">
                封面按 1003×492 取景；上传后可拖动焦点、缩放，卡片里看到的就是导出结果。
              </p>
            </>
          ) : null}

          {sheet.kind === 'brand' ? (
            <>
              <div className="fieldLabel">标语文字</div>
              <input
                className="input"
                value={model.brand}
                onChange={(e) => patch({ brand: e.target.value })}
                placeholder="App 标语，如 EarCard"
              />
              <div className="fieldLabel">标语字标图片</div>
              <div className="coverBtns">
                <label className="btn">
                  导入字标
                  <input
                    className="fileInput"
                    type="file"
                    accept="image/*"
                    onChange={(e) => readFile(e.target.files?.[0], (url) => patch({ brandLogoUrl: url }))}
                  />
                </label>
                <button
                  className="btn ghost"
                  onClick={() => patch({ brandLogoUrl: undefined })}
                  disabled={!model.brandLogoUrl}
                >
                  只用文字
                </button>
              </div>
              <p className="note">
                建议透明底 PNG，按 39px 高（1080 宽基准）等比缩放；不导入时直接用上方文字渲染。
              </p>
              <div className="fieldLabel">右上角标签</div>
              <input
                className="input"
                value={model.pill ?? ''}
                onChange={(e) => patch({ pill: e.target.value })}
                placeholder="短评"
              />
            </>
          ) : null}

          {sheet.kind === 'title' ? (
            <>
              <div className="titlePairGrid">
                <div>
                  <div className="fieldLabel">耳机品牌</div>
                  <input
                    className="input"
                    value={titleParts.hpBrand ?? ''}
                    onChange={(e) => {
                      const hpBrand = e.target.value
                      patch({ hpBrand, title: composeTitle(hpBrand, titleParts.hpModel), titleManual: false })
                    }}
                    placeholder="如 声研 / 品牌名"
                  />
                </div>
                <div>
                  <div className="fieldLabel">耳机型号</div>
                  <input
                    className="input"
                    value={titleParts.hpModel ?? ''}
                    onChange={(e) => {
                      const hpModel = e.target.value
                      patch({ hpModel, title: composeTitle(titleParts.hpBrand, hpModel), titleManual: false })
                    }}
                    placeholder="如 Studio 01"
                  />
                </div>
              </div>
              {(() => {
                if (!brands.length) return null
                const q = (titleParts.hpBrand ?? '').trim().toLowerCase()
                const filtered = (
                  q
                    ? brands.filter(
                        (b) =>
                          [b.name, b.zhName ?? '', b.enName ?? ''].some((v) =>
                            v.toLowerCase().includes(q),
                          ) || Boolean(findMatchingBrand([b], titleParts.hpBrand)),
                      )
                    : brands
                ).slice(0, 8)
                if (!filtered.length) return null
                return (
                  <div className="brandSuggestRow" aria-label="已有品牌联想">
                    {filtered.map((b) => {
                      const matched = Boolean(findMatchingBrand([b], titleParts.hpBrand))
                      return (
                        <button
                          key={b.id}
                          type="button"
                          className={matched ? 'brandSuggestChip on' : 'brandSuggestChip'}
                          onClick={() => {
                            patch({
                              hpBrand: b.name,
                              ...(model.titleManual
                                ? {}
                                : { title: composeTitle(b.name, titleParts.hpModel), titleManual: false }),
                            })
                          }}
                        >
                          {b.name}
                        </button>
                      )
                    })}
                  </div>
                )
              })()}
              <div className="fieldLabel">完整标题（可直接改）</div>
              <input
                className="input"
                value={model.title}
                onChange={(e) => patch({ title: e.target.value, titleManual: true })}
                placeholder="想怎么写都行，如 品牌 + 型号"
              />
              <div className="fieldLabel">参考售价</div>
              <input
                className="input"
                value={model.price ?? ''}
                onChange={(e) => patch({ price: e.target.value })}
                onBlur={() => {
                  const formatted = formatPrice(model.price)
                  if ((model.price ?? '') !== formatted) patch({ price: formatted })
                }}
                placeholder="填数字自动补 ¥，如 129"
              />
              <div className="chips">
                {(() => {
                  const rawPrice = (model.price ?? '').trim()
                  const currentUnit =
                    /^jpy\b/i.test(rawPrice) || rawPrice.endsWith('日元') || rawPrice.endsWith('円')
                      ? 'JPY '
                      : rawPrice.startsWith('$') || /^usd\b/i.test(rawPrice)
                        ? '$'
                        : '¥'
                  return (
                    [
                      { label: '人民币 ¥', unit: '¥' },
                      { label: '日元 JPY', unit: 'JPY ' },
                      { label: '美元 $', unit: '$' },
                    ] as const
                  ).map(({ label, unit }) => {
                    const active = currentUnit === unit
                    return (
                      <button
                        key={unit}
                        type="button"
                        className={`chip ${active ? 'on' : ''}`}
                        onClick={() => patch({ price: switchPriceCurrency(model.price, unit) })}
                      >
                        {label}
                      </button>
                    )
                  })
                })()}
              </div>
              <div className="fieldLabel">型号规格</div>
              <input
                className="input"
                value={model.spec ?? ''}
                onChange={(e) => patch({ spec: e.target.value })}
                placeholder="请输入规格（可留空）"
              />
              <div className="fieldLabelRow">
                <div className="fieldLabel">标题上方眉标（可选）</div>
                {(model.eyebrow ?? '').trim() ? (
                  <button
                    type="button"
                    className="bodyClearBtn"
                    onClick={() => patch({ eyebrow: '' })}
                  >
                    清空
                  </button>
                ) : null}
              </div>
              <input
                ref={eyebrowInputRef}
                className="input"
                value={model.eyebrow ?? ''}
                onChange={(e) => patch({ eyebrow: e.target.value })}
                placeholder="如 系列名 / 定位 / 自购体验（留空导出不占位）"
                maxLength={48}
              />
            </>
          ) : null}

          {sheet.kind === 'body' ? (
            <>
              <div className="bodyHeadRow">
                <p className="note">
                  {model.body.length} 字 · 按 42px / 行高 65 折行，当前 {layout?.bodyLines.length ?? 0} 行
                </p>
                <button type="button" className="bodyClearBtn" onClick={() => patch({ body: '' })}>
                  清空正文
                </button>
              </div>
              <textarea
                className="textarea"
                rows={7}
                placeholder="请输入正文…"
                value={model.body}
                onChange={(e) => patch({ body: e.target.value })}
              />
            </>
          ) : null}

          {sheet.kind === 'rating' ? (
            <>
              <RatingEditor value={model.stars} onChange={(v) => patch({ stars: v })} />
            </>
          ) : null}

          {sheet.kind === 'radar' ? (
            <>
              <RadarEditor values={model.radar} onChange={(axis, v) => setRadar(axis, v)} />
            </>
          ) : null}

          {sheet.kind === 'param' ? (
            <>
              <p className="note paramNote">
                每个维度单选，再点一次即可取消；不选即表示这一项没有评价。
              </p>
              <div className="paramList">
                {model.params.map((p, i) => {
                  const dim = dimByKey(p.dim ?? '') ?? DIMENSIONS[i]
                  if (!dim) return null
                  const primary = p.primary ?? ''
                  const extras = p.extras ?? []
                  const legacy = Boolean(p.value) && !isKnownValue(dim, p.value)
                  return (
                    <div key={dim.key} className={`paramEditRow ${dim.extra ? 'mixed' : ''}`}>
                      <div className="paramEditLabel">{dim.name}</div>
                      <div className="paramEditBody">
                        <div
                          className="paramSegBar"
                          style={{ gridTemplateColumns: `repeat(${dim.options.length}, minmax(0, 1fr))` }}
                        >
                          {dim.options.map((v) => (
                            <button
                              key={v}
                              type="button"
                              className={`paramSegBtn ${primary === v ? 'on' : ''}`}
                              aria-pressed={primary === v}
                              onClick={() => patchParam(i, primary === v ? '' : v, extras)}
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                        {legacy ? (
                          <div className="chips">
                            <button
                              className="chip small on legacy"
                              title="历史标签，未映射到新词表；点一下清除"
                              onClick={() => patchParam(i, '', undefined)}
                            >
                              {p.value}
                            </button>
                          </div>
                        ) : null}
                        {dim.extra ? (
                          <>
                            <div className="chips extra" data-label="质感">
                              {dim.extra.options.map((v) => {
                                const on = extras.includes(v)
                                return (
                                  <button
                                    key={v}
                                    className={`chip small ${on ? 'on' : ''}`}
                                    aria-pressed={on}
                                    onClick={() => {
                                      const next = on
                                        ? extras.filter((x) => x !== v)
                                        : [...extras, v].slice(-dim.extra!.max)
                                      patchParam(i, primary, next)
                                    }}
                                  >
                                    {v}
                                  </button>
                                )
                              })}
                            </div>

                          </>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          ) : null}

          {sheet.kind === 'footer' ? (
            <>
              {reviewers.length ? (
                <>
                  <div className="fieldLabel">横滑点选评测人档案</div>
                  <div className="rvCardRail">
                    {reviewers.map((rv) => {
                      const picked = (model.reviewer?.name ?? '').trim() === rv.name.trim()
                      return (
                        <button
                          key={rv.id}
                          type="button"
                          className={picked ? 'rvCard on' : 'rvCard'}
                          onClick={() => {
                            setSelectedReviewerId(rv.id)
                            patchReviewer({ name: rv.name, avatarUrl: rv.avatarUrl })
                          }}
                        >
                          <span className="rvAv">
                            {rv.avatarUrl ? <img src={rv.avatarUrl} alt="" /> : (rv.name.trim()[0] ?? '?')}
                          </span>
                          <span className="rvCardName">{rv.name}</span>
                        </button>
                      )
                    })}
                  </div>
                </>
              ) : null}
              <div className="fieldLabel">评测人</div>
              <input
                className="input"
                placeholder="请输入署名"
                value={model.reviewer?.name ?? ''}
                onChange={(e) => patchReviewer({ name: e.target.value })}
              />
              <div className="rvMe">
                <span className={model.reviewer?.avatarUrl ? 'rvAv big' : 'rvAv big empty'}>
                  {model.reviewer?.avatarUrl ? (
                    <img src={model.reviewer.avatarUrl} alt="" />
                  ) : (
                    (model.reviewer?.name ?? '').trim()[0] ?? '头'
                  )}
                </span>
                <span className="rvMeText">头像</span>
                <label className="btn tiny">
                  更换
                  <input
                    className="fileInput"
                    type="file"
                    accept="image/*"
                    onChange={(e) => pickAvatarFile(e.target.files?.[0])}
                  />
                </label>
                <button
                  className="btn ghost tiny"
                  disabled={!model.reviewer?.avatarUrl}
                  onClick={() => patchReviewer({ avatarUrl: undefined })}
                >
                  清除
                </button>
              </div>
              <div className="coverBtns">
                <button
                  className="btn ghost"
                  disabled={!(model.reviewer?.name ?? '').trim()}
                  onClick={async () => {
                    const name = (model.reviewer?.name ?? '').trim()
                    if (!name) return
                    const avatarUrl = model.reviewer?.avatarUrl
                    const rows = await listReviewersSafe()
                    const same = rows.filter((r) => r.name.trim() === name)
                    if (same.length) {
                      if (same.length === 1 && same[0].avatarUrl === avatarUrl) {
                        notify('该评测人已在档案中')
                        window.setTimeout(() => notify(''), 1800)
                        return
                      }
                      setPendingOverwrite({ ids: same.map((r) => r.id), name, avatarUrl })
                    } else {
                      const saved = await saveReviewerSafe({ name, avatarUrl })
                      setSelectedReviewerId(saved.id)
                      notify('已存入评测人档案')
                      setReviewers(await listReviewersSafe())
                      window.setTimeout(() => notify(''), 1800)
                    }
                  }}
                >
                  存入档案
                </button>
              </div>

              <div className="fieldLabel">日期（默认手机当前日期）</div>
              <input
                className="input"
                type="date"
                value={model.reviewer?.date || todayISO()}
                onChange={(e) => patchReviewer({ date: e.target.value })}
              />
            </>
          ) : null}
        </Sheet>
      ) : null}

      <ConfirmSheet
        open={Boolean(pendingOverwrite)}
        title={pendingOverwrite ? `覆盖「${pendingOverwrite.name}」的头像？` : '覆盖评测人档案？'}
        description="档案中已存在同名评测人，确认后将使用当前头像替换。"
        confirmLabel="确认覆盖"
        danger={false}
        onConfirm={async () => {
          if (!pendingOverwrite) return
          const [keepId, ...extraIds] = pendingOverwrite.ids
          for (const id of extraIds) await deleteReviewerSafe(id)
          const saved = await saveReviewerSafe({
            id: keepId,
            name: pendingOverwrite.name,
            avatarUrl: pendingOverwrite.avatarUrl,
          })
          setSelectedReviewerId(saved.id)
          const doneName = pendingOverwrite.name
          setPendingOverwrite(null)
          setReviewers(await listReviewersSafe())
          notify(`已覆盖「${doneName}」`)
          window.setTimeout(() => notify(''), 1800)
        }}
        onCancel={() => setPendingOverwrite(null)}
      />

      {cropOpen ? (
        <CropDialog
          src={model.coverUrl}
          initial={{
            focusX: model.coverFocusX ?? 0.5,
            focusY: model.coverFocusY ?? 0.5,
            zoom: model.coverZoom ?? 1,
          }}
          onCancel={() => setCropOpen(false)}
          onConfirm={(v) => {
            patch({ coverFocusX: v.focusX, coverFocusY: v.focusY, coverZoom: v.zoom })
            setCropOpen(false)
          }}
        />
      ) : null}
    </div>
  )
}
