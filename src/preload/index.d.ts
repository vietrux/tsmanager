import type { MeoworkApi } from '../shared/api'

declare global {
  interface Window {
    api: MeoworkApi
  }
}

export {}
