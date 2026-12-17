import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { RADAR_AXES } from '../render/types'
import type { RadarAxisKey, RadarValues } from '../render/types'
import { EqScoreBars } from './BrandMarks'

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      {title ? <div className="sectionHead">{title}</div> : null}
      {children}
    </section>
  )
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="rowLabel">{label}</div>
      <div className="rowBody">{children}</div>
    </div>
  )
}

export function ChipRow<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="chips">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`chip${o.value === value ? ' on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function fmtScore(v: number): string {
  const r = Math.round(v * 10) / 10
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

const clampScore = (n: number) => Math.max(0, Math.min(5, Math.round(n * 10) / 10))


/** 0–5 的刻度条：拖动 / 点按 / 键盘 ←→ 均 0.5 步进；评分与雷达共用。 */
export function MeterBar({
  value,
  onChange,
  label,
  big = false,
}: {
  value: number
  onChange: (v: number) => void
  label: string
  big?: boolean
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const dragging = useRef(false)
  const [active, setActive] = useState(false)

  const setFromX = (clientX: number) => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    if (r.width <= 0) return
    const f = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
    onChange(clampScore(Math.round(f * 5 * 10) / 10))
  }

  const pct = Math.max(0, Math.min(100, (value / 5) * 100))

  return (
    <div
      className={`rMeter${big ? ' rMeterBig' : ''}${active ? ' dragging' : ''}`}
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={5}
      aria-valuenow={Number(fmtScore(value))}
      aria-valuetext={`${fmtScore(value)} 分`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        dragging.current = true
        setActive(true)
        setFromX(e.clientX)
      }}
      onPointerMove={(e) => {
        if (dragging.current) setFromX(e.clientX)
      }}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
        dragging.current = false
        setActive(false)
      }}
      onPointerCancel={() => {
        dragging.current = false
        setActive(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          const dir = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.1 : 0.1
          onChange(clampScore(value + dir))
        }
      }}
    >
      <div className="rMeterFill" style={{ width: `${pct}%` }}>
        {pct > 1 ? <span className="rMeterPointer" aria-hidden="true" /> : null}
      </div>
      <div className="rMeterTicks" aria-hidden="true" />
      {big ? (
        <span className="rMeterHint" aria-hidden="true">0.0 — 5.0 滑动调分</span>
      ) : null}
    </div>
  )
}

export function RadarEditor({
  values,
  onChange,
}: {
  values: RadarValues
  onChange: (axis: RadarAxisKey, v: number) => void
}) {
  return (
    <div className="radarEditor">
      {RADAR_AXES.map((axis) => {
        const v = values[axis.key]
        return (
          <div className="rMeterRow" key={axis.key}>
            <span className="rMeterLabel">{axis.label}</span>
            <MeterBar
              value={v}
              label={`${axis.label} 分值`}
              onChange={(nv) => onChange(axis.key, nv)}
            />
            <input
              className="rMeterNum"
              inputMode="decimal"
              value={v.toFixed(1)}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/[^0-9.]/g, ''))
                if (Number.isFinite(n)) onChange(axis.key, clampScore(n))
              }}
              aria-label={`${axis.label} 分值输入`}
            />
          </div>
        )
      })}
      <p className="ratingHint">拖动或点按刻度，步进 0.1；也可直接输入 0–5 的小数。</p>
    </div>
  )
}

/**
 * 评分面板：与雷达同款刻度条（拖动 / 点按 / 键盘 0.1 步进），也可直接键入任意数值。
 * 只负责 0–5，非法输入自动夹到边界。
 */
export function RatingEditor({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState(value.toFixed(1))

  useEffect(() => {
    setDraft(value.toFixed(1))
  }, [value])

  const apply = (n: number) => onChange(clampScore(n))

  const commit = (raw: string) => {
    const text = raw.replace(',', '.').trim()
    const n = Number(text)
    if (!text || !Number.isFinite(n)) {
      setDraft(value.toFixed(1))
      return
    }
    const c = clampScore(n)
    setDraft(c.toFixed(1))
    apply(c)
  }

  return (
    <div className="ratingEditor">
      <div className="ratingHero">
        <button type="button" className="stepBtn" onClick={() => apply(value - 0.1)} aria-label="减 0.1">
          −
        </button>
        <input
          className="ratingInput"
          type="text"
          inputMode="decimal"
          value={draft}
          aria-label="评分数值"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit((e.target as HTMLInputElement).value)
            if (e.key === 'Escape') setDraft(value.toFixed(1))
          }}
        />
        <button type="button" className="stepBtn" onClick={() => apply(value + 0.1)} aria-label="加 0.1">
          +
        </button>
        <span className="ratingUnit">/&nbsp;5</span>
        <EqScoreBars
          stars={value}
          height={24}
          barWidth={4.5}
          gap={3.5}
          accent="var(--signal)"
          trackColor="var(--hairline)"
        />
      </div>

      <MeterBar value={value} label="评分" onChange={apply} big />

      <div className="chips">
        {[3, 3.5, 4, 4.2, 4.5, 4.8, 5].map((v) => (
          <button
            key={v}
            type="button"
            className={`chip${Math.abs(value - v) < 0.001 ? ' on' : ''}`}
            onClick={() => apply(v)}
          >
            {fmtScore(v)}
          </button>
        ))}
      </div>
      <p className="ratingHint">拖动或点按刻度，步进 0.1；也可直接填 4.2 这类小数。</p>
    </div>
  )
}

export function RangeField({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (v: number) => void
}) {
  return (
    <div className="radarRow">
      <label>{label}</label>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="radarVal">{value}</span>
    </div>
  )
}
