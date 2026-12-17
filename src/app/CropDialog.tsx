import { useEffect, useRef, useState } from 'react'

export interface CropValue {
  url: string
  focusX: number
  focusY: number
  zoom: number
}

/** 封面临时裁剪：拖拽移动焦点 + 滑杆缩放，确认后写回 CardModel。 */
export default function CropDialog({
  src,
  initial,
  onCancel,
  onConfirm,
}: {
  src: string
  initial: { focusX: number; focusY: number; zoom: number }
  onCancel: () => void
  onConfirm: (v: { focusX: number; focusY: number; zoom: number }) => void
}) {
  const [focusX, setFocusX] = useState(initial.focusX)
  const [focusY, setFocusY] = useState(initial.focusY)
  const [zoom, setZoom] = useState(initial.zoom)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null)

  const clamp = (v: number) => Math.min(1, Math.max(0, v))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    <div className="modal" role="dialog" aria-modal="true">
      <div className="modalHead">
        <span style={{ fontSize: 15, fontWeight: 600 }}>裁剪封面</span>
        <button className="btn small ghost" onClick={onCancel}>
          取消
        </button>
      </div>

      <div className="cropStage">
        <div
          className="cropFrame"
          ref={frameRef}
          onPointerDown={(e) => {
            dragRef.current = { x: e.clientX, y: e.clientY, fx: focusX, fy: focusY }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            const d = dragRef.current
            const box = frameRef.current?.getBoundingClientRect()
            if (!d || !box) return
            const k = 1 / (box.width * zoom)
            setFocusX(clamp(d.fx - (e.clientX - d.x) * k))
            setFocusY(clamp(d.fy - (e.clientY - d.y) * k * (box.width / box.height)))
          }}
          onPointerUp={() => {
            dragRef.current = null
          }}
        >
          <img
            src={src}
            alt=""
            draggable={false}
            style={{
              objectPosition: `${focusX * 100}% ${focusY * 100}%`,
              transform: `scale(${zoom})`,
              transformOrigin: `${focusX * 100}% ${focusY * 100}%`,
            }}
          />
        </div>
      </div>

      <div className="cropZoom">
        <span>缩放</span>
        <input
          type="range"
          min={1}
          max={2.5}
          step={0.01}
          value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
        />
        <span style={{ width: 40, textAlign: 'right' }}>{zoom.toFixed(2)}×</span>
      </div>

      <div className="modalFoot">
        <span style={{ fontSize: 12, color: 'rgba(255,255,255,.6)' }}>
          拖动图片调整取景；深色主题不羽化，浅色主题底部会渐隐
        </span>
        <button className="btn" onClick={() => onConfirm({ focusX, focusY, zoom })}>
          确定
        </button>
      </div>
    </div>
  )
}
