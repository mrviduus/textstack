import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from '../../hooks/useTranslation'
import { useLanguage } from '../../context/LanguageContext'
import { useNativeLanguage } from '../../context/NativeLanguageContext'
import { useAuth } from '../../context/AuthContext'
import { platform } from '../../platform'
import { uploadErrorMessage } from '../../api/sync'
import { pdfFilePassesSanityCheck } from '../../lib/pdfUploadSanity'
import { ACCEPT_ATTR, isUploadableFile } from '../../lib/uploadFileValidation'
import { POPULAR_LANGUAGES, getLanguage } from '@textstack/shared'
import { getFlagUrl } from '../../data/flags'

export function HeroSection() {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const { isAuthenticated, ensureSession } = useAuth()
  const navigate = useNavigate()
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [langPickerOpen, setLangPickerOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const langTriggerRef = useRef<HTMLDivElement>(null)
  const { nativeLanguage, setNativeLanguage, hasConfirmedLanguage } = useNativeLanguage()
  const nativeLang = getLanguage(nativeLanguage)
  const isCollision = nativeLanguage === language
  const showPulse = !hasConfirmedLanguage || isCollision

  // Close lang picker on outside click
  useEffect(() => {
    if (!langPickerOpen) return
    const handler = (e: MouseEvent) => {
      if (langTriggerRef.current && !langTriggerRef.current.contains(e.target as Node)) {
        setLangPickerOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [langPickerOpen])

  const handleUpload = async (file: File) => {
    if (uploading) return
    setUploadError(null)
    if (!isUploadableFile(file)) {
      setUploadError(t('upload.dropzone.invalid'))
      return
    }
    // Pre-upload sanity check: block a truncated PDF (picked mid-download)
    // before spending the upload (the server never parses it, ADR-033).
    if (!(await pdfFilePassesSanityCheck(file))) {
      setUploadError(t('upload.dropzone.truncatedPdf'))
      return
    }
    setUploadProgress(0)
    setUploading(true)
    try {
      await ensureSession()
      const result = await platform.library.uploadUserBook(file, setUploadProgress)
      navigate(`/${language}/library/my/${result.userBookId}`)
    } catch (err: any) {
      setUploadError(uploadErrorMessage(err, t) ?? (err.message || 'Upload failed'))
    } finally {
      setUploading(false)
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleUpload(file)
    e.target.value = ''
  }

  const showGuestCta = !isAuthenticated

  return (
    <section className="home-hero">
      <div className="home-hero__content">
        <h1 className="home-hero__title">{t('home.hero.title')}</h1>
        <p className="home-hero__subtitle">
          {t('home.hero.subtitleBefore')}{' '}
          <span className="home-hero__lang-trigger-wrap" ref={langTriggerRef}>
            <button
              type="button"
              className={`home-hero__lang-trigger${showPulse ? ' home-hero__lang-trigger--pulse' : ''}`}
              onClick={() => setLangPickerOpen(o => !o)}
            >
              {isCollision ? (
                <>
                  <svg className="home-hero__lang-globe" viewBox="0 0 20 15" fill="none" aria-hidden="true">
                    <circle cx="10" cy="7.5" r="6" stroke="currentColor" strokeWidth="1.2" />
                    <ellipse cx="10" cy="7.5" rx="2.5" ry="6" stroke="currentColor" strokeWidth="1.2" />
                    <path d="M4 7.5h12" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                  </svg>
                  {t('home.hero.yourLanguage')}
                </>
              ) : (
                <>
                  {nativeLang && (
                    <img
                      className="home-hero__lang-flag"
                      src={getFlagUrl(nativeLang.code)}
                      alt=""
                      width="20"
                      height="15"
                    />
                  )}
                  {nativeLang?.nativeName ?? nativeLanguage}
                </>
              )}
            </button>
            {langPickerOpen && (
              <div className="home-hero__lang-popover">
                <ul className="home-hero__lang-list" role="listbox">
                  {POPULAR_LANGUAGES.filter(l => l.code !== language).map(l => (
                    <li
                      key={l.code}
                      role="option"
                      aria-selected={l.code === nativeLanguage}
                      className={`home-hero__lang-option${l.code === nativeLanguage ? ' selected' : ''}`}
                      onClick={() => { setNativeLanguage(l.code); setLangPickerOpen(false) }}
                    >
                      <img src={getFlagUrl(l.code)} alt="" width="20" height="15" />
                      <span>{l.nativeName}</span>
                      {l.englishName !== l.nativeName && (
                        <span className="home-hero__lang-english">{l.englishName}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </span>{' '}
          {t('home.hero.subtitleAfter')}
        </p>
        <p className="home-hero__brand-line">{t('home.hero.brandLine')}</p>

        {showGuestCta && (
          <div className="home-hero__cta-group">
            {uploading ? (
              <span className="home-hero__cta-secondary" style={{ opacity: 0.7 }}>
                <span className="material-icons-outlined" style={{ fontSize: 18, marginRight: 4 }}>hourglass_empty</span>
                {t('guest.uploading')}{uploadProgress > 0 && ` ${Math.floor(uploadProgress)}%`}
              </span>
            ) : (
              <button
                type="button"
                className="home-hero__cta-secondary"
                onClick={() => fileInputRef.current?.click()}
              >
                <span className="material-icons-outlined" style={{ fontSize: 18, marginRight: 4 }}>upload_file</span>
                {t('guest.uploadBook')}
              </button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPT_ATTR}
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            {uploadError && (
              <p style={{ color: '#c62828', fontSize: 13, margin: '4px 0 0' }}>{uploadError}</p>
            )}
          </div>
        )}

      </div>
    </section>
  )
}
