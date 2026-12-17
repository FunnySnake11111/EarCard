import { registerPlugin } from '@capacitor/core'
import { Capacitor } from '@capacitor/core'

interface AppToastPlugin {
  show(options: { text: string; duration?: number }): Promise<void>
}

const AppToast = registerPlugin<AppToastPlugin>('AppToast')

/** 原生端走系统 Toast（底部、系统样式）；网页/无头环境返回 false 交给页面内提示。 */
export function nativeToast(text: string): boolean {
  if (Capacitor.getPlatform() === 'web') return false
  void AppToast.show({ text, duration: 1 })
  return true
}
