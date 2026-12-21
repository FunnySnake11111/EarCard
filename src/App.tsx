import { useEffect, useState } from 'react'
import Editor, { type OnboardingEditorContext } from './app/Editor'
import Library from './app/Library'
import OnboardingWelcome from './app/OnboardingWelcome'
import { markOnboardingDone } from './app/onboarding'
import { getCardSafe as getCard, hydrateCardModel, listCardsSafe, saveCardSafe } from './app/store'
import type { CardRecord, ReviewerRecord } from './app/store'
import { SAMPLE_BASE } from './dev/sample'
import type { CardModel } from './render/types'
import { PALETTES } from './render/tokens'

type Route =
  | { kind: 'library' }
  | { kind: 'onboarding-welcome'; existingReviewer?: ReviewerRecord | null }
  | {
      kind: 'editor'
      cardId: string | null
      initial?: CardModel
      prefillBrand?: string
      onboarding?: OnboardingEditorContext
      instanceKey?: string
    }

export default function App() {
  const [route, setRoute] = useState<Route>(() =>
    new URLSearchParams(window.location.search).get('editor') === '1'
      ? { kind: 'editor', cardId: null }
      : { kind: 'library' },
  )
  const [booting, setBooting] = useState(
    new URLSearchParams(window.location.search).has('card') &&
      new URLSearchParams(window.location.search).get('editor') !== '1',
  )

  useEffect(() => {
    const search = new URLSearchParams(window.location.search)
    const id = search.get('card')
    if (!id) return
    const prepare = async () => {
      if (search.get('seed') === '1') {
        const rows = await listCardsSafe()
        if (!rows.length) {
          await saveCardSafe({
            ...SAMPLE_BASE,
            placeholders: false,
          })
        }
      }
      if (id !== 'last') return getCard(id)
      for (let i = 0; i < 10; i++) {
        const rows = await listCardsSafe()
        if (rows.length) return rows[0]
        await new Promise((r) => setTimeout(r, 200))
      }
      return undefined
    }
    const load = prepare()
    load
      .then(async (rec) => {
        if (!rec) return
        const hydrated = await hydrateCardModel(rec)
        setRoute({ kind: 'editor', cardId: rec.id, initial: hydrated })
      })
      .finally(() => setBooting(false))
  }, [])

  if (route.kind === 'onboarding-welcome') {
    return (
      <OnboardingWelcome
        initialReviewer={route.existingReviewer}
        onSkip={() => {
          markOnboardingDone()
          setRoute({ kind: 'library' })
        }}
        onContinue={(rv) => {
          setRoute({
            kind: 'editor',
            cardId: null,
            onboarding: {
              reviewerId: rv.id,
              reviewerName: rv.name,
              reviewerAvatar: rv.avatarUrl,
            },
            instanceKey: 'onboarding',
          })
        }}
      />
    )
  }

  if (route.kind === 'editor') {
    return (
      <Editor
        key={route.instanceKey ?? route.cardId ?? 'new'}
        initial={route.initial}
        cardId={route.cardId}
        prefillBrand={route.prefillBrand}
        onboarding={route.onboarding}
        onFinishOnboarding={(dest) => {
          markOnboardingDone()
          if (dest === 'new-card') {
            setRoute({
              kind: 'editor',
              cardId: null,
              instanceKey: `new-${Date.now()}`,
            })
          } else {
            setRoute({ kind: 'library' })
          }
        }}
        onBack={() => setRoute({ kind: 'library' })}
      />
    )
  }

  if (booting) {
    return <div style={{ minHeight: '100vh', background: PALETTES.light.bg }} />
  }

  return (
    <Library
      onStartOnboarding={(existing) =>
        setRoute({ kind: 'onboarding-welcome', existingReviewer: existing ?? null })
      }
      onOpen={(rec?: CardRecord, opts?: { prefillBrand?: string }) => {
        if (!rec) {
          setRoute({
            kind: 'editor',
            cardId: null,
            initial: undefined,
            prefillBrand: opts?.prefillBrand,
          })
          return
        }
        void hydrateCardModel(rec).then((hydrated) => {
          setRoute({
            kind: 'editor',
            cardId: rec.id,
            initial: hydrated,
            prefillBrand: opts?.prefillBrand,
          })
        })
      }}
    />
  )
}
