import { useRef, useState } from 'react'
import { PaletteIcon } from './BrandMarks'
import {
  ACCENT_QUICK_SWATCHES,
  BG_QUICK_SWATCHES,
  SHELL_TONES,
  hexToRgb,
  isFullHex,
  normalizeHex,
  rgbToHex,
  useShellTheme,
} from './shellTone'

type PaletteSlot = 'bg' | 'accent' | 'surface' | 'ink'

function hexToHsv(hex: string): [number, number, number] {
  const [r8, g8, b8] = hexToRgb(hex)
  const r = r8 / 255
  const g = g8 / 255
  const b = b8 / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60
    else if (max === g) h = ((b - r) / d + 2) * 60
    else h = ((r - g) / d + 4) * 60
  }
  const s = max === 0 ? 0 : d / max
  return [h, s, max]
}

function hsvToHex(h: number, s: number, v: number): string {
  const hh = ((h % 360) + 360) % 360
  const ss = Math.max(0, Math.min(1, s))
  const vv = Math.max(0, Math.min(1, v))
  const c = vv * ss
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1))
  const m = vv - c
  let r = 0
  let g = 0
  let b = 0
  if (hh < 60) [r, g, b] = [c, x, 0]
  else if (hh < 120) [r, g, b] = [x, c, 0]
  else if (hh < 180) [r, g, b] = [0, c, x]
  else if (hh < 240) [r, g, b] = [0, x, c]
  else if (hh < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255)
}

function DualSliderLitePicker({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (hex: string) => void
}) {
  const norm = normalizeHex(value, '#FAF6EE')
  const [hFromNorm, s, v] = hexToHsv(norm)
  const [savedHue, setSavedHue] = useState(hFromNorm)
  const h = s > 0.02 ? hFromNorm : savedHue
  const hueRef = useRef<HTMLDivElement>(null)
  const valRef = useRef<HTMLDivElement>(null)

  const pureHueHex = hsvToHex(h, 1, 1)
  const midHex = hsvToHex(h, Math.max(s, 0.55), 0.96)
  const lightPos =
    v < 0.96
      ? Math.max(0, Math.min(0.5, ((v - 0.06) / 0.9) * 0.5)) * 100
      : (0.5 + (1 - Math.min(1, s / 0.92)) * 0.5) * 100

  const updateHue = (clientX: number) => {
    const el = hueRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const nextH = ratio * 360
    setSavedHue(nextH)
    onChange(hsvToHex(nextH, Math.max(s, 0.5), Math.max(v, 0.28)))
  }

  const updateLight = (clientX: number) => {
    const el = valRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    setSavedHue(h)
    if (ratio <= 0.5) {
      onChange(hsvToHex(h, Math.max(s, 0.25), 0.06 + (ratio / 0.5) * 0.9))
    } else {
      onChange(hsvToHex(h, Math.max(0.02, (1 - (ratio - 0.5) / 0.5) * 0.92), 0.98))
    }
  }

  return (
    <div className="tpLitePicker" aria-label={`${label}调色滑条`}>
      <div className="tpLiteRow">
        <span className="tpLiteCap">色相</span>
        <div
          ref={hueRef}
          className="tpHueBar"
          role="slider"
          aria-label={`${label}色相`}
          aria-valuemin={0}
          aria-valuemax={360}
          aria-valuenow={Math.round(h)}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            updateHue(e.clientX)
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            updateHue(e.clientX)
          }}
        >
          <span
            className="tpHueThumb"
            style={{ left: `${(h / 360) * 100}%`, background: pureHueHex }}
          />
        </div>
      </div>
      <div className="tpLiteRow">
        <span className="tpLiteCap">深浅</span>
        <div
          ref={valRef}
          className="tpHueBar"
          role="slider"
          aria-label={`${label}深浅`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(lightPos)}
          style={{
            background: `linear-gradient(90deg, #0E0F12 0%, ${midHex} 50%, #FAF8F4 100%)`,
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            updateLight(e.clientX)
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            updateLight(e.clientX)
          }}
        >
          <span
            className="tpHueThumb"
            style={{ left: `${Math.max(0, Math.min(100, lightPos))}%`, background: norm }}
          />
        </div>
      </div>
    </div>
  )
}

