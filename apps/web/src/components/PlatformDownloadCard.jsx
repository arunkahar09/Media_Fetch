import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Clipboard,
  Copy,
  Download,
  Link2,
  Loader2,
  Play,
  X,
} from 'lucide-react'

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value.trim())
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export default function PlatformDownloadCard({
  platform,
  apiEndpoint,
  detectPlatform,
  isHighlighted,
  prefillRequest,
  registerInputRef,
  onJumpToPlatform,
  onHistoryAdd,
  onCopy,
  showToast,
}) {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [mismatchPlatform, setMismatchPlatform] = useState(null)
  const [result, setResult] = useState(null)
  const [selectedFormat, setSelectedFormat] = useState(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewError, setPreviewError] = useState(false)

  const inputRef = useRef(null)
  const progressTimerRef = useRef(null)
  const resetTimerRef = useRef(null)

  const PlatformIcon = platform.icon

  useEffect(() => {
    registerInputRef?.(platform.id, inputRef.current)
    return () => registerInputRef?.(platform.id, null)
  }, [platform.id, registerInputRef])

  useEffect(() => {
    if (prefillRequest && prefillRequest.platformId === platform.id && prefillRequest.url) {
      setUrl(prefillRequest.url)
      setError('')
      setMismatchPlatform(null)
    }
  }, [prefillRequest, platform.id])

  useEffect(() => {
    return () => {
      clearInterval(progressTimerRef.current)
      clearTimeout(resetTimerRef.current)
    }
  }, [])

  const detectedUrlPlatform = useMemo(() => {
    if (!url.trim()) return null
    return detectPlatform(url)
  }, [url, detectPlatform])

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
    if (!previewFormat?.id || !apiEndpoint) return ''
    return apiEndpoint.replace(/\/inspect\/?$/, `/download/${previewFormat.id}?preview=1`)
  }, [previewFormat, apiEndpoint])

  const clearCard = () => {
    setUrl('')
    setResult(null)
    setSelectedFormat(null)
    setError('')
    setMismatchPlatform(null)
    setPreviewOpen(false)
    setPreviewError(false)
    inputRef.current?.focus()
  }

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (text) {
        setUrl(text.trim())
        setError('')
        setMismatchPlatform(null)
        showToast(`Pasted into ${platform.name} box`)
      } else {
        showToast('Clipboard is empty', 'error')
      }
    } catch {
      showToast('Please paste the link manually', 'error')
    }
  }

  const handleInspect = async () => {
    if (loading) return

    const trimmedUrl = url.trim()
    setError('')
    setMismatchPlatform(null)
    setResult(null)
    setSelectedFormat(null)
    setPreviewOpen(false)
    setPreviewError(false)

    if (!trimmedUrl) {
      setError(`Please paste a public ${platform.name} URL.`)
      return
    }

    if (!isValidHttpUrl(trimmedUrl)) {
      setError('Enter a valid URL beginning with http:// or https://')
      return
    }

    const detected = detectPlatform(trimmedUrl)
    if (!detected) {
      setError(
        platform.id === 'all'
          ? 'Unsupported URL. Public Instagram, YouTube, Facebook, TikTok, X, Snapchat, or direct media links are supported.'
          : `This URL is not supported by ${platform.name}. Check the link and try again.`,
      )
      return
    }

    if (platform.id !== 'all' && detected.id !== platform.id) {
      setMismatchPlatform(detected)
      setError(`This is a ${detected.name} link. Switch to the ${detected.name} page to download it.`)
      return
    }

    if (!apiEndpoint) {
      setError('Backend API is not configured. Set VITE_MEDIA_API in your environment.')
      return
    }

    clearInterval(progressTimerRef.current)
    clearTimeout(resetTimerRef.current)
    setLoading(true)
    setProgress(12)

    progressTimerRef.current = setInterval(() => {
      setProgress((value) => Math.min(90, value + Math.random() * 8))
    }, 320)

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 65000)

    try {
      const response = await fetch(apiEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmedUrl }),
        signal: controller.signal,
      })

      const data = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(
          typeof data?.error === 'string' && data.error ? data.error : 'API_ERROR',
        )
      }

      if (!data?.formats?.length) {
        throw new Error('NO_MEDIA')
      }

      setResult(data)
      setSelectedFormat(data.formats[0])

      const activePlatform = detected
      onHistoryAdd?.({
        id: Date.now(),
        url: trimmedUrl,
        platform: activePlatform.name,
        platformId: activePlatform.id,
        title: data.title || `${activePlatform.name} Media`,
        time: new Date().toLocaleString(),
      })

      showToast(`${activePlatform.name} media ready`)
    } catch (requestError) {
      if (requestError.name === 'AbortError') {
        setError('Request timed out. Verify that the backend server is running and try again.')
      } else if (requestError.message === 'NO_MEDIA') {
        setError('No downloadable media found. The content may be private or restricted.')
      } else if (
        requestError.message &&
        requestError.message !== 'API_ERROR' &&
        requestError.name !== 'TypeError'
      ) {
        setError(requestError.message)
      } else {
        setError('Could not process this link. Try again.')
      }
    } finally {
      clearTimeout(timeoutId)
      clearInterval(progressTimerRef.current)
      setProgress(100)
      resetTimerRef.current = setTimeout(() => {
        setLoading(false)
        setProgress(0)
      }, 350)
    }
  }

  const downloadSelected = () => {
    if (!selectedFormat?.id) {
      showToast('Invalid download format', 'error')
      return
    }

    const downloadEndpoint = apiEndpoint.replace(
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

  return (
    <article
      id={`box-${platform.id}`}
      className={`scroll-mt-24 rounded-3xl border bg-white p-4 shadow-sm transition-all sm:p-5 dark:bg-white/[0.05] ${
        isHighlighted
          ? 'border-violet-500 ring-4 ring-violet-500/20 shadow-lg shadow-violet-500/15'
          : 'border-slate-200/90 hover:border-slate-300 dark:border-white/10 dark:hover:border-white/20'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br ${platform.grad} text-white shadow-md`}
          >
            <PlatformIcon size={19} />
          </div>
          <div>
            <h2 className="text-base font-extrabold tracking-tight sm:text-lg">
              {platform.id === 'all' ? 'All-in-One Media Downloader' : `${platform.name} Downloader`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{platform.desc}</p>
          </div>
        </div>

        {detectedUrlPlatform &&
          (platform.id === 'all' || detectedUrlPlatform.id === platform.id) && (
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
              {platform.id === 'all'
                ? `Detected: ${detectedUrlPlatform.name}`
                : `Valid ${platform.name} URL`}
            </span>
          )}
      </div>

      <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row">
        <div className="flex flex-1 items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-slate-50 px-3.5 py-3 focus-within:border-violet-400 dark:border-white/10 dark:bg-black/25">
          <Link2 className="shrink-0 text-slate-400" size={18} />

          <input
            ref={inputRef}
            type="url"
            aria-label={`${platform.name} media URL`}
            value={url}
            onChange={(event) => {
              setUrl(event.target.value)
              if (error) setError('')
              if (mismatchPlatform) setMismatchPlatform(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !loading) {
                handleInspect()
              }
            }}
            placeholder={platform.placeholder}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
          />

          {url && (
            <button type="button" aria-label={`Clear ${platform.name} URL`} onClick={clearCard}>
              <X size={16} className="text-slate-400 hover:text-slate-600 dark:hover:text-white" />
            </button>
          )}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={pasteFromClipboard}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-slate-200 px-4 py-3 text-sm font-semibold transition hover:bg-slate-50 sm:flex-none dark:border-white/10 dark:hover:bg-white/10"
          >
            <Clipboard size={15} />
            Paste
          </button>

          <button
            type="button"
            onClick={handleInspect}
            disabled={loading}
            className={`flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r ${platform.grad} px-5 py-3 text-sm font-bold text-white shadow-md transition hover:opacity-95 disabled:opacity-70 sm:flex-none`}
          >
            {loading ? (
              <>
                <Loader2 className="animate-spin" size={16} />
                Fetching
              </>
            ) : (
              <>
                <Download size={16} />
                Download
              </>
            )}
          </button>
        </div>
      </div>

      {loading && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
          <div
            className={`h-full bg-gradient-to-r ${platform.grad} transition-all`}
            style={{ width: `${progress}%` }}
          />
        </div>
      )}

      {error && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-100 bg-red-50 p-3 text-xs font-medium text-red-700 sm:text-sm dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
          <div className="flex items-start gap-2">
            <AlertCircle size={17} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>

          {mismatchPlatform && onJumpToPlatform && (
            <button
              type="button"
              onClick={() => {
                const moveUrl = url.trim()
                clearCard()
                onJumpToPlatform(mismatchPlatform.id, moveUrl)
              }}
              className="inline-flex items-center gap-1 rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white hover:bg-red-700"
            >
              Open in {mismatchPlatform.name}
              <ArrowRight size={13} />
            </button>
          )}
        </div>
      )}

      {result && !loading && (
        <div className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 sm:p-4 dark:border-white/10 dark:bg-black/20">
          {previewOpen && previewUrl && (
            <div className="mb-3.5 overflow-hidden rounded-2xl border border-slate-200 bg-black/95 dark:border-white/10">
              <div className="flex items-center justify-between bg-slate-900/85 px-3 py-2 text-xs font-medium text-white">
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
                <p className="p-5 text-center text-sm text-slate-300">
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
              className={`group relative h-36 w-full shrink-0 overflow-hidden rounded-2xl sm:w-36 ${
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
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-white/90 text-slate-900 shadow-lg transition group-hover:scale-110">
                    <Play size={17} className="translate-x-0.5" />
                  </span>
                </span>
              )}
            </button>

            <div className="min-w-0 flex-1">
              <h3 className="line-clamp-2 text-sm font-bold sm:text-base">
                {result.title || 'Media'}
              </h3>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {result.formats.map((format, index) => (
                  <button
                    type="button"
                    key={`${format.label || 'format'}-${format.quality || ''}-${index}`}
                    onClick={() => setSelectedFormat(format)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold sm:text-sm ${
                      selectedFormat === format
                        ? 'border-violet-600 bg-violet-600 text-white'
                        : 'border-slate-200 bg-white dark:border-white/10 dark:bg-white/5'
                    }`}
                  >
                    {format.label}
                    {format.quality ? ` • ${format.quality}` : ''}
                  </button>
                ))}
              </div>

              <div className="mt-3.5 flex gap-2">
                <button
                  type="button"
                  onClick={downloadSelected}
                  disabled={!selectedFormat?.url}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white disabled:opacity-60 dark:bg-white dark:text-slate-900"
                >
                  <Download size={16} />
                  Download {selectedFormat?.label}
                </button>

                <button
                  type="button"
                  onClick={() => onCopy?.(url)}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium dark:border-white/10 dark:bg-white/5"
                >
                  <Copy size={15} />
                  Copy
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </article>
  )
}
