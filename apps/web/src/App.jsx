import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  Download,
  History,
  Link2,
  Mail,
  Menu,
  Moon,
  Music2,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Users,
} from 'lucide-react'
import PlatformDownloadCard from './components/PlatformDownloadCard'
import { PrivacyPolicyPage, TermsOfServicePage } from './components/LegalPages'

function Instagram({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  )
}

function Youtube({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17" />
      <path d="m10 15 5-3-5-3v6Z" />
    </svg>
  )
}

function Facebook({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
    </svg>
  )
}

function Twitter({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 4l11.733 16h4.267l-11.733 -16z" />
      <path d="M4 20l6.768 -6.768m2.46 -2.46l6.772 -6.772" />
    </svg>
  )
}

const API_ENDPOINT = import.meta.env.VITE_MEDIA_API || ''
const ANALYTICS_BASE = API_ENDPOINT
  ? API_ENDPOINT.replace(/\/media\/inspect\/?$/, '/analytics')
  : ''
const IS_LOCAL_HOST =
  import.meta.env.DEV ||
  (typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1'].includes(window.location.hostname))

function readCookie(name) {
  if (typeof document === 'undefined') return ''
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : ''
}

function writeCookie(name, value, maxAgeSeconds = 365 * 24 * 60 * 60) {
  if (typeof document === 'undefined') return
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax`
}

function deleteCookie(name) {
  if (typeof document === 'undefined') return
  document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`
}

function getOrCreateVisitorId() {
  const existing = readCookie('vd_visitor')
  if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
    return existing
  }
  const created =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `vd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
  writeCookie('vd_visitor', created)
  return created
}

const NAV_TABS = [
  { label: 'Home', pageId: 'home' },
  { label: 'Instagram', pageId: 'instagram' },
  { label: 'YouTube', pageId: 'youtube' },
  { label: 'Facebook', pageId: 'facebook' },
  { label: 'TikTok', pageId: 'tiktok' },
  { label: 'X', pageId: 'x' },
  { label: 'Snapchat', pageId: 'snapchat' },
  { label: 'Direct', pageId: 'direct' },
  { label: 'About', pageId: 'about' },
]

const HOME_UNIVERSAL_PLATFORM = {
  id: 'all',
  name: 'VideoDropper',
  desc: 'Paste any public Instagram, YouTube, Facebook, TikTok, X, Snapchat, or direct media URL',
  placeholder: 'Paste any public media URL (Instagram, YouTube, TikTok, X, Facebook...)...',
  icon: Download,
  grad: 'from-violet-600 to-blue-600',
  domains: [],
}

const PLATFORMS = [
  {
    id: 'instagram',
    name: 'Instagram',
    desc: 'Username, Profile, Reels, Posts & Audio',
    tagline: 'Enter a public Instagram @username, profile link, or Reel / Post URL to browse & download.',
    placeholder: 'Paste Instagram URL or public @username (e.g. nasa)...',
    icon: Instagram,
    grad: 'from-pink-500 to-orange-400',
    domains: ['instagram.com', 'instagr.am'],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    desc: 'Channel, Playlist, Videos, Shorts & MP3',
    tagline: 'Enter a public YouTube @channel, playlist, video, or Shorts URL to preview & download.',
    placeholder: 'Paste YouTube Video, Shorts, Playlist or @channel...',
    icon: Youtube,
    grad: 'from-red-500 to-rose-500',
    domains: ['youtube.com', 'youtu.be'],
  },
  {
    id: 'facebook',
    name: 'Facebook',
    desc: 'Videos, Reels & Public Pages',
    tagline: 'Save public Facebook Videos, Watch links, Reels, or view public Page profiles.',
    placeholder: 'Paste Facebook Video URL or page username...',
    icon: Facebook,
    grad: 'from-blue-600 to-sky-500',
    domains: ['facebook.com', 'fb.watch'],
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    desc: 'Profile, Videos & MP3 Audio',
    tagline: 'Enter a public TikTok @username or video URL to view posts & download HD MP4 or MP3.',
    placeholder: 'Paste TikTok URL or @username...',
    icon: Music2,
    grad: 'from-zinc-900 to-zinc-600',
    domains: ['tiktok.com'],
  },
  {
    id: 'x',
    name: 'X / Twitter',
    desc: 'Profile Media, Videos, GIFs & Photos',
    tagline: 'Enter an X @username or tweet link to browse public media posts & download HD MP4.',
    placeholder: 'Paste X / Twitter URL or @username...',
    icon: Twitter,
    grad: 'from-slate-900 to-slate-500',
    domains: ['x.com', 'twitter.com'],
  },
  {
    id: 'snapchat',
    name: 'Snapchat',
    desc: 'Spotlight Videos & Public Profiles',
    tagline: 'Download public Snapchat Spotlight videos or inspect public Snapchat profiles.',
    placeholder: 'Paste Snapchat Spotlight URL or username...',
    icon: Sparkles,
    grad: 'from-amber-400 to-yellow-500',
    domains: ['snapchat.com', 't.snapchat.com'],
  },
  {
    id: 'direct',
    name: 'Direct Link',
    desc: 'Direct MP4, MP3, M4A & Image URLs',
    tagline: 'Stream or convert any direct public .mp4, .mp3, .m4a, or image file URL.',
    placeholder: 'Paste a direct media file URL (.mp4, .mp3, .jpg)...',
    icon: Link2,
    grad: 'from-violet-600 to-indigo-500',
    domains: [],
  },
]

const DIRECT_MEDIA_EXT_REGEX = /\.(mp4|mov|webm|mkv|mp3|m4a|aac|ogg|wav|jpe?g|png|webp|gif)$/i

const FAQS = [
  {
    q: 'Is VideoDropper free?',
    a: 'The frontend is free to use. Authorized sources and APIs may have their own terms and limits.',
  },
  {
    q: 'What quality can I download?',
    a: 'Only the quality that the authorized source provides, plus optional lower data-saver tiers.',
  },
  {
    q: 'Why does some URL show unsupported?',
    a: 'The content may be private, deleted, age-gated, a profile page instead of a single post, or restricted.',
  },
  {
    q: 'Do you store my links?',
    a: 'Recent links are stored only in this browser through LocalStorage.',
  },
  {
    q: 'Can I download private content?',
    a: 'No. Private, protected and restricted content must not be bypassed.',
  },
]

function detectPlatform(value) {
  try {
    const parsed = new URL(value.trim())
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null
    }

    const hostname = parsed.hostname.replace(/^www\./, '').toLowerCase()

    const matched = PLATFORMS.find((platform) =>
      platform.domains.some(
        (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
      ),
    )
    if (matched) return matched

    if (DIRECT_MEDIA_EXT_REGEX.test(parsed.pathname || '')) {
      return PLATFORMS.find((p) => p.id === 'direct') || null
    }

    return null
  } catch {
    return null
  }
}

const PAGE_PATH_ALIASES = {
  '': 'home',
  '/': 'home',
  home: 'home',
  instagram: 'instagram',
  youtube: 'youtube',
  facebook: 'facebook',
  tiktok: 'tiktok',
  x: 'x',
  snapchat: 'snapchat',
  direct: 'direct',
  about: 'about',
  privacy: 'privacy',
  'privacy-policy': 'privacy',
  terms: 'terms',
  'terms-of-service': 'terms',
}

function getInitialPageFromLocation() {
  if (typeof window === 'undefined') return 'home'
  const pathKey = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase()
  if (pathKey && PAGE_PATH_ALIASES[pathKey]) {
    return PAGE_PATH_ALIASES[pathKey]
  }
  const hashKey = window.location.hash.replace(/^#\/?/, '').toLowerCase()
  return PAGE_PATH_ALIASES[hashKey] || 'home'
}

export default function App() {
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('vd-theme') === 'dark'
    } catch {
      return false
    }
  })
  const [mobileOpen, setMobileOpen] = useState(false)
  const [activePage, setActivePage] = useState(getInitialPageFromLocation)
  const [prefillRequest, setPrefillRequest] = useState(null)
  const [toast, setToast] = useState(null)
  const [history, setHistory] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('vd-history') || '[]')
      return Array.isArray(saved) ? saved : []
    } catch {
      return []
    }
  })
  const [openFaq, setOpenFaq] = useState(0)
  const [showTop, setShowTop] = useState(false)
  const [visitorStats, setVisitorStats] = useState(null)
  const [showCookieNotice, setShowCookieNotice] = useState(() => !readCookie('vd_cookie_consent'))

  const inputRefs = useRef({})

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    try {
      localStorage.setItem('vd-theme', dark ? 'dark' : 'light')
    } catch {
      // Ignore storage errors when blocked
    }
  }, [dark])

  useEffect(() => {
    try {
      localStorage.setItem('vd-history', JSON.stringify(history))
    } catch {
      // Ignore storage errors when blocked
    }
  }, [history])

  useEffect(() => {
    const syncLocation = () => {
      setActivePage(getInitialPageFromLocation())
    }
    window.addEventListener('popstate', syncLocation)
    window.addEventListener('hashchange', syncLocation)
    return () => {
      window.removeEventListener('popstate', syncLocation)
      window.removeEventListener('hashchange', syncLocation)
    }
  }, [])

  useEffect(() => {
    const handleScroll = () => setShowTop(window.scrollY > 600)
    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  useEffect(() => {
    if (!toast) return
    const timeout = setTimeout(() => setToast(null), 3200)
    return () => clearTimeout(timeout)
  }, [toast])

  useEffect(() => {
    if (!ANALYTICS_BASE) return

    const consent = readCookie('vd_cookie_consent')
    const controller = new AbortController()

    const syncVisitorStats = async () => {
      try {
        const alreadySent = sessionStorage.getItem('vd_visit_sent') === '1'
        if (consent !== 'declined' && !alreadySent) {
          const visitorId = getOrCreateVisitorId()
          const res = await fetch(`${ANALYTICS_BASE}/visit`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ visitorId }),
            signal: controller.signal,
          })
          const data = await res.json().catch(() => null)
          if (res.ok && data) {
            sessionStorage.setItem('vd_visit_sent', '1')
            if (IS_LOCAL_HOST) setVisitorStats(data)
            return
          }
        }

        if (!IS_LOCAL_HOST) return

        const statsRes = await fetch(`${ANALYTICS_BASE}/stats`, {
          signal: controller.signal,
        })
        const statsData = await statsRes.json().catch(() => null)
        if (statsRes.ok && statsData) {
          setVisitorStats(statsData)
        }
      } catch {
        // Ignore background analytics errors
      }
    }

    syncVisitorStats()
    return () => controller.abort()
  }, [])

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type })
  }, [])

  const registerInputRef = useCallback((platformId, el) => {
    if (el) {
      inputRefs.current[platformId] = el
    } else {
      delete inputRefs.current[platformId]
    }
  }, [])

  const handleHistoryAdd = useCallback((entry) => {
    setHistory((previous) =>
      [entry, ...previous.filter((item) => item.url !== entry.url)].slice(0, 10),
    )
  }, [])

  const copyText = useCallback(
    async (text) => {
      try {
        await navigator.clipboard.writeText(text)
        showToast('Copied to clipboard')
      } catch {
        showToast('Unable to copy text', 'error')
      }
    },
    [showToast],
  )

  const openPage = useCallback((pageId, prefillUrl = '') => {
    const targetPage = pageId || 'home'
    setMobileOpen(false)
    setActivePage(targetPage)

    if (typeof window !== 'undefined') {
      const nextPath = targetPage === 'home' ? '/' : `/${targetPage}`
      if (window.location.pathname !== nextPath || window.location.hash) {
        window.history.pushState(null, '', nextPath)
      }
    }

    if (prefillUrl) {
      setPrefillRequest({ platformId: targetPage, url: prefillUrl, seq: Date.now() })
    }

    if (targetPage === 'privacy' || targetPage === 'terms') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    if (targetPage === 'about') {
      requestAnimationFrame(() => {
        document.getElementById('about')?.scrollIntoView({ behavior: 'smooth' })
      })
      return
    }

    window.scrollTo({ top: 0, behavior: 'smooth' })
    const focusKey = targetPage === 'home' ? 'all' : targetPage
    setTimeout(() => {
      inputRefs.current[focusKey]?.focus({ preventScroll: true })
    }, 120)
  }, [])

  const selectedPlatform = PLATFORMS.find((p) => p.id === activePage) || null
  const isLegalPage = activePage === 'privacy' || activePage === 'terms'
  const isHomeOrAbout = activePage === 'home' || activePage === 'about'

  useEffect(() => {
    const canonicalPath =
      activePage === 'home' || activePage === 'about' ? '/' : `/${activePage}`
    const canonicalEl = document.querySelector('link[rel="canonical"]')
    if (canonicalEl) {
      canonicalEl.setAttribute('href', `https://videodropper-ak.vercel.app${canonicalPath}`)
    }

    if (activePage === 'privacy') {
      document.title = 'Privacy Policy - VideoDropper'
      return
    }
    if (activePage === 'terms') {
      document.title = 'Terms of Service - VideoDropper'
      return
    }
    document.title = selectedPlatform
      ? `${selectedPlatform.name} Downloader - VideoDropper`
      : 'VideoDropper - Free Instagram Reel, YouTube Shorts & Social Media Downloader'
  }, [activePage, selectedPlatform])

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#fbfbff] text-slate-900 transition-colors dark:bg-[#0a0a14] dark:text-white">
      <div className="pointer-events-none fixed inset-0">
        <div className="absolute left-1/2 top-[-8rem] h-96 w-96 -translate-x-1/2 rounded-full bg-violet-400/20 blur-3xl" />
        <div className="absolute left-[-10rem] top-96 h-80 w-80 rounded-full bg-blue-400/15 blur-3xl" />
        <div className="absolute right-[-10rem] top-96 h-80 w-80 rounded-full bg-fuchsia-400/15 blur-3xl" />
      </div>

      <header className="sticky top-0 z-50 border-b border-slate-100 bg-white/85 backdrop-blur-xl dark:border-white/10 dark:bg-[#0a0a14]/85">
        <nav className="mx-auto flex h-20 max-w-7xl items-center justify-between px-4 sm:px-6">
          <a
            href="#home"
            onClick={(event) => {
              event.preventDefault()
              openPage('home')
            }}
            className="flex items-center gap-2.5"
          >
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-violet-600 via-purple-600 to-blue-500 text-white shadow-lg shadow-violet-500/30">
              <Download size={20} />
            </span>
            <span className="text-xl font-extrabold tracking-tight">
              Video<span className="text-violet-600">Dropper</span>
            </span>
          </a>

          <div className="hidden items-center gap-1 rounded-full bg-slate-100/80 p-1 lg:flex dark:bg-white/5">
            {NAV_TABS.map((tab) => {
              const isActive = activePage === tab.pageId
              return (
                <button
                  type="button"
                  key={tab.label}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => openPage(tab.pageId)}
                  className={`rounded-full px-3.5 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-violet-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDark((value) => !value)}
              aria-label="Toggle theme"
              className="grid h-10 w-10 place-items-center rounded-full border border-slate-200 transition hover:scale-105 dark:border-white/10"
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen((value) => !value)}
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
              className="grid h-10 w-10 place-items-center rounded-full border border-slate-200 lg:hidden dark:border-white/10"
            >
              <Menu size={18} />
            </button>
          </div>
        </nav>

        {mobileOpen && (
          <div className="flex flex-wrap gap-2 px-4 pb-4 lg:hidden">
            {NAV_TABS.map((tab) => {
              const isActive = activePage === tab.pageId
              return (
                <button
                  type="button"
                  key={tab.label}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => openPage(tab.pageId)}
                  className={`rounded-full px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-violet-600 text-white'
                      : 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>
        )}
      </header>

      <main className="relative mx-auto max-w-7xl px-4 sm:px-6">
        {activePage === 'privacy' ? (
          <PrivacyPolicyPage onBack={() => openPage('home')} />
        ) : activePage === 'terms' ? (
          <TermsOfServicePage onBack={() => openPage('home')} />
        ) : selectedPlatform ? (
          <section className="mx-auto max-w-3xl pb-12 pt-10 sm:pt-14">
            <button
              type="button"
              onClick={() => openPage('home')}
              className="mb-6 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 transition hover:text-slate-900 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:text-white"
            >
              <ArrowLeft size={14} />
              Back to Home
            </button>

            <div className="text-center">
              <div
                className={`mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br ${selectedPlatform.grad} text-white shadow-lg`}
              >
                <selectedPlatform.icon size={26} />
              </div>

              <h1 className="mt-4 text-3xl font-black tracking-tight sm:text-5xl">
                {selectedPlatform.name}{' '}
                <span className="bg-gradient-to-r from-violet-600 via-purple-600 to-blue-500 bg-clip-text text-transparent">
                  Downloader
                </span>
              </h1>

              <p className="mx-auto mt-3 max-w-xl text-sm text-slate-500 sm:text-base dark:text-slate-400">
                {selectedPlatform.tagline}
              </p>
            </div>

            <div className="mt-8">
              <PlatformDownloadCard
                key={selectedPlatform.id}
                platform={selectedPlatform}
                apiEndpoint={API_ENDPOINT}
                detectPlatform={detectPlatform}
                isHighlighted={false}
                prefillRequest={prefillRequest}
                registerInputRef={registerInputRef}
                onJumpToPlatform={openPage}
                onHistoryAdd={handleHistoryAdd}
                onCopy={copyText}
                showToast={showToast}
              />
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
              {PLATFORMS.filter((item) => item.id !== selectedPlatform.id).map((item) => {
                const OtherIcon = item.icon
                return (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => openPage(item.id)}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:-translate-y-0.5 hover:shadow dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
                  >
                    <OtherIcon size={14} />
                    {item.name}
                  </button>
                )
              })}
            </div>
          </section>
        ) : (
          <>
            <section className="pb-10 pt-12 text-center sm:pt-16">
              <div className="inline-flex items-center gap-2 rounded-full border border-violet-100 bg-white px-4 py-1.5 text-xs font-semibold text-violet-700 shadow-sm dark:border-white/10 dark:bg-white/5 dark:text-violet-300">
                <Sparkles size={14} />
                Trusted Public Media Downloader
              </div>

              <h1 className="mt-5 text-4xl font-black leading-[1.08] tracking-tight sm:text-6xl">
                Download Your Favorite
                <br />
                <span className="bg-gradient-to-r from-violet-600 via-purple-600 to-blue-500 bg-clip-text text-transparent">
                  Media in Seconds
                </span>
              </h1>

              <p className="mx-auto mt-4 max-w-2xl text-base text-slate-500 sm:text-lg dark:text-slate-400">
                Paste any link below, or select a dedicated platform from the navigation bar.
              </p>

              <div className="mx-auto mt-8 max-w-3xl text-left">
                <PlatformDownloadCard
                  key="all"
                  platform={HOME_UNIVERSAL_PLATFORM}
                  apiEndpoint={API_ENDPOINT}
                  detectPlatform={detectPlatform}
                  isHighlighted={false}
                  prefillRequest={prefillRequest}
                  registerInputRef={registerInputRef}
                  onJumpToPlatform={openPage}
                  onHistoryAdd={handleHistoryAdd}
                  onCopy={copyText}
                  showToast={showToast}
                />
              </div>
            </section>

            <section className="py-8">
              <h2 className="text-center text-2xl font-extrabold sm:text-3xl">
                Choose a Platform Page
              </h2>

              <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                {PLATFORMS.map((item) => {
                  const PlatformIcon = item.icon
                  return (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => openPage(item.id)}
                      className="rounded-3xl border border-slate-200 bg-white p-5 text-left transition hover:-translate-y-1 hover:shadow-lg dark:border-white/10 dark:bg-white/[0.05]"
                    >
                      <div
                        className={`grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br ${item.grad} text-white`}
                      >
                        <PlatformIcon size={20} />
                      </div>
                      <p className="mt-3 font-bold">{item.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {item.desc}
                      </p>
                    </button>
                  )
                })}
              </div>
            </section>

            <section id="about" className="mx-auto grid max-w-5xl gap-6 py-8 md:grid-cols-2">
              <div className="rounded-3xl bg-gradient-to-br from-violet-600 to-blue-600 p-6 text-white sm:p-8">
                <h2 className="text-2xl font-extrabold">How it works</h2>

                <ol className="mt-6 space-y-5">
                  {[
                    'Select your platform tab or paste any public link',
                    'Preview media inline or pick your quality',
                    'Download MP4, MP3 audio, or image in seconds',
                  ].map((step, index) => (
                    <li key={step} className="flex gap-4">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/20 font-bold">
                        {index + 1}
                      </span>
                      <span className="pt-1.5 font-medium">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="rounded-3xl border border-slate-200 p-6 sm:p-8 dark:border-white/10 dark:bg-white/[0.05]">
                <h2 className="text-2xl font-extrabold">Why use VideoDropper?</h2>
                <ul className="mt-5 space-y-3 text-sm">
                  {[
                    'Dedicated page per social platform',
                    'Inline video preview before download',
                    'Max to data-saver video qualities',
                    'MP3 audio & thumbnail extraction',
                    'Browser-only recent history',
                    'Public-content focused, no DRM bypass',
                  ].map((item) => (
                    <li key={item} className="flex gap-2">
                      <ShieldCheck size={18} className="shrink-0 text-emerald-500" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          </>
        )}

        {!isLegalPage && isHomeOrAbout && (
          <>
            <section className="mx-auto max-w-5xl py-6">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-xl font-extrabold">
                  <History size={20} />
                  Recent Links
                </h2>

                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHistory([])}
                    className="flex items-center gap-1 text-sm font-semibold text-red-500"
                  >
                    <Trash2 size={15} />
                    Clear history
                  </button>
                )}
              </div>

              {history.length === 0 ? (
                <p className="mt-3 rounded-2xl border border-slate-200 p-5 text-sm text-slate-500 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-400">
                  No history yet.
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-3.5 dark:border-white/10 dark:bg-white/[0.05]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">
                          {item.title} • {item.platform}
                        </p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {item.url} • {item.time}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const targetId = item.platformId || detectPlatform(item.url)?.id || 'home'
                          openPage(targetId, item.url)
                        }}
                        className="shrink-0 rounded-full bg-violet-100 px-3 py-2 text-xs font-bold text-violet-700 dark:bg-violet-500/20 dark:text-violet-300"
                      >
                        Reuse
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="mx-auto max-w-4xl py-10">
              <h2 className="text-center text-2xl font-extrabold sm:text-3xl">
                Frequently Asked Questions
              </h2>

              <div className="mt-6 space-y-3">
                {FAQS.map((faq, index) => (
                  <div
                    key={faq.q}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.05]"
                  >
                    <button
                      type="button"
                      aria-expanded={openFaq === index}
                      onClick={() => setOpenFaq(openFaq === index ? -1 : index)}
                      className="flex w-full items-center justify-between p-5 text-left font-semibold"
                    >
                      {faq.q}
                      <ChevronDown
                        size={18}
                        className={`transition ${openFaq === index ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {openFaq === index && (
                      <p className="px-5 pb-5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                        {faq.a}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="mt-8 border-t border-slate-200 bg-white dark:border-white/10 dark:bg-black/20">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-violet-600 via-purple-600 to-blue-500 text-white shadow-md shadow-violet-500/25">
                <Download size={17} />
              </span>
              <span className="text-lg font-extrabold tracking-tight">
                Video<span className="text-violet-600">Dropper</span>
              </span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              Fast, clean media downloader with dedicated platform pages. Only public content authorized by the source and rights holder.
            </p>
            {IS_LOCAL_HOST && visitorStats && (
              <div className="mt-4 inline-flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200">
                <span className="inline-flex items-center gap-1.5 text-violet-600 dark:text-violet-400">
                  <Users size={14} />
                  {visitorStats.uniqueVisitors} Unique Users
                </span>
                <span className="text-slate-300 dark:text-white/20">•</span>
                <span>{visitorStats.totalVisits} Visits</span>
                <span className="text-slate-300 dark:text-white/20">•</span>
                <span>{visitorStats.todayVisitors} Today</span>
              </div>
            )}
          </div>

          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">
              Platforms
            </h3>
            <ul className="mt-3 grid grid-cols-2 gap-2 text-sm text-slate-500 dark:text-slate-400">
              {PLATFORMS.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => openPage(item.id)}
                    className="transition hover:text-violet-600 dark:hover:text-violet-400"
                  >
                    {item.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">
              Contact for Sources &amp; API
            </h3>
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
              Contact for sources, API, custom integrations, and support:
            </p>
            <div className="mt-4 flex flex-wrap gap-4 text-sm font-medium text-slate-600 dark:text-slate-300">
              <a
                href="mailto:arunkahar09@gmail.com"
                className="inline-flex items-center gap-2 font-semibold text-violet-600 hover:underline dark:text-violet-400"
              >
                <Mail size={16} />
                arunkahar09@gmail.com
              </a>
            </div>
            <div className="mt-4 flex flex-wrap gap-4 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <a
                href="/privacy"
                onClick={(event) => {
                  event.preventDefault()
                  openPage('privacy')
                }}
                className="transition hover:text-violet-600 dark:hover:text-violet-400"
              >
                Privacy Policy
              </a>
              <a
                href="/terms"
                onClick={(event) => {
                  event.preventDefault()
                  openPage('terms')
                }}
                className="transition hover:text-violet-600 dark:hover:text-violet-400"
              >
                Terms of Service
              </a>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-200 py-4 text-center text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
          © 2026 VideoDropper • Developed by Arun Kahar (AK-Kahar ji) •{' '}
          <a
            href="/privacy"
            onClick={(event) => {
              event.preventDefault()
              openPage('privacy')
            }}
            className="hover:underline"
          >
            Privacy
          </a>{' '}
          •{' '}
          <a
            href="/terms"
            onClick={(event) => {
              event.preventDefault()
              openPage('terms')
            }}
            className="hover:underline"
          >
            Terms
          </a>
        </div>
      </footer>

      {showTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Back to top"
          className="fixed bottom-5 right-5 z-50 grid h-11 w-11 place-items-center rounded-full bg-slate-900 text-white shadow-xl dark:bg-white dark:text-slate-900"
        >
          <ArrowUp size={18} />
        </button>
      )}

      {showCookieNotice && (
        <div className="fixed bottom-5 left-5 z-50 max-w-sm rounded-2xl border border-slate-200 bg-white/95 p-4 text-left shadow-2xl backdrop-blur-xl dark:border-white/15 dark:bg-slate-900/95">
          <p className="text-xs font-medium leading-relaxed text-slate-600 dark:text-slate-300">
            VideoDropper uses a lightweight first-party cookie to count unique visitors.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                writeCookie('vd_cookie_consent', 'accepted')
                getOrCreateVisitorId()
                setShowCookieNotice(false)
              }}
              className="rounded-xl bg-violet-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-violet-700"
            >
              Accept
            </button>
            <button
              type="button"
              onClick={() => {
                writeCookie('vd_cookie_consent', 'declined')
                deleteCookie('vd_visitor')
                setShowCookieNotice(false)
              }}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/10"
            >
              Opt out
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold shadow-xl ${
            toast.type === 'error'
              ? 'bg-red-600 text-white'
              : 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
          }`}
        >
          {toast.type === 'error' ? <AlertCircle size={16} /> : <Check size={16} />}
          {toast.message}
        </div>
      )}
    </div>
  )
}