function ColorControlRow({
  label,
  value,
  swatches,
  isOpen,
  isAuto,
  onToggle,
  onChange,
}: {
  label: string
  value: string
  swatches: string[]
  isOpen: boolean
  isAuto?: boolean
  onToggle: () => void
  onChange: (hex: string) => void
}) {
  const [editingValue, setEditingValue] = useState<string | null>(null)
  const norm = normalizeHex(value, '#FAF6EE')
  const isCustomHex = !swatches.some((hex) => hex.toUpperCase() === norm.toUpperCase())

  return (
    <div className="tpColorRow">
      <div className="tpColorHead">
        <div className="tpColorLabelWrap">
          <span className="tpColorLabel">{label}</span>
          {isAuto ? <span className="tpAutoBadge">自动</span> : null}
        </div>
        <div className="tpColorInputs">
          <button
            type="button"
            className={isOpen ? 'tpTuneBtn on' : 'tpTuneBtn'}
            aria-expanded={isOpen}
            aria-label={`调节${label}`}
            onClick={onToggle}
          >
            <span className="tpLiveDot" style={{ background: norm }} aria-hidden="true" />
            <PaletteIcon size={12} />
            <span>{isOpen ? '收起' : '调色'}</span>
          </button>
          <input
            type="text"
            className="tpHexInput"
            value={editingValue ?? norm}
            aria-label={`${label}色值`}
            maxLength={7}
            onFocus={() => setEditingValue(norm)}
            onChange={(e) => {
              const next = e.target.value.toUpperCase()
              setEditingValue(next)
              if (isFullHex(next)) onChange(next)
            }}
            onBlur={() => setEditingValue(null)}
          />
        </div>
      </div>
      <div className="tpSwatches">
        {swatches.map((hex) => {
          const active = hex.toUpperCase() === norm.toUpperCase()
          return (
            <button
              key={hex}
              type="button"
              className={active ? 'tpSwatch on' : 'tpSwatch'}
              style={{ background: hex }}
              aria-label={`${label}预设 ${hex}`}
              onClick={() => onChange(hex.toUpperCase())}
            />
          )
        })}
        <button
          type="button"
          className={isOpen || isCustomHex ? 'tpRainbowBtn on' : 'tpRainbowBtn'}
          aria-label={`自由调节${label}`}
          title={`展开${label}色相与深浅滑条`}
          onClick={onToggle}
        >
          <span className="tpRainbowInner">+</span>
        </button>
      </div>
      {isOpen ? <DualSliderLitePicker label={label} value={norm} onChange={onChange} /> : null}
    </div>
  )
}

