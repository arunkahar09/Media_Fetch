import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Download,
  Link2,
  Clipboard,
  X,
  Check,
  Sun,
  Moon,
  Menu,
  Music2,
  History,
  Trash2,
  
  Copy,
  ShieldCheck,
  ChevronDown,
  ArrowUp,
  Sparkles,
  Play,
  AlertCircle,
  Loader2,
} from 'lucide-react'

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

const NAV_TABS = [
  'Home',
  'Instagram',
  'YouTube',
  'Facebook',
  'TikTok',
  'X',
  'Snapchat',
  'About',
]

const PLATFORMS = [
  {
    id: 'instagram',
    name: 'Instagram',
    desc: 'Reels, Photos, Stories',
    icon: Instagram,
    grad: 'from-pink-500 to-orange-400',
    domains: ['instagram.com', 'instagr.am'],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    desc: 'Videos, Shorts, Audio',
    icon: Youtube,
    grad: 'from-red-500 to-rose-500',
    domains: ['youtube.com', 'youtu.be'],
  },
  {
    id: 'facebook',
    name: 'Facebook',
    desc: 'Videos & Reels',
    icon: Facebook,
    grad: 'from-blue-600 to-sky-500',
    domains: ['facebook.com', 'fb.watch'],
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    desc: 'Videos',
    icon: Music2,
    grad: 'from-zinc-900 to-zinc-600',
    domains: ['tiktok.com'],
  },
  {
    id: 'x',
    name: 'X / Twitter',
    desc: 'Videos & GIFs',
    icon: Twitter,
    grad: 'from-slate-900 to-slate-500',
    domains: ['x.com', 'twitter.com'],
  },
  {
    id: 'snapchat',
    name: 'Snapchat',
    desc: 'Spotlight & Stories',
    icon: Sparkles,
    grad: 'from-amber-400 to-yellow-500',
    domains: ['snapchat.com', 't.snapchat.com'],
  },
]

const DIRECT_MEDIA_EXT_REGEX = /\.(mp4|mov|webm|mkv|mp3|m4a|aac|ogg|wav|jpe?g|png|webp|gif)$/i

const PLATFORM_TAB_MAP = {
  Instagram: {
    badge: 'Instagram Downloader • Reels, Photos, Stories',
    placeholder: 'Paste your public Instagram Reel or Post URL...',
  },
  YouTube: {
    badge: 'YouTube Downloader • Videos, Shorts, MP3',
    placeholder: 'Paste your public YouTube Video or Shorts URL...',
  },
  Facebook: {
    badge: 'Facebook Downloader • Videos & Reels',
    placeholder: 'Paste your public Facebook Video or fb.watch URL...',
  },
  TikTok: {
    badge: 'TikTok Downloader • Videos & Audio',
    placeholder: 'Paste your public TikTok Video URL...',
  },
  X: {
    badge: 'X / Twitter Downloader • Videos & GIFs',
    placeholder: 'Paste your public X / Twitter post URL...',
  },
  Snapchat: {
    badge: 'Snapchat Downloader • Spotlight & Stories',
    placeholder: 'Paste your public Snapchat Spotlight URL...',
  },
}

const FAQS = [
  {
    q: 'Is VideoDropper free?',
    a: 'The frontend is free to use. Authorized API providers may have their own terms and limits.',
  },
  {
    q: 'What quality can I download?',
    a: 'Only the quality that the authorized source provides.',
  },
  {
    q: 'Why does some URL show unsupported?',
    a: 'The content may be private, deleted, age-gated or restricted.',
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
      return { id: 'direct', name: 'Direct Link', desc: 'Video, Audio, Image' }
    }

    return null
  } catch {
    return null
  }
}

