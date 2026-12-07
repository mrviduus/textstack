import { useState, useEffect, useRef } from 'react'
import { useTranslation } from '../../hooks/useTranslation'
import { useLanguage } from '../../context/LanguageContext'
import { useNativeLanguage } from '../../context/NativeLanguageContext'
import { POPULAR_LANGUAGES, getLanguage } from '@textstack/shared'
import { getFlagUrl } from '../../data/flags'

/** The reader's native language: the target of translations and explanations. */
export function NativeLanguageChip() {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const { nativeLanguage, setNativeLanguage } = useNativeLanguage()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const nativeLang = getLanguage(nativeLanguage)
  const isCollision = nativeLanguage === language

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  return (
    <div className="home-lang" ref={wrapRef} onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}>
      <button type="button" className="home-lang__trigger" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {!isCollision && nativeLang && (
          <img className="home-lang__flag" src={getFlagUrl(nativeLang.code)} alt="" width="16" height="12" />
        )}
        {isCollision ? t('home.hero.yourLanguage') : (nativeLang?.nativeName ?? nativeLanguage)}
      </button>
      {open && (
        <div className="home-lang__list">
          {POPULAR_LANGUAGES.filter(l => l.code !== language).map(l => (
            <button
              key={l.code}
              type="button"
              aria-pressed={l.code === nativeLanguage}
              className={`home-lang__option${l.code === nativeLanguage ? ' selected' : ''}`}
              onClick={() => { setNativeLanguage(l.code); setOpen(false) }}
            >
              <img src={getFlagUrl(l.code)} alt="" width="20" height="15" />
              <span>{l.nativeName}</span>
              {l.englishName !== l.nativeName && <span className="home-lang__english">{l.englishName}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
