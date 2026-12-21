import { useRef, useState } from 'react'
import { processAvatarFile } from './media'
import { saveReviewerSafe, setActiveReviewerId, type ReviewerRecord } from './store'
import './onboarding.css'

function todayISO(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function EarCardEmblem() {
  return (
    <svg width="48" height="48" viewBox="20 20 68 68" fill="none" aria-hidden="true">
      <rect
        x="30.6"
        y="33"
        width="36"
        height="42"
        rx="5.2"
        transform="rotate(-19 48.6 54)"
        fill="currentColor"
        opacity="0.22"
      />
      <rect
        x="32.4"
        y="31.25"
        width="38"
        height="45.5"
        rx="5.5"
        transform="rotate(-9.5 51.4 54)"
        fill="currentColor"
        opacity="0.48"
      />
      <rect
        x="35.8"
        y="29"
        width="41"
        height="50"
        rx="6"
        fill="var(--paper-lit, #FFFDF9)"
        stroke="var(--paper, #FAF6EE)"
        strokeWidth="4.4"
      />
      <rect
        x="35.8"
        y="29"
        width="41"
        height="50"
        rx="6"
        fill="var(--paper-lit, #FFFDF9)"
        stroke="currentColor"
        strokeWidth="2.4"
      />
      <path
        d="M43.4 43.2C43.4 37.6 53.2 37.4 53.2 43.4C53.2 47.2 49.8 48.2 49.2 51C48.7 53.3 49.6 55.8 46.8 57C44.6 57.8 42.8 56.2 42.9 53.8"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M46.3 43.5C46.5 41 50 41.2 49.8 44C49.7 45.6 48 46.5 47.4 48.2"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="69.3" cy="36.2" r="2.5" fill="var(--signal, #C92A1D)" />
      <rect x="57.8" y="49.8" width="2.7" height="6.6" rx="1.35" fill="var(--signal, #C92A1D)" />
      <rect x="62.3" y="46.2" width="2.7" height="10.2" rx="1.35" fill="var(--signal, #C92A1D)" />
      <rect x="66.8" y="42.2" width="2.7" height="14.2" rx="1.35" fill="var(--signal, #C92A1D)" />
      <line x1="42.8" y1="64.2" x2="64" y2="64.2" stroke="currentColor" strokeOpacity="0.32" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="42.8" y1="69.8" x2="58.6" y2="69.8" stroke="currentColor" strokeOpacity="0.22" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}

export default function OnboardingWelcome({
  initialReviewer,
  onSkip,
  onContinue,
}: {
  initialReviewer?: ReviewerRecord | null
  onSkip: () => void
  onContinue: (rv: ReviewerRecord) => void
}) {
  const [name, setName] = useState(() => initialReviewer?.name ?? '')
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(() => initialReviewer?.avatarUrl)
  const [nameError, setNameError] = useState(false)
  const [saving, setSaving] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const handleFile = (file?: File) => {
    if (!file) return
    void processAvatarFile(file)
      .then((url) => setAvatarUrl(url))
      .catch(() => {
        const reader = new FileReader()
        reader.onload = () => {
          if (typeof reader.result === 'string') setAvatarUrl(reader.result)
        }
        reader.readAsDataURL(file)
      })
  }

  const handleSubmit = async () => {
    const trimmed = name.trim()
    if (!trimmed) {
      setNameError(true)
      return
    }
    if (saving) return
    setSaving(true)
    try {
      const unchanged =
        Boolean(initialReviewer) &&
        trimmed === (initialReviewer?.name ?? '').trim() &&
        (avatarUrl ?? '') === (initialReviewer?.avatarUrl ?? '')
      if (unchanged && initialReviewer) {
        setActiveReviewerId(initialReviewer.id)
        onContinue(initialReviewer)
        return
      }
      const saved = await saveReviewerSafe({
        id: initialReviewer?.id,
        name: trimmed,
        avatarUrl,
      })
      setActiveReviewerId(saved.id)
      onContinue(saved)
    } finally {
      setSaving(false)
    }
  }

  const trimmedName = name.trim()

  return (
    <div className="obWelcomePage">
      <div className="obWelcomeInner">
        <div className="obWelcomeTop">
          <span className="obWelcomeKicker">欢迎使用 EarCard · 第 1 步</span>
          <button
            type="button"
            className="obSkipBtn"
            data-onboarding-skip
            onClick={onSkip}
          >
            跳过
          </button>
        </div>

        <div className="obWelcomeHero">
          <EarCardEmblem />
          <h1 className="obWelcomeTitle">先认识一下，怎么署名？</h1>
          <p className="obWelcomeSub">
            建一次评测人档案，之后每张新卡都会自动带上你的头像与署名。
          </p>
        </div>

        <div className="obFormCard">
          <div className="obAvatarRow">
            <button
              type="button"
              className="obAvatarBtn"
              onClick={() => fileRef.current?.click()}
              aria-label="上传评测人头像"
            >
              {avatarUrl ? (
                <img className="obAvatarImg" src={avatarUrl} alt="" />
              ) : (
                <span className="obAvatarPh">{(trimmedName || '耳').slice(0, 1)}</span>
              )}
              <span className="obAvatarBadge">头像</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                handleFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <div className="obAvatarMeta">
              <div className="obAvatarTitle">头像（可选）</div>
              <div className="obAvatarBtns">
                <button
                  type="button"
                  className="obMiniBtn"
                  onClick={() => fileRef.current?.click()}
                >
                  {avatarUrl ? '更换头像' : '上传头像'}
                </button>
                {avatarUrl ? (
                  <button
                    type="button"
                    className="obMiniBtn"
                    onClick={() => setAvatarUrl(undefined)}
                  >
                    清除
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <div className="obField">
            <label htmlFor="ob-welcome-name" className="obFieldLabel">
              评测人署名
            </label>
            <input
              id="ob-welcome-name"
              className="obNameInput"
              value={name}
              maxLength={24}
              placeholder="例如：阿明 / 随听笔记"
              onChange={(e) => {
                setName(e.target.value)
                if (e.target.value.trim()) setNameError(false)
              }}
            />
          </div>

          <div className="obSigPreview">
            <span className="obSigLabel">卡片底部署名预览</span>
            <div className="obSigBar">
              <span className="obSigId">
                {avatarUrl ? (
                  <img className="obSigAv" src={avatarUrl} alt="" />
                ) : (
                  <span className="obSigAv ph">{(trimmedName || '?').slice(0, 1)}</span>
                )}
                <span className={trimmedName ? 'obSigName' : 'obSigName empty'}>
                  {trimmedName || '未填写署名'}
                </span>
                <span className="obSigDate">· {todayISO()}</span>
              </span>
              <span className="obSigDots" aria-hidden="true">
                ···
              </span>
            </div>
          </div>
        </div>

        {nameError ? (
          <div className="obWarnText" role="alert">
            请先输入一个评测人署名
          </div>
        ) : null}

        <div className="obWelcomeFoot">
          <button
            type="button"
            className="obSubmitBtn"
            disabled={saving}
            onClick={() => void handleSubmit()}
          >
            {saving ? '保存中…' : '下一步：认识编辑器 →'}
          </button>
          <div className="obFootNote">
            接下来会用临时原创示例卡带您认一遍界面，不会占用卡片库
          </div>
        </div>
      </div>
    </div>
  )
}
