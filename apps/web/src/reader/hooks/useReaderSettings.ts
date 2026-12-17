import { useState, useEffect, useCallback } from 'react'

export type Theme = 'light' | 'sepia' | 'dark'
export type FontFamily = 'serif' | 'literata' | 'sans' | 'dyslexic' | 'original'
export type TextAlign = 'left' | 'center' | 'justify'

export interface ReaderSettings {
  fontSize: number // 16-26
  lineHeight: number // 1.5, 1.6, 1.65, 1.8
  textAlign: TextAlign
  theme: Theme
  fontFamily: FontFamily
  ttsSpeed: number // 0.75 - 2.0
  ttsVoiceEn: string
  showReaderStats: boolean
  showInlineTranslations: boolean
}

/** Also the V2 reader's gloss setting's store (#1271: the same `showInlineTranslations`). */
export const STORAGE_KEY = 'reader.settings.v1'

const defaults: ReaderSettings = {
  fontSize: 20,
  lineHeight: 1.6,
  textAlign: 'center',
  theme: 'light',
  fontFamily: 'serif',
  ttsSpeed: 1.0,
  ttsVoiceEn: 'en-US-AriaNeural',
  showReaderStats: true,
  showInlineTranslations: true,
}

function load(): ReaderSettings {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) return { ...defaults, ...JSON.parse(stored) }
  } catch {}
  return defaults
}

function save(settings: ReaderSettings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
}

export function useReaderSettings() {
  const [settings, setSettings] = useState<ReaderSettings>(load)

  useEffect(() => {
    save(settings)
    // Apply theme to html element
    document.documentElement.dataset.theme = settings.theme
    // Cleanup: remove data-theme when reader unmounts
    return () => {
      delete document.documentElement.dataset.theme
    }
  }, [settings])

  const update = useCallback((partial: Partial<ReaderSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }))
  }, [])

  const reset = useCallback(() => {
    setSettings(defaults)
  }, [])

  return { settings, update, reset }
}
