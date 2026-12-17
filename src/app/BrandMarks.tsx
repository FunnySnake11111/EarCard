export function EqScoreBars({
  stars,
  height = 14,
  barWidth = 3.5,
  gap = 2.5,
  accent = 'var(--lib-accent, var(--signal, #C92A1D))',
  trackColor = 'var(--hairline, rgba(20, 22, 24, 0.12))',
}: {
  stars: number
  height?: number
  barWidth?: number
  gap?: number
  accent?: string
  trackColor?: string
}) {
  const stepFactors = [0.46, 0.59, 0.72, 0.86, 1]
  return (
    <span
      className="eqScoreBars"
      style={{ display: 'inline-flex', alignItems: 'flex-end', gap, height }}
      aria-hidden="true"
    >
      {stepFactors.map((factor, idx) => {
        const barH = Math.max(5, Math.round(height * factor))
        const ratio = Math.max(0, Math.min(1, stars - idx))
        return (
          <span
            key={idx}
            className="eqScoreTrack"
            style={{
              width: barWidth,
              height: barH,
              borderRadius: 99,
              background: trackColor,
              position: 'relative',
              overflow: 'hidden',
              display: 'inline-flex',
              alignItems: 'flex-end',
            }}
          >
            {ratio > 0 ? (
              <span
                className="eqScoreFill"
                style={{
                  width: '100%',
                  height: `${Math.round(ratio * 100)}%`,
                  borderRadius: 99,
                  background: accent,
                  transition: 'height 0.2s ease, background-color 0.2s ease',
                }}
              />
            ) : null}
          </span>
        )
      })}
    </span>
  )
}

export function EqLoaderBars({
  animating = true,
  height = 16,
  accent = 'currentColor',
}: {
  animating?: boolean
  height?: number
  accent?: string
}) {
  const ratios = [0.48, 0.76, 1]
  return (
    <span
      className="eqLoaderBars"
      style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 3, height }}
      aria-hidden="true"
    >
      {ratios.map((r, i) => (
        <span
          key={i}
          className={animating ? `eqLoaderBar eqLoaderBar${i + 1}` : 'eqLoaderBar'}
          style={{
            width: 3.5,
            height: Math.max(5, Math.round(height * r)),
            borderRadius: 99,
            background: accent,
            transformOrigin: 'bottom center',
            display: 'inline-block',
          }}
        />
      ))}
    </span>
  )
}

export function PaletteIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M10 2.5C5.7 2.5 2.5 5.6 2.5 9.6C2.5 13.2 5.1 16.5 8.8 16.5C9.9 16.5 10.6 15.8 10.6 14.9C10.6 14.4 10.4 14 10.2 13.6C10 13.3 10.2 12.8 10.7 12.8H12.8C15.5 12.8 17.5 10.9 17.5 8.5C17.5 5.1 14.2 2.5 10 2.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <circle cx="6.6" cy="8.2" r="1.15" fill="currentColor" />
      <circle cx="9.8" cy="6.2" r="1.15" fill="currentColor" />
      <circle cx="13.2" cy="8.2" r="1.15" fill="currentColor" />
    </svg>
  )
}
