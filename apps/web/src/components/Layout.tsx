import { Suspense } from 'react'
import { Outlet, useMatch } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { AppStarted } from './AppStarted'
import { platform } from '../platform'
import { Footer } from './Footer'
import { Header } from './Header'
import { TabBar } from './TabBar'
import { GlobalDropZone } from './library/GlobalDropZone'

/**
 * The frame of every page except the reader (it has its own bars): header, the page, footer, and the tab bar.
 * The tab bar shows on a phone-width screen (styles/app-shell.css) for a reader with a session, and always in
 * the Android app. The app has no site footer.
 */
export function Layout() {
  const { isAuthenticated } = useAuth()
  // The landing page is dark in both themes, so its header and footer are too.
  const dark = useMatch('/:lang') !== null
  return (
    <>
      <Header dark={dark} />
      <GlobalDropZone />
      {/* A page's chunk loads inside the frame: the header and the tab bar paint at once, and the block is as
          tall as the screen, so the footer does not jump up. */}
      <div className="app-main">
        <Suspense fallback={null}>
          <Outlet />
          {/* After the page's chunk loaded and the page committed: the live update bundle started (#1762). */}
          <AppStarted />
        </Suspense>
      </div>
      {!platform.appShell && <Footer dark={dark} />}
      {(platform.appShell || isAuthenticated) && <TabBar />}
    </>
  )
}
