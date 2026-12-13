import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAdminAuth } from '../context/AdminAuthContext'
import { getStats, type AdminStats } from '../api/stats'

const day = (iso: string, timeZone?: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone })
// A cohort week starts at UTC midnight on Monday: shown in UTC, else Canada sees Sunday.
const week = (iso: string) => day(iso, 'UTC')

function Tile({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="stats__tile">
      <div className="stats__value">{value}</div>
      <div className="stats__label">{label}</div>
      {hint && <div className="stats__hint">{hint}</div>}
    </div>
  )
}

/** The owner's numbers for marketing: totals from `GET /admin/stats`. */
export function HomePage() {
  const navigate = useNavigate()
  const { user, logout } = useAdminAuth()
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getStats().then(setStats, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  const a = stats?.accounts
  return (
    <main className="stats">
      <header className="stats__header">
        <h1>TextStack</h1>
        <span>{user?.email}</span>
        <button onClick={handleLogout} className="home__logout">Logout</button>
      </header>

      {error && <p className="login-error">Stats not loaded: {error}</p>}
      {!stats && !error && <p>Loading…</p>}

      {stats && a && (
        <>
          <section>
            <h2>Accounts</h2>
            <div className="stats__tiles">
              <Tile label="Accounts" value={a.accounts} />
              <Tile label="Guests" value={a.guests} />
              <Tile label="New, 7 days" value={a.new7Days} />
              <Tile label="New, 30 days" value={a.new30Days} />
              <Tile label="Activated, 30 days" value={`${a.activated30Days} of ${a.new30Days}`} hint="10+ minutes read in the first 7 days" />
            </div>
          </section>

          <section>
            <h2>Reading</h2>
            <div className="stats__tiles">
              <Tile label="Readers, 7 days" value={stats.reading.readers7Days} hint="guests too" />
              <Tile label="Readers, 30 days" value={stats.reading.readers30Days} />
              <Tile label="Minutes read, 7 days" value={stats.reading.minutes7Days} />
            </div>
          </section>

          <section>
            <h2>Features, 30 days</h2>
            <div className="stats__tiles">
              <Tile label="Saved words" value={stats.reach.savedWords} hint="readers" />
              <Tile label="Highlights" value={stats.reach.highlights} hint="readers" />
              <Tile label="Shared a chapter" value={stats.reach.sharedChapters} hint="readers" />
              <Tile label="New friends" value={stats.reach.newFriends} hint="readers" />
            </div>
          </section>

          <section>
            <h2>Week-2 retention</h2>
            <table className="stats__table">
              <thead><tr><th>Week of sign-up</th><th>Accounts</th><th>Read again on days 8–14</th></tr></thead>
              <tbody>
                {stats.retention.map((w) => (
                  <tr key={w.week}><td>{week(w.week)}</td><td>{w.accounts}</td><td>{w.readInWeek2}</td></tr>
                ))}
                {stats.retention.length === 0 && <tr><td colSpan={3}>No full week yet.</td></tr>}
              </tbody>
            </table>
          </section>

          <section>
            <h2>Most wanted books</h2>
            <table className="stats__table">
              <thead><tr><th>Book</th><th>Author</th><th>Readers</th></tr></thead>
              <tbody>
                {stats.topWanted.map((b) => (
                  <tr key={b.workKey}><td>{b.title ?? b.workKey}</td><td>{b.author ?? '—'}</td><td>{b.readers}</td></tr>
                ))}
                {stats.topWanted.length === 0 && <tr><td colSpan={3}>Nobody wants a book yet.</td></tr>}
              </tbody>
            </table>
          </section>

          <section>
            <h2>Recent sign-ups</h2>
            <table className="stats__table">
              <thead><tr><th>Date</th><th>Method</th><th>Activated</th></tr></thead>
              <tbody>
                {stats.recentSignups.map((s, i) => (
                  <tr key={i}><td>{day(s.at)}</td><td>{s.method}</td><td>{s.activated ? 'yes' : 'no'}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </main>
  )
}