export function ThemePaletteBody() {
  const { spec, derived, savedCustom, setSpec, selectPreset, saveCurrentAsCustom, applySavedCustom, reset } =
    useShellTheme()
  const [openSlot, setOpenSlot] = useState<PaletteSlot | null>(null)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [feedback, setFeedback] = useState('')

  const toggleSlot = (slot: PaletteSlot) => {
    setOpenSlot((cur) => (cur === slot ? null : slot))
  }

  const updateColor = (patch: Partial<Pick<typeof spec, 'bg' | 'accent' | 'surfaceOverride' | 'inkOverride'>>) => {
    setFeedback('')
    setSpec((cur) => ({
      ...cur,
      id: 'custom',
      syncCanvas: true,
      ...patch,
    }))
  }

  return (
    <div className="tpBody">
      <div className="tpSecHead">
        <span className="tpSecTitle">预设方案</span>
      </div>
      <div className="tpPresetGrid">
        {SHELL_TONES.map((p) => {
          const active = spec.id === p.id
          return (
            <button
              key={p.id}
              type="button"
              className={active ? 'tpPresetBtn on' : 'tpPresetBtn'}
              aria-pressed={active}
              onClick={() => {
                setFeedback('')
                selectPreset(p.id)
              }}
            >
              <span
                className="libToneSwatch"
                aria-hidden="true"
                style={{
                  background: `linear-gradient(135deg, ${p.bgSwatch} 50%, ${p.accentSwatch} 50%)`,
                }}
              />
              <span className="tpPresetLabel">{p.label}</span>
            </button>
          )
        })}
        {savedCustom ? (
          <button
            type="button"
            className={
              spec.id === 'custom' &&
              spec.bg === savedCustom.bg &&
              spec.accent === savedCustom.accent
                ? 'tpPresetBtn on'
                : 'tpPresetBtn'
            }
            onClick={() => {
              applySavedCustom()
              setFeedback('已应用我的预设')
            }}
          >
            <span
              className="libToneSwatch"
              aria-hidden="true"
              style={{
                background: `linear-gradient(135deg, ${savedCustom.bg} 50%, ${savedCustom.accent} 50%)`,
              }}
            />
            <span className="tpPresetLabel">我的预设</span>
          </button>
        ) : null}
      </div>

      <div className="tpSecHead">
        <span className="tpSecTitle">自由配色</span>
        <span className="tpSecHint">点「调色」或 + 拖动色相与深浅</span>
      </div>
      <div className="tpPickersBox">
        <ColorControlRow
          label="页面底色"
          value={spec.bg}
          swatches={BG_QUICK_SWATCHES}
          isOpen={openSlot === 'bg'}
          onToggle={() => toggleSlot('bg')}
          onChange={(hex) => updateColor({ bg: hex })}
        />
        <ColorControlRow
          label="强调色"
          value={spec.accent}
          swatches={ACCENT_QUICK_SWATCHES}
          isOpen={openSlot === 'accent'}
          onToggle={() => toggleSlot('accent')}
          onChange={(hex) => updateColor({ accent: hex })}
        />
      </div>

      <div className="tpAdvWrap">
        <button
          type="button"
          className="tpAdvToggle"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((v) => !v)}
        >
          <span>高级微调（卡片表面 / 主文字色）</span>
          <span>{advancedOpen ? '收起' : '展开'}</span>
        </button>
        {advancedOpen ? (
          <div className="tpAdvBody">
            <ColorControlRow
              label="卡片表面色"
              value={spec.surfaceOverride ?? derived.surface}
              swatches={[derived.surface, '#FFFFFF', '#FAF6EE', '#ECEAE4', '#1F2126']}
              isOpen={openSlot === 'surface'}
              isAuto={!spec.surfaceOverride}
              onToggle={() => toggleSlot('surface')}
              onChange={(hex) => updateColor({ surfaceOverride: hex })}
            />
            <ColorControlRow
              label="主文字色"
              value={spec.inkOverride ?? derived.ink}
              swatches={[derived.ink, '#141413', '#232830', '#F2F0EC', '#FFFFFF']}
              isOpen={openSlot === 'ink'}
              isAuto={!spec.inkOverride}
              onToggle={() => toggleSlot('ink')}
              onChange={(hex) => updateColor({ inkOverride: hex })}
            />
            {spec.surfaceOverride || spec.inkOverride ? (
              <button
                type="button"
                className="btn ghost tiny"
                onClick={() => updateColor({ surfaceOverride: undefined, inkOverride: undefined })}
              >
                恢复自动派生
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {feedback ? <div className="tpFeedback">{feedback}</div> : null}

      <div className="tpFoot">
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            saveCurrentAsCustom()
            setFeedback('已保存为「我的预设」')
          }}
        >
          存为我的预设
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            reset()
            setOpenSlot(null)
            setFeedback('已重置为米白')
          }}
        >
          重置默认
        </button>
      </div>
    </div>
  )
}

export default function ThemePaletteSheet({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  if (!open) return null

  return (
    <div
      className="whoBack"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
      }}
    >
      <div
        className="pfPanel themeSheetPanel"
        role="dialog"
        aria-modal="true"
        aria-label="外观与配色"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheetGrab" />
        <div className="pfHead">
          <div>
            <div className="pfTitle">外观与配色</div>
            <div className="pfSub">自由调色盘 · 即时同步卡片库与长图</div>
          </div>
          <button type="button" className="btn ghost tiny" onClick={onClose}>
            完成
          </button>
        </div>
        <ThemePaletteBody />
      </div>
    </div>
  )
}
