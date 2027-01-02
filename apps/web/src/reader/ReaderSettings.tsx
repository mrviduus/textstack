import { useEffect, useId, useMemo, useRef, useState } from 'react'
// A deep import of packages/reader source, as ReaderHost.tsx's.
import {
  ALIGNS, FAMILIES, FONT_MAX, FONT_MIN, FONT_STEP, LINE_HEIGHTS, SETTINGS_KEY, THEMES, choose, parseChosen, readSettings,
  type FontFamily, type Settings, type TextAlign, type Theme,
} from '../../../../packages/reader/src/settings.mjs'
import { ZOOM_MAX, ZOOM_MIN, type Zoom } from '../../../../packages/reader/src/zoom.mjs'
import { useTranslation } from '../hooks/useTranslation'
import { readItem, writeItem } from '../lib/safeLocalStorage'
import { readGlosses, withGlosses } from '../../../../packages/reader/src/wordMarks.mjs'
import { STORAGE_KEY as LEGACY_SETTINGS_KEY } from './hooks/useReaderSettings'
import { ReaderPanel } from './ReaderPanel'
import { Drop } from '../components/Drop'
import { SwitchTrack } from '../components/SwitchTrack'

/**
 * The V2 reader's settings on this device (#1260): the reader's choices in localStorage (settings.mjs reads them:
 * a damaged or older value is no choice), the page's whole settings object, and the theme on <html>, which is
 * what colours the bars (reader.css `data-theme`, the legacy reader's own switch).
 */
export function usePageSettings() {
  const [chosen, setChosen] = useState(() => parseChosen(readItem(SETTINGS_KEY)))
  const settings = useMemo(() => readSettings(chosen), [chosen])
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
    return () => { delete document.documentElement.dataset.theme }
  }, [settings.theme])
  const update = (patch: Partial<Settings>) => {
    const next = choose(chosen, patch)
    setChosen(next)
    writeItem(SETTINGS_KEY, JSON.stringify(next))
  }
  return { settings, update }
}

/**
 * #1271: whether saved words show their translation, the legacy reader's own setting (`showInlineTranslations` in its
 * stored settings): one choice for both readers on this device.
 */
export function useGlosses() {
  const [on, setOn] = useState(() => readGlosses(readItem(LEGACY_SETTINGS_KEY)))
  const set = (next: boolean) => {
    setOn(next)
    writeItem(LEGACY_SETTINGS_KEY, withGlosses(readItem(LEGACY_SETTINGS_KEY), next))
  }
  return [on, set] as const
}

// `book`: the book's own alignment, the default (no rule of ours).
const ALIGN_LABEL: Record<TextAlign, string> = { book: 'v2Reader.alignBook', left: 'v2Reader.alignLeft', center: 'v2Reader.alignCenter', justify: 'v2Reader.alignJustify' }
const FAMILY_LABEL: Record<FontFamily, string> = {
  serif: 'v2Reader.fontSerif', literata: 'v2Reader.fontLiterata', sans: 'v2Reader.fontSans', dyslexic: 'v2Reader.fontDyslexic', original: 'v2Reader.fontOriginal',
}
/** Each name in the list is drawn in its own font (the app's own faces, reader.css): the reader sees what they get. */
const FAMILY_PREVIEW: Record<FontFamily, string | undefined> = {
  serif: '"TextStack", "Literata Preview", Georgia, serif', literata: '"Literata Preview", Georgia, serif',
  sans: '"Source Sans 3", system-ui, sans-serif', dyslexic: '"OpenDyslexic Preview", sans-serif', original: undefined,
}
const THEME_LABEL: Record<Theme, string> = { light: 'v2Reader.themeLight', sepia: 'v2Reader.themeSepia', dark: 'v2Reader.themeDark' }

export interface SettingsRows {
  settings: Settings
  onUpdate: (patch: Partial<Settings>) => void
  /** False for a fixed-layout book (PDF, CBZ, a pre-paginated EPUB): only the theme applies, the rest is disabled. */
  typography: boolean
  /** #2107: the card translates by itself, and its switch. */
  translation?: { on: boolean; onChange: (on: boolean) => void }
  /** #1271: saved words' translations shown, and its switch; absent where nothing is marked (an image or PDF book). */
  glosses?: { on: boolean; onChange: (on: boolean) => void }
  /** ADR-036: the highlights and notes of the friend who shares this book; absent where there are none. */
  friend?: { name: string; on: boolean; onChange: (on: boolean) => void }
  /** Paginated or scrolled, and its change: on a phone, where the top bar has no room for the switch. */
  flow?: { value: 'paginated' | 'scrolled'; onChange: (flow: 'paginated' | 'scrolled') => void }
  /** #1921: a fixed-layout book's zoom (a fit or a scale), the scale shown in percent, and its change. */
  zoom?: { zoom: Zoom; percent: number; onChange: (zoom: Zoom | 'in' | 'out') => void }
}