function isValidUrl(value) {
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export default function App() {
  const [url, setUrl] = useState('')
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('vd-theme') === 'dark'
    } catch {
      return false
    }
  })
  const [mobileOpen, setMobileOpen] = useState(false)
  const [activeTab, setActiveTab] = useState('Home')
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [selectedFormat, setSelectedFormat] = useState(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewError, setPreviewError] = useState(false)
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
  const inputRef = useRef(null)
  const progressTimerRef = useRef(null)
  const resetTimerRef = useRef(null)

  const platform = useMemo(() => detectPlatform(url), [url])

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
    return () => {
      clearInterval(progressTimerRef.current)
      clearTimeout(resetTimerRef.current)
    }
  }, [])

  const showToast = (message, type = 'success') => {
    setToast({ message, type })
  }

  const activePlatformHint = PLATFORM_TAB_MAP[activeTab] || null

  const handleNavClick = (tab) => {
    setMobileOpen(false)
    setActiveTab(tab)

    if (tab === 'Home') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    if (tab === 'About') {
      document.getElementById('about')?.scrollIntoView({ behavior: 'smooth' })
      return
    }

    window.scrollTo({ top: 0, behavior: 'smooth' })
    inputRef.current?.focus()
  }

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText()

      if (text) {
        setUrl(text.trim())
        showToast('Link pasted from clipboard')
      } else {
        showToast('Clipboard is empty', 'error')
      }
    } catch {
      showToast('Please paste the link manually', 'error')
    }
  }

  const handleDownload = async () => {
    if (loading) return

    const trimmedUrl = url.trim()
    setError('')
    setResult(null)
    setSelectedFormat(null)
    setPreviewOpen(false)
    setPreviewError(false)

    if (!trimmedUrl) {
      setError('Please paste a public media URL.')
      return
    }

    if (!isValidUrl(trimmedUrl)) {
      setError('Enter a valid URL beginning with http:// or https://')
      return
    }

    if (!platform) {
      setError(
        'Unsupported platform. Public Instagram, YouTube, Facebook, TikTok, X, Snapchat, or direct media links are supported.',
      )
      return
    }

    if (!API_ENDPOINT) {
      setError(
        'Authorized API is not configured. Add VITE_MEDIA_API to your frontend environment file.',
      )
      return
    }

    clearInterval(progressTimerRef.current)
    clearTimeout(resetTimerRef.current)
    setLoading(true)
    setProgress(10)

    progressTimerRef.current = setInterval(() => {
      setProgress((value) => Math.min(90, value + Math.random() * 7))
    }, 350)

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 65000)

    try {
      const response = await fetch(API_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ url: trimmedUrl }),
        signal: controller.signal,
      })

      const data = await response.json().catch(() => null)

      if (!response.ok) {
        throw new Error(
          typeof data?.error === 'string' && data.error
            ? data.error
            : 'API_ERROR',
        )
      }

      if (!data?.formats?.length) {
        throw new Error('NO_MEDIA')
      }

      setResult(data)
      setSelectedFormat(data.formats[0])

      setHistory((previous) =>
        [
          {
            id: Date.now(),
            url: trimmedUrl,
            platform: platform.name,
            title: data.title || 'Media',
            time: new Date().toLocaleString(),
          },
          ...previous.filter((item) => item.url !== trimmedUrl),
        ].slice(0, 10),
      )

      showToast('Media found successfully')
    } catch (requestError) {
      if (requestError.name === 'AbortError') {
        setError(
          'Request timed out. Verify that the backend server is running and try again.',
        )
      } else if (requestError.message === 'NO_MEDIA') {
        setError(
          'No downloadable media found. The content may be private or restricted.',
        )
      } else if (
        requestError.message &&
        requestError.message !== 'API_ERROR' &&
        requestError.name !== 'TypeError'
      ) {
        setError(requestError.message)
      } else {
        setError(
          'Could not process this link Try again.',
        )
      }
    } finally {
      clearTimeout(timeoutId)
      clearInterval(progressTimerRef.current)
      setProgress(100)

      resetTimerRef.current = setTimeout(() => {
        setLoading(false)
        setProgress(0)
      }, 400)
    }
  }

  const downloadSelected = () => {
    if (!selectedFormat?.id) {
      showToast('Invalid download format', 'error')
      return
    }

    const downloadEndpoint = API_ENDPOINT.replace(
      /\/inspect\/?$/,
      `/download/${selectedFormat.id}`,
    )

    const link = document.createElement('a')
    link.href = downloadEndpoint
    document.body.appendChild(link)
    link.click()
    link.remove()

    showToast('Your file is on its way!')
  }

  const previewFormat = useMemo(() => {
    const formats = result?.formats || []
    if (!formats.length) return null

    const videoLabels = new Set(['MP4', 'MOV', 'WEBM', 'MKV'])
    const audioLabels = new Set(['MP3', 'M4A', 'OGG', 'WAV'])

    const directVideo = formats.find(
      (f) => videoLabels.has(f.label) && /^https?:\/\//i.test(f.url || ''),
    )
    if (directVideo) return { ...directVideo, kind: 'video' }

    const anyVideo = formats.find(
      (f) => videoLabels.has(f.label) && !String(f.url || '').startsWith('ytdlp-scale://'),
    )
    if (anyVideo) return { ...anyVideo, kind: 'video' }

    const audio = formats.find((f) => audioLabels.has(f.label))
    if (audio) return { ...audio, kind: 'audio' }

    return null
  }, [result])

  const previewUrl = useMemo(() => {
    if (!previewFormat?.id || !API_ENDPOINT) return ''
    return API_ENDPOINT.replace(/\/inspect\/?$/, `/download/${previewFormat.id}?preview=1`)
  }, [previewFormat])

  const copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      showToast('Copied to clipboard')
    } catch {
      showToast('Unable to copy text', 'error')
    }
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#fbfbff] text-slate-900 transition-colors dark:bg-[#0a0a14] dark:text-white">
      <div className="pointer-events-none fixed inset-0">
        <div className="absolute left-1/2 top-[-8rem] h-96 w-96 -translate-x-1/2 rounded-full bg-violet-400/20 blur-3xl" />
        <div className="absolute left-[-10rem] top-96 h-80 w-80 rounded-full bg-blue-400/15 blur-3xl" />
        <div className="absolute right-[-10rem] top-96 h-80 w-80 rounded-full bg-fuchsia-400/15 blur-3xl" />
      </div>

      <header className="sticky top-0 z-50 border-b border-slate-100 bg-white/80 backdrop-blur-xl dark:border-white/10 dark:bg-[#0a0a14]/80">
        <nav className="mx-auto flex h-20 max-w-7xl items-center justify-between px-4 sm:px-6">
          <a
            href="#"
            onClick={() => handleNavClick('Home')}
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
              const isActive = activeTab === tab
              return (
                <button
                  type="button"
                  key={tab}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleNavClick(tab)}
                  className={`rounded-full px-3.5 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-violet-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {tab}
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
              const isActive = activeTab === tab
              return (
                <button
                  type="button"
                  key={tab}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleNavClick(tab)}
                  className={`rounded-full px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-violet-600 text-white'
                      : 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200'
                  }`}
                >
                  {tab}
                </button>
              )
            })}
          </div>
        )}
      </header>

      <main className="relative mx-auto max-w-7xl px-4 sm:px-6">
        <section className="pb-10 pt-12 text-center sm:pt-16">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-100 bg-white px-4 py-1.5 text-xs font-semibold text-violet-700 shadow-sm dark:border-white/10 dark:bg-white/5 dark:text-violet-300">
            <Sparkles size={14} />
            {activePlatformHint?.badge || 'Trusted Public Media Downloader'}
          </div>

          <h1 className="mt-5 text-4xl font-black leading-[1.08] tracking-tight sm:text-6xl">
            Download Your Favorite
            <br />
            <span className="bg-gradient-to-r from-violet-600 via-purple-600 to-blue-500 bg-clip-text text-transparent">
              Media in Seconds
            </span>
          </h1>

          <p className="mx-auto mt-4 max-w-2xl text-base text-slate-500 sm:text-lg dark:text-slate-400">
            Fast and simple media downloads through authorized sources.
          </p>

          <div className="mx-auto mt-8 max-w-3xl rounded-3xl border border-slate-100 bg-white p-3 shadow-[0_20px_60px_-15px_rgba(124,58,237,0.25)] sm:p-4 dark:border-white/10 dark:bg-white/[0.06]">
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="flex flex-1 items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3.5 dark:border-white/5 dark:bg-black/20">
                <Link2 className="shrink-0 text-violet-600" size={20} />

                <input
                  ref={inputRef}
                  type="url"
                  aria-label="Media URL"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !loading) {
                      handleDownload()
                    }
                  }}
                  placeholder={
                    activePlatformHint?.placeholder || 'Paste your public media URL...'
                  }
                  className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-slate-400"
                />

                {url && (
                  <button
                    type="button"
                    aria-label="Clear URL"
                    onClick={() => {
                      setUrl('')
                      setResult(null)
                      setSelectedFormat(null)
                      setError('')
                      inputRef.current?.focus()
                    }}
                  >
                    <X size={18} className="text-slate-400" />
                  </button>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={pasteFromClipboard}
                  className="flex flex-1 items-center justify-center gap-2 rounded-2xl border border-slate-200 px-4 py-3.5 text-sm font-semibold sm:flex-none dark:border-white/10"
                >
                  <Clipboard size={16} />
                  Paste
                </button>

                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={loading}
                  className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-violet-500/30 disabled:opacity-70 sm:flex-none"
                >
                  {loading ? (
                    <>
                      <Loader2 className="animate-spin" size={18} />
                      Processing
                    </>
                  ) : (
                    <>
                      <Download size={18} />
                      Download
                    </>
                  )}
                </button>
              </div>
            </div>

            {platform && (
              <div className="mt-3 flex items-center gap-2 text-sm">
                <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Check size={13} />
                  Detected: {platform.name}
                </span>
                <span className="text-xs text-slate-400">
                  Public link • {platform.desc}
                </span>
              </div>
            )}

            {loading && (
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                <div
                  className="h-full bg-gradient-to-r from-violet-600 to-blue-500 transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            )}

            {error && (
              <div className="mt-3 flex gap-2 rounded-2xl border border-red-100 bg-red-50 p-3.5 text-left text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
                <AlertCircle size={18} className="mt-0.5 shrink-0" />
                {error}
              </div>
            )}
          </div>

          {result && !loading && (
            <div className="mx-auto mt-6 max-w-3xl rounded-3xl border border-slate-200 bg-white p-4 text-left shadow-xl sm:p-5 dark:border-white/10 dark:bg-white/[0.06]">
              {previewOpen && previewUrl && (
                <div className="mb-4 overflow-hidden rounded-2xl border border-slate-200 bg-black/95 dark:border-white/10">
                  <div className="flex items-center justify-between bg-slate-900/80 px-3 py-2 text-xs font-medium text-white">
                    <span>
                      Preview • {previewFormat?.label}
                      {previewFormat?.quality ? ` (${previewFormat.quality})` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewOpen(false)}
                      aria-label="Close preview"
                      className="rounded-full p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                    >
                      <X size={15} />
                    </button>
                  </div>

                  {previewError ? (
                    <p className="p-6 text-center text-sm text-slate-300">
                      Preview unavailable for this stream. Use the Download button below.
                    </p>
                  ) : previewFormat?.kind === 'audio' ? (
                    <div className="p-4">
                      <audio
                        src={previewUrl}
                        controls
                        autoPlay
                        onError={() => setPreviewError(true)}
                        className="w-full"
                      />
                    </div>
                  ) : (
                    <video
                      src={previewUrl}
                      poster={result.thumbnail || undefined}
                      controls
                      autoPlay
                      playsInline
                      onError={() => setPreviewError(true)}
                      className="max-h-80 w-full bg-black object-contain"
                    />
                  )}
                </div>
              )}

              <div className="flex flex-col gap-4 sm:flex-row">
                <button
                  type="button"
                  disabled={!previewUrl}
                  onClick={() => {
                    if (!previewUrl) return
                    setPreviewError(false)
                    setPreviewOpen((open) => !open)
                  }}
                  title={previewUrl ? 'Click to preview media' : undefined}
                  aria-label={previewUrl ? 'Preview media' : 'Media thumbnail'}
                  className={`group relative h-40 w-full shrink-0 overflow-hidden rounded-2xl sm:w-40 ${
                    previewUrl ? 'cursor-pointer' : 'cursor-default'
                  }`}
                >
                  {result.thumbnail ? (
                    <img
                      src={result.thumbnail}
                      alt={result.title || 'Media preview'}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                    />
                  ) : (
                    <div className="grid h-full w-full place-items-center bg-violet-100 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300">
                      <Play />
                    </div>
                  )}

                  {previewUrl && (
                    <span className="absolute inset-0 grid place-items-center bg-black/25 transition group-hover:bg-black/40">
                      <span className="grid h-11 w-11 place-items-center rounded-full bg-white/90 text-slate-900 shadow-lg transition group-hover:scale-110">
                        <Play size={18} className="translate-x-0.5" />
                      </span>
                    </span>
                  )}
                </button>

                <div className="min-w-0 flex-1">
                  <h3 className="font-bold">{result.title || 'Media'}</h3>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {result.formats.map((format, index) => (
                      <button
                        type="button"
                        key={`${format.label || 'format'}-${format.quality || ''}-${index}`}
                        onClick={() => setSelectedFormat(format)}
                        className={`rounded-full border px-3.5 py-2 text-sm font-semibold ${selectedFormat === format
                            ? 'border-violet-600 bg-violet-600 text-white'
                            : 'border-slate-200 bg-white dark:border-white/10 dark:bg-white/5'
                          }`}
                      >
                        {format.label}
                        {format.quality ? ` • ${format.quality}` : ''}
                      </button>
                    ))}
                  </div>

                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={downloadSelected}
                      disabled={!selectedFormat?.url}
                      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 font-bold text-white disabled:opacity-60 dark:bg-white dark:text-slate-900"
                    >
                      <Download size={18} />
                      Download {selectedFormat?.label}
                    </button>

                    <button
                      type="button"
                      onClick={() => copyText(url)}
                      className="flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-3 dark:border-white/10"
                    >
                      <Copy size={16} />
                      Copy
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="py-8">
          <h2 className="text-center text-2xl font-extrabold sm:text-3xl">
            Supported Platforms
          </h2>

          <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            {PLATFORMS.map((item) => {
              const PlatformIcon = item.icon

              return (
                <button
                  type="button"
                  key={item.id}
                  onClick={() =>
                    handleNavClick(item.id === 'x' ? 'X' : item.name)
                  }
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

        <section id="about" className="grid gap-6 py-10 md:grid-cols-2">
          <div className="rounded-3xl bg-gradient-to-br from-violet-600 to-blue-600 p-6 text-white sm:p-8">
            <h2 className="text-2xl font-extrabold">How it works</h2>

            <ol className="mt-6 space-y-5">
              {[
                'Copy a public media URL',
                'Paste it into the downloader',
                'Choose an available format',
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
            <h2 className="text-2xl font-extrabold">Why use it?</h2>
            <ul className="mt-5 space-y-3 text-sm">
              {[
                'Simple interface',
                'Public-content focused',
                'Responsive mobile design',
                'Browser-only recent history',
                'Authorized-source downloads',
                'No DRM bypass',
              ].map((item) => (
                <li key={item} className="flex gap-2">
                  <ShieldCheck
                    size={18}
                    className="shrink-0 text-emerald-500"
                  />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="py-6">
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
                      setUrl(item.url)
                      window.scrollTo({ top: 0, behavior: 'smooth' })
                      inputRef.current?.focus()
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

        <section className="mx-auto max-w-3xl py-10">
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
                  onClick={() =>
                    setOpenFaq(openFaq === index ? -1 : index)
                  }
                  className="flex w-full items-center justify-between p-5 text-left font-semibold"
                >
                  {faq.q}
                  <ChevronDown
                    size={18}
                    className={`transition ${openFaq === index ? 'rotate-180' : ''
                      }`}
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
      </main>

      <footer className="mt-6 border-t border-slate-200 bg-white dark:border-white/10 dark:bg-black/20">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
          <p className="text-lg font-extrabold">
            Video<span className="text-violet-600">Dropper</span>
          </p>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            Only public content that the source and rights holder authorize.
          </p>
        </div>

        <div className="border-t border-slate-200 py-4 text-center text-xs text-slate-400 dark:border-white/10">
          © 2026 VideoDropper
          © AK-Kahar ji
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

      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold shadow-xl ${toast.type === 'error'
              ? 'bg-red-600 text-white'
              : 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
            }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle size={16} />
          ) : (
            <Check size={16} />
          )}
          {toast.message}
        </div>
      )}
    </div>
  )
}