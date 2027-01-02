import { useState } from 'react'
import { MCP_ENDPOINT } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { LocalizedLink } from '../LocalizedLink'
import { Sheet } from '../Sheet'

/** Nothing connected: the one-step instructions from the connect page, a Copy button and a link there. */
export function ConnectAssistantDialog({ onClose, className }: { onClose: () => void; className?: string }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(MCP_ENDPOINT)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* clipboard unavailable — the URL is selectable */ }
  }

  return (
    <Sheet open onClose={onClose} title={t('chapterReview.connect.title')} className={className}>
      <p className="review-connect__lead">{t('chapterReview.connect.lead')}</p>
      <div className="review-connect__url">
        <code>{MCP_ENDPOINT}</code>
        <button type="button" className="assistant-btn assistant-btn--primary press-main" onClick={copy}>
          {copied ? t('chapterReview.connect.copied') : t('chapterReview.connect.copy')}
        </button>
      </div>
      <ul className="review-connect__steps">
        <li><strong>{t('connect.oneStep.claudeLabel')}:</strong> {t('connect.oneStep.claudeHow')}</li>
        <li><strong>{t('connect.oneStep.chatgptLabel')}:</strong> {t('connect.oneStep.chatgptHow')}</li>
      </ul>
      <LocalizedLink to="/mcp" className="assistant-btn" onClick={onClose}>
        {t('chapterReview.connect.more')}
      </LocalizedLink>
    </Sheet>
  )
}
