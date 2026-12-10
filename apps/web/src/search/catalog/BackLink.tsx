import { useNavigate } from 'react-router-dom'
import { useTranslation } from '../../hooks/useTranslation'
import { LocalizedLink } from '../../components/LocalizedLink'

/** Back to the search results or the "Want to read" tab. A card opened from a link goes to the library. */
export function BackLink() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  // React Router keeps the index of the entry in history.state. Index 0: the card is the first page of this tab
  // (also after a redirect with replace), so there is no page to go back to.
  const hasPrevious = (window.history.state?.idx ?? 0) > 0
  return (
    <LocalizedLink
      to="/library"
      className="catalog-work__back"
      onClick={(e) => { if (hasPrevious) { e.preventDefault(); navigate(-1) } }}
    >
      <span className="material-icons-outlined" aria-hidden="true">arrow_back</span>
      {t('catalog.back')}
    </LocalizedLink>
  )
}
