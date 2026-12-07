import { useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from '../../hooks/useTranslation'
import { useLanguage } from '../../context/LanguageContext'
import { useAuth } from '../../context/AuthContext'
import { platform } from '../../platform'
import { uploadErrorMessage } from '../../api/sync'
import { pdfFilePassesSanityCheck } from '../../lib/pdfUploadSanity'
import { ACCEPT_ATTR, isUploadableFile } from '../../lib/uploadFileValidation'
import { LocalizedLink } from '../LocalizedLink'

/** The app icon of favicon.svg: a cream square with a dark "T". */
function AppIcon() {
  return (
    <svg className="home-hero__icon" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#F3EEE7" />
      <path d="M8 9h16v4H18v12h-4V13H8V9z" fill="#191919" />
    </svg>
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
      <div className="home-hero__plate">
        <AppIcon />
        <h1 className="home-hero__title" id="home-hero-title">
          {t('home.hero.title').split(' ').map((word, i) => (
            <span key={i} className="home-hero__word">{word} </span>
          ))}
        </h1>
        <p className="home-hero__subline">{t('home.hero.subline')}</p>
        <p className="home-hero__domain">{t('home.hero.domain')}</p>
      </div>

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
    </section>
  )
}
