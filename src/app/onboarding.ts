export const ONBOARDING_KEY = 'earcard.onboarding.v1'

export function isOnboardingDone(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_KEY) === 'done'
  } catch {
    return false
  }
}

export function markOnboardingDone(): void {
  try {
    localStorage.setItem(ONBOARDING_KEY, 'done')
  } catch {
    /* 存储不可用时仅本次会话生效 */
  }
}

export function shouldAutoStartOnboarding({
  cardsCount,
  reviewersCount,
  search,
}: {
  cardsCount: number
  reviewersCount: number
  search: string
}): boolean {
  const qs = new URLSearchParams(search)
  if (qs.get('onboarding') === '1') return true
  if (
    qs.get('onboarding') === '0' ||
    qs.has('seed') ||
    qs.has('editor') ||
    qs.has('card') ||
    qs.has('menu') ||
    qs.has('trash') ||
    qs.has('who') ||
    qs.has('profiles') ||
    qs.has('dev')
  ) {
    return false
  }
  return !isOnboardingDone() && cardsCount === 0 && reviewersCount === 0
}
