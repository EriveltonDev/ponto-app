import type { DesktopApi } from '../shared/types'

declare global {
  interface Window {
    ponto: DesktopApi
  }
}

export {}
