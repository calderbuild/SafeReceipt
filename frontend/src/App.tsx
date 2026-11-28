import { lazy, Suspense, useEffect, useState } from 'react'
import { Routes, Route, Link, NavLink, useLocation, useSearchParams } from 'react-router-dom'
import { Toaster, toast } from 'react-hot-toast'
import { WalletConnect } from './components/WalletConnect'
import { CreateReceiptModal } from './components/CreateReceiptModal'
import { VerifyProofModal } from './components/VerifyProofModal'
import { LanguageToggle } from './components/LanguageToggle'
import { useT } from './lib/i18n'
import { REPO_URL } from './lib/links'
import { Home } from './pages/Home'

// Home is the landing page; the rest load on first visit.
const Fleet = lazy(() => import('./pages/Fleet').then((m) => ({ default: m.Fleet })))
const MyReceipts = lazy(() => import('./pages/MyReceipts').then((m) => ({ default: m.MyReceipts })))
const ReceiptDetail = lazy(() => import('./pages/ReceiptDetail').then((m) => ({ default: m.ReceiptDetail })))
const FleetReceipt = lazy(() => import('./pages/FleetReceipt').then((m) => ({ default: m.FleetReceipt })))
const FleetAgent = lazy(() => import('./pages/FleetAgent').then((m) => ({ default: m.FleetAgent })))
const Start = lazy(() => import('./pages/Start').then((m) => ({ default: m.Start })))

// Receipt mark: a slip with a torn bottom edge
const ReceiptMark = ({ className = 'w-7 h-7' }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M5 2.5h14v17l-2.33-1.5-2.34 1.5L12 18l-2.33 1.5L7.33 18 5 19.5z" fill="var(--color-paper)" />
    <path d="M8 7h8M8 10.5h8M8 14h4.5" stroke="var(--color-paper-ink)" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
)

function GitHubLink({ className = '' }: { className?: string }) {
  return (
    <a
      href={REPO_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="SafeReceipt GitHub"
      className={`shrink-0 items-center justify-center rounded-md text-slate-300 hover:text-white transition-colors ${className}`}
    >
      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path fillRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" clipRule="evenodd" />
      </svg>
    </a>
  )
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `text-xs sm:text-sm whitespace-nowrap px-1.5 sm:px-2.5 py-1.5 rounded-md transition-colors ${isActive ? 'text-white bg-white/[0.06]' : 'text-slate-400 hover:text-white'}`

// Monad Logo (simplified)
const MonadLogo = () => (
  <svg className="w-3.5 h-3.5 text-primary-300" viewBox="0 0 24 24" fill="currentColor">
    <circle cx="12" cy="12" r="10" fill="currentColor" opacity="0.2"/>
    <circle cx="12" cy="12" r="6" fill="currentColor"/>
  </svg>
)

function App() {
  const t = useT()
  // The pill names the chain the wallet flow writes to; the BOT fleet pages are read-only and use no wallet
  const { pathname, hash } = useLocation()
  const onBotFleet = pathname.startsWith('/fleet/bot')
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0)
  }, [hash, pathname])
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false)
  // Other pages open the create modal by linking to /?create=1
  const [params, setParams] = useSearchParams()
  const createOpen = isCreateModalOpen || params.get('create') === '1'
  const closeCreate = () => {
    setIsCreateModalOpen(false)
    if (params.has('create')) setParams({}, { replace: true })
  }

  const handleCreateSuccess = (receiptId: string) => {
    toast.success(t('toast.receiptCreated', { id: receiptId }), {
      duration: 5000,
      style: {
        background: 'var(--color-dark-50)',
        color: 'var(--color-paper)',
        border: '1px solid var(--color-primary-700)',
      },
    })
  }

  return (
    <div className="min-h-screen">
      <a className="skip-link btn-primary" href="#main-content">{t('nav.skip')}</a>
      {/* Toast Container */}
      <Toaster position="top-right" />

      {/* Modals */}
      <CreateReceiptModal
        isOpen={createOpen}
        onClose={closeCreate}
        onSuccess={handleCreateSuccess}
      />
      <VerifyProofModal
        isOpen={isVerifyModalOpen}
        onClose={() => setIsVerifyModalOpen(false)}
      />

      {/* Floating Navbar */}
      <nav className="navbar-float" aria-label={t('nav.main')}>
        <Link to="/" className="flex items-center gap-2.5 shrink-0" aria-label={t('nav.homeAria')}>
          <ReceiptMark />
          {/* Phones show the mark alone so the four nav items fit at 390px */}
          <span className="hidden sm:inline font-display font-semibold text-lg text-white tracking-tight">SafeReceipt</span>
        </Link>

        <div className="flex items-center gap-1 sm:gap-3 min-w-0">
          <NavLink to="/start" className={navLinkClass}><span className="sm:hidden">{t('nav.startShort')}</span><span className="hidden sm:inline">{t('nav.start')}</span></NavLink>
          <NavLink to="/fleet" className={navLinkClass}><span className="sm:hidden">{t('nav.fleetShort')}</span><span className="hidden sm:inline">{t('nav.fleet')}</span></NavLink>
          <NavLink to="/receipts" className={navLinkClass}><span className="sm:hidden">{t('nav.receiptsShort')}</span><span className="hidden sm:inline">{t('nav.receipts')}</span></NavLink>
          {!onBotFleet && (
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-400 border border-white/10 rounded-md" title={t('nav.networkTitle')}>
              <MonadLogo />
              <span>{t('nav.monad')}</span>
            </div>
          )}
          <GitHubLink className="hidden min-[375px]:inline-flex size-8 sm:size-9" />
          <LanguageToggle />
          <WalletConnect className="!py-1.5 !px-2 sm:!px-3" />
        </div>
      </nav>

      {/* Routes */}
      <Suspense fallback={<main id="main-content" tabIndex={-1} className="site-page"><p role="status" className="route-status max-w-6xl mx-auto">{t('nav.loading')}</p></main>}>
      <Routes>
        <Route
          path="/"
          element={
            <Home
              onCreateClick={() => setIsCreateModalOpen(true)}
              onVerifyClick={() => setIsVerifyModalOpen(true)}
            />
          }
        />
        <Route path="/fleet" element={<Fleet />} />
        <Route path="/fleet/receipt/:id" element={<FleetReceipt key={pathname} />} />
        <Route path="/fleet/agent/:id" element={<FleetAgent key={pathname} />} />
        <Route path="/fleet/bot" element={<Fleet key="bot" net="bot" />} />
        <Route path="/fleet/bot/receipt/:id" element={<FleetReceipt key={pathname} net="bot" />} />
        <Route path="/fleet/bot/agent/:id" element={<FleetAgent key={pathname} net="bot" />} />
        <Route path="/start" element={<Start />} />
        <Route path="/receipts" element={<MyReceipts />} />
        <Route path="/receipt/:id" element={<ReceiptDetail key={pathname} />} />
      </Routes>
      </Suspense>

      {/* Footer */}
      <footer className="border-t border-white/5 py-8 px-4">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <Link to="/" className="flex items-center space-x-3 cursor-pointer">
            <ReceiptMark className="w-6 h-6" />
            <span className="font-display font-semibold text-white">SafeReceipt</span>
          </Link>

          <div className="flex items-center space-x-4">
            <GitHubLink className="inline-flex size-9" />
          </div>
        </div>
      </footer>
    </div>
  )
}

export default App
