import { useState, useRef } from 'react'
import { useOnline } from '../../hooks/useOnline'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from '../../hooks/useTranslation'
import { useLanguage } from '../../context/LanguageContext'
import { useAuth } from '../../context/AuthContext'
import { platform } from '../../platform'
import { uploadErrorMessage } from '../../api/sync'
import { pdfFilePassesSanityCheck } from '../../lib/pdfUploadSanity'
import { ACCEPT_ATTR, isUploadableFile } from '../../lib/uploadFileValidation'
import { LocalizedLink } from '../LocalizedLink'

/** A page of the reading screen, drawn in HTML: a highlight, a tapped word and a note from the assistant. */
function PageSpecimen() {
  const { t } = useTranslation()
  return (
    <figure className="home-spec" aria-label={t('home.page.label')}>
      <div className="home-spec__page">
        <p className="home-spec__chapter">{t('home.page.chapter')}</p>
        <p className="home-spec__text">
          <mark className="home-spec__mark">
            {t('home.page.lead1')}{' '}
            <span className="home-spec__word">
              {t('home.page.word')}
              <span className="home-spec__popup" role="note">
                <strong>{t('home.page.word')}</strong>
                {t('home.page.popup')}
              </span>
            </span>
            {t('home.page.lead2')}
          </mark>{' '}
          {t('home.page.rest')}
        </p>
        <div className="home-spec__progress" aria-hidden="true"><span /></div>
        <p className="home-spec__meta">{t('home.page.progress')}</p>
      </div>
      <p className="home-spec__chat">
        <span className="home-spec__who">{t('home.page.assistant')}</span>
        {t('home.page.chat')}
      </p>
    </figure>
  )
}

/**
 * The app video: it plays muted in a loop. The drawn page takes its place offline, with reduced motion,
 * with Data Saver, or when the video fails to load.
 */
function HeroVideo() {
  const { t } = useTranslation()
  const online = useOnline()
  const [failed, setFailed] = useState(false)
  const [still] = useState(() => {
    const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
    return Boolean(saveData || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  })
  if (!online || still || failed) return <PageSpecimen />
  return (
    <video
      className="home-hero__video"
      src="/media/app-demo.mp4"
      poster="/media/app-demo-poster.jpg"
      autoPlay
      muted
      loop
      playsInline
      aria-label={t('home.page.video')}
      onError={() => setFailed(true)}
    />
  )
}

export function HeroSection() {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const { isAuthenticated, ensureSession } = useAuth()
  const navigate = useNavigate()
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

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

  return (
    <section className="home-hero" aria-labelledby="home-hero-title">
      <div className="home-hero__copy">
        <h1 className="home-hero__title" id="home-hero-title">
          {t('home.hero.title').split(' ').map((word, i) => (
            <span key={i} className="home-hero__word">{word} </span>
          ))}
        </h1>
        <p className="home-hero__subline">{t('home.hero.subline')}</p>

        <div className="home-hero__actions">
          {isAuthenticated ? (
            <LocalizedLink to="/library" className="home-hero__primary">{t('home.hero.openLibrary')}</LocalizedLink>
          ) : (
            <>
              <button
                type="button"
                className="home-hero__primary"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading
                  ? `${t('guest.uploading')}${uploadProgress > 0 ? ` ${Math.floor(uploadProgress)}%` : ''}`
                  : t('home.hero.addBook')}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPT_ATTR}
                hidden
                onChange={handleFileChange}
              />
              <LocalizedLink to="/mcp" className="home-hero__link">{t('home.hero.connect')}</LocalizedLink>
            </>
          )}
        </div>
        {uploadError && <p className="home-hero__error" role="alert">{uploadError}</p>}
      </div>

      <HeroVideo />
    </section>
  )
}
