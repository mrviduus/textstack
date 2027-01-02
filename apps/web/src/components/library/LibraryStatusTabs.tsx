import { useTranslation } from '../../hooks/useTranslation'
import type { LibraryStatus } from '../../hooks/useLibraryStatus'
import { Drop } from '../Drop'

const PRIMARY: LibraryStatus[] = ['reading', 'finished', 'notStarted']

interface Props {
  value: LibraryStatus
  onChange: (next: LibraryStatus) => void
  counts: Record<Exclude<LibraryStatus, 'wantToRead'>, number> & { wantToRead?: number }
  /** The "Want to read" tab needs a session: the list is on the server. */
  showWantToRead?: boolean
}

export function LibraryStatusTabs({ value, onChange, counts, showWantToRead }: Props) {
  const { t } = useTranslation()
  const showFailed = counts.failed > 0

  const renderTab = (key: LibraryStatus, variant: 'primary' | 'secondary' = 'primary') => {
    const active = value === key
    return (
      <button
        key={key}
        type="button"
        role="tab"
        aria-selected={active}
        className={`library-status-tabs__tab library-status-tabs__tab--${variant} ${active ? 'library-status-tabs__tab--active' : ''}`}
        onClick={() => onChange(key)}
      >
        <span className="library-status-tabs__label">{t(`library.status.${key}`)}</span>
        <span className="library-status-tabs__count">{counts[key] ?? 0}</span>
      </button>
    )
  }

  return (
    <div className="library-status-tabs" role="tablist" aria-label={t('library.status.ariaLabel')}><Drop line={0} />
      <div className="library-status-tabs__primary">
        {PRIMARY.map((k) => renderTab(k, 'primary'))}
        {showWantToRead && renderTab('wantToRead', 'primary')}
        {showFailed && renderTab('failed', 'primary')}
      </div>
      <div className="library-status-tabs__secondary">
        {renderTab('all', 'secondary')}
      </div>
    </div>
  )
}
