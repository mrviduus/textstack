import { defineConfig, type Connect, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'
import { buildSync } from 'esbuild'
import { fileURLToPath } from 'url'
import { READER_DIR, READER_FRAME_PATH } from '../../packages/reader/src/framePath.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/**
 * The V2 reader frame (#1219, #1225): a no-store shell, the content-hashed page script and its parts, under /reader/.
 * Both servers answer it with frame.mjs `serveReaderFrame` (the handler prodCsp.check.mjs tests; it fills a
 * fresh nonce per response, as nginx does in production): the dev server from source, `vite preview` from the
 * built dist/reader/ (CI's e2e then runs the bytes nginx ships). A build writes the files there.
 * frame.mjs carries the 3.75 MB page: imported on the first reader request or at the end of a build, never
 * into the app's own chunks (scripts/assert-no-dev-reader.mjs).
 */
const loadFrame = () => import('../../packages/reader/src/frame.mjs')
type FrameModule = Awaited<ReturnType<typeof loadFrame>>
/** `files`: null for the source's; else the build's, read once. */
const serveFrame = (files: ((m: FrameModule) => object) | null): Connect.NextHandleFunction => {
  let built: object | undefined
  return (req, res, next) => {
    if (!req.url?.startsWith(READER_DIR)) return next()
    loadFrame().then((m) => m.serveReaderFrame(req, res, files ? (built ??= files(m)) : undefined) || next()).catch(next)
  }
}
const readerFrame = (): Plugin => ({
  name: 'reader-frame',
  configureServer: (server) => { server.middlewares.use(serveFrame(null)) },
  configurePreviewServer: (server) => {
    const dist = path.resolve(server.config.root, server.config.build.outDir)
    server.middlewares.use(serveFrame((m) => m.readerDistFiles(dist)))
  },
  async generateBundle() {
    const { readerFrameFiles } = await loadFrame()
    const { shell, scripts } = readerFrameFiles()
    this.emitFile({ type: 'asset', fileName: READER_FRAME_PATH.slice(1), source: shell })
    for (const [path, source] of Object.entries(scripts)) this.emitFile({ type: 'asset', fileName: path.slice(1), source })
  },
})

/** The platform the build is for (ADR-035): `@platform-target` resolves to `src/platform/<target>.ts`. */
const target = process.env.VITE_TARGET || 'web'
if (target !== 'web' && target !== 'android') throw new Error(`VITE_TARGET must be web or android, not "${target}"`)

/**
 * The Android shell's page (ADR-035) opens offline and sends no analytics: its index.html loads the interface
 * fonts from the APK (styles/fonts.android.css) and drops gtag, Google Fonts and the structured data.
 */
const androidHtml = (): Plugin => ({
  name: 'android-html',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => {
      const out = html
        .replace(/\s*<link rel="preconnect" href="https:\/\/fonts\.[^>]*>/g, '')
        .replace(/<!-- Interface font \+ Material Icons -->\s*<link href="https:\/\/fonts\.googleapis\.com[^>]*>/, '<link rel="stylesheet" href="/src/styles/fonts.android.css" />')
        .replace(/\s*<!-- Structured Data[^>]*>\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
        .replace(/\s*<!-- Google tag[\s\S]*?<script src="\/gtag-init\.js"><\/script>/, '')
      if (/googleapis|gstatic|googletagmanager|gtag/.test(out)) throw new Error('android index.html still names Google Fonts or gtag')
      return out
    },
  },
})

/**
 * The start scene of the Android app (src/loading/boot.ts): its styles and its script are in the page itself, and the app's own
 * stylesheet comes after them. So the scene shows before the app's files load. The website has no start scene, and its CSP
 * allows no inline script.
 */
const startScene = (): Plugin => ({
  name: 'start-scene',
  transformIndexHtml: {
    order: 'post',
    handler: (html) => {
      const dir = path.resolve(__dirname, 'src/loading')
      const css = buildSync({ entryPoints: [`${dir}/scene.css`], minify: true, write: false }).outputFiles[0].text
      const js = buildSync({ entryPoints: [`${dir}/boot.ts`], bundle: true, minify: true, format: 'iife', target: 'chrome89', write: false }).outputFiles[0].text
      if (/<\/(script|style)/i.test(js + css)) throw new Error('the start scene cannot be inline')
      const root = '<div id="root"></div>'
      if (!html.includes(root)) throw new Error(`index.html has no ${root}: the start scene has no place`)
      const sheets = html.match(/\s*<link rel="stylesheet"[^>]*>/g) ?? []
      const out = sheets.reduce((h, s) => h.replace(s, ''), html)
      return out.replace(root, () => `<style>${css}</style>\n    ${root}\n    <script>${js}</script>${sheets.join('')}`)
    },
  },
})

/** The demo video (public/media) and the sitemaps are for the website: the Android app's bundle, sent as a live update, does not carry them. */
const noSiteFilesInApp = (): Plugin => {
  let outDir = 'dist'
  return {
    name: 'no-site-files-in-app',
    apply: 'build',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir) },
    closeBundle() {
      for (const f of ['media', 'sitemap.xml', 'sitemap-retired.xml']) fs.rmSync(path.join(outDir, f), { recursive: true, force: true })
    },
  }
}

export default defineConfig({
  plugins: [react(), readerFrame(), ...(target === 'android' ? [androidHtml(), startScene(), noSiteFilesInApp()] : [])],
  // When this bundle was built: the Android app's Profile tab shows it (#1756). BUILD_TIME from the environment:
  // the publish step of the live updates (#1762) gives the same time to the bundle and its manifest.
  define: { __BUILD_TIME__: JSON.stringify(process.env.BUILD_TIME || new Date().toISOString()) },
  resolve: {
    alias: {
      // Before the bare name: an alias matches by prefix.
      '@platform-target/reader': path.resolve(__dirname, `src/platform/${target}.reader.ts`),
      '@platform-target': path.resolve(__dirname, `src/platform/${target}.ts`),
      '@textstack/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
      // Before the bare name: an alias matches by prefix. The PDF layout, loaded lazily with pdf.js (Phase 5).
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    // Allow prerender container to access via Docker network name
    allowedHosts: ['web', 'localhost', 'general.localhost'],
    // Proxy API requests to API container (needed for prerender)
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: false,
        rewrite: (path) => path.replace(/^\/api/, ''),
        headers: {
          Host: 'general.localhost',
        },
      },
      // The address of a book link (ADR-042), as nginx maps it.
      '^/b\\?': {
        target: process.env.VITE_API_URL ?? 'http://localhost:8080',
        changeOrigin: false,
        rewrite: (path) => path.replace(/^\/b/, '/shared-book/page'),
      },
      // A regex: a plain '/me' key also caught '/media/…' (the demo videos).
      '^/me(/|$)': {
        target: 'http://localhost:8080',
        changeOrigin: false,
        headers: {
          Host: 'general.localhost',
        },
      },
      '/storage': {
        target: 'http://localhost:8080',
        changeOrigin: false,
        headers: {
          Host: 'general.localhost',
        },
      },
    },
  },
})