/** The settings panel: the legacy reader's drawer (reader.css) with the five V2 settings. */
export function ReaderSettingsDrawer({ open, onClose, ...rows }: SettingsRows & { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <ReaderPanel open={open} onClose={onClose} label={t('v2Reader.settings')} className="reader-settings-drawer" testId="v2-settings">
      {() => (<>
        <div className="reader-settings-drawer__header">
          <h3>{t('v2Reader.settings')}</h3>
          <button onClick={onClose} className="reader-settings-drawer__close" aria-label={t('v2Reader.settingsClose')}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <SettingsBody {...rows} />
      </>)}
    </ReaderPanel>
  )
}

/** The settings themselves: in the drawer, and in the phone's side menu. `sample`: a line of text that shows each choice (the menu covers the book). */
export function SettingsBody({ settings, onUpdate, typography, translation, glosses, friend, flow, zoom, sample = false }: SettingsRows & { sample?: boolean }) {
  const { t } = useTranslation()
  const [fontsOpen, setFontsOpen] = useState(false)
  const fontRow = useRef<HTMLButtonElement>(null)
  return (
    <>
      {sample && typography && (
        <p className="reader-settings-drawer__sample" aria-hidden="true" style={{
          fontFamily: FAMILY_PREVIEW[settings.fontFamily], fontSize: settings.fontSize, lineHeight: settings.lineHeight,
          textAlign: settings.textAlign === 'book' ? undefined : settings.textAlign,
        }}>{t('v2Reader.sample')}</p>
      )}
      <div className="reader-settings-drawer__section reader-settings-drawer__section--row">
        <label>{t('v2Reader.theme')}</label>
        <div className="reader-settings-drawer__themes">
          {(Object.keys(THEMES) as Theme[]).map((theme) => (
            <button
              key={theme}
              className={`reader-settings-drawer__theme ${settings.theme === theme ? 'active' : ''}`}
              style={{ backgroundColor: THEMES[theme].bg }}
              onClick={() => onUpdate({ theme })}
              aria-label={t(THEME_LABEL[theme])}
              aria-pressed={settings.theme === theme}
              title={t(THEME_LABEL[theme])}
            />
          ))}
        </div>
      </div>

      {zoom && (
        // #1921: the page's size on screen. − and + step from the scale shown; a fit follows the window.
        <div className="reader-settings-drawer__section" data-testid="v2-zoom">
          <label>{t('v2Reader.pageSize')}</label>
          <Choice label={t('v2Reader.pageSize')} options={['fit-page', 'fit-width'] as const} value={zoom.zoom} onChoose={zoom.onChange}
            name={(fit) => t(fit === 'fit-page' ? 'v2Reader.fitPage' : 'v2Reader.fitWidth')} />
          <div className="reader-settings-drawer__font-size">
            <button onClick={() => zoom.onChange('out')} disabled={zoom.percent <= ZOOM_MIN * 100} aria-label={t('v2Reader.zoomOut')} className="v2-reader__font-step" data-glyph="−" />
            <span data-testid="v2-zoom-percent">{zoom.percent}%</span>
            <button onClick={() => zoom.onChange('in')} disabled={zoom.percent >= ZOOM_MAX * 100} aria-label={t('v2Reader.zoomIn')} className="v2-reader__font-step" data-glyph="+" />
          </div>
        </div>
      )}

      {/* A fieldset disables every control in it at once. */}
      <fieldset className="v2-reader__typography" disabled={!typography} data-testid="v2-settings-typography">
        {!typography && <p className="v2-reader__fixed-note">{t('v2Reader.fixedLayout')}</p>}
        <div className="reader-settings-drawer__section reader-settings-drawer__section--row">
          <label>{t('v2Reader.fontSize')}</label>
          {/* The glyphs are CSS (`data-glyph`): the buttons' names are their labels, nothing else is text (#1267, axe
              label-content-name-mismatch). */}
          <div className="reader-settings-drawer__font-size">
            <button onClick={() => onUpdate({ fontSize: settings.fontSize - FONT_STEP })} disabled={settings.fontSize <= FONT_MIN} aria-label={t('v2Reader.fontSmaller')} className="v2-reader__font-step" data-glyph="A-" />
            <span data-testid="v2-font-size">{settings.fontSize}px</span>
            <button onClick={() => onUpdate({ fontSize: settings.fontSize + FONT_STEP })} disabled={settings.fontSize >= FONT_MAX} aria-label={t('v2Reader.fontLarger')} className="v2-reader__font-step" data-glyph="A+" />
          </div>
        </div>

        <div className="reader-settings-drawer__section">
          {/* A row that opens the list (owner 2026-12-17): not the system dropdown, which cannot draw each name in its font. */}
          <button ref={fontRow} type="button" className="reader-settings-drawer__font-row" aria-expanded={fontsOpen} aria-controls="reader-font-list" onClick={() => setFontsOpen((o) => !o)}>
            <span className="reader-settings-drawer__font-label">{t('v2Reader.font')}</span>
            <span style={{ fontFamily: FAMILY_PREVIEW[settings.fontFamily] }}>{t(FAMILY_LABEL[settings.fontFamily])}</span>
            <span aria-hidden="true">{fontsOpen ? '⌃' : '›'}</span>
          </button>
          {fontsOpen && (
            <div id="reader-font-list" className="reader-settings-drawer__font-list" role="group" aria-label={t('v2Reader.font')}>
              {FAMILIES.map((fontFamily) => (
                <button key={fontFamily} type="button" className={settings.fontFamily === fontFamily ? 'active' : ''} aria-pressed={settings.fontFamily === fontFamily}
                  style={{ fontFamily: FAMILY_PREVIEW[fontFamily] }} onClick={() => { onUpdate({ fontFamily }); setFontsOpen(false); fontRow.current?.focus() }}>
                  {t(FAMILY_LABEL[fontFamily])}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="reader-settings-drawer__section">
          <label>{t('v2Reader.lineHeight')}</label>
          <Choice label={t('v2Reader.lineHeight')} options={LINE_HEIGHTS} value={settings.lineHeight} onChoose={(lineHeight) => onUpdate({ lineHeight })} name={String} />
        </div>

        <div className="reader-settings-drawer__section">
          <label>{t('v2Reader.textAlign')}</label>
          <Choice label={t('v2Reader.textAlign')} options={ALIGNS} value={settings.textAlign} onChoose={(textAlign) => onUpdate({ textAlign })} name={(textAlign) => t(ALIGN_LABEL[textAlign])} />
        </div>
      </fieldset>

      {flow && (
        <div className="reader-settings-drawer__section">
          <label>{t('reader.v2Settings.readingMode')}</label>
          <Choice label={t('reader.v2Settings.readingMode')} options={['paginated', 'scrolled'] as const} value={flow.value} onChoose={flow.onChange} disabled={!typography}
            name={(mode) => t(mode === 'paginated' ? 'v2Reader.paginated' : 'v2Reader.scrolled')} />
        </div>
      )}

      {translation && <Switch label={t('v2Reader.translate')} about={t('v2Reader.translateDesc')} testId="v2-translate" {...translation} />}
      {glosses && <Switch label={t('v2Reader.inlineTranslations')} about={t('v2Reader.inlineTranslationsDesc')} testId="v2-glosses" {...glosses} />}
      {friend && <Switch label={t('v2Reader.friendNotes', { name: friend.name })} about={t('v2Reader.friendNotesDesc')} testId="v2-friend-notes" on={friend.on} onChange={friend.onChange} />}
    </>
  )
}

/** One of a few options, as one control: the pill under the chosen one stretches to the next (`Drop`). None chosen: no pill. */
function Choice<T extends string | number>({ label, options, value, name, onChoose, disabled }: {
  label: string; options: readonly T[]; value: unknown; name: (option: T) => string; onChoose: (option: T) => void; disabled?: boolean
}) {
  return (
    <div className={`reader-settings-drawer__options`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o} type="button" className={o === value ? 'active' : ''} aria-pressed={o === value} disabled={disabled} onClick={() => onChoose(o)}>
          {name(o)}
        </button>
      ))}
      <Drop />
    </div>
  )
}

/** A switch and what it does. The row is its label: a tap anywhere on it turns the switch. */
function Switch({ label, about, testId, on, onChange }: { label: string; about: string; testId: string; on: boolean; onChange: (on: boolean) => void }) {
  const id = useId()
  return (
    <label className="reader-settings-drawer__section reader-settings-drawer__toggle-row">
      <span>
        <span id={`${id}-name`}>{label}</span>
        <span id={`${id}-about`} className="reader-settings-drawer__toggle-desc">{about}</span>
      </span>
      <button type="button" className="reader-settings-drawer__toggle" onClick={() => onChange(!on)} role="switch" aria-checked={on} aria-labelledby={`${id}-name`} aria-describedby={`${id}-about`} data-testid={testId}>
        <SwitchTrack on={on} />
      </button>
    </label>
  )
}
