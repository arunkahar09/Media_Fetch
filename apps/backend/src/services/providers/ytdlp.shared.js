const fs = require('fs')
const fsp = require('fs/promises')
const os = require('os')
const path = require('path')
const { Readable } = require('stream')
const { pipeline } = require('stream/promises')
const { execFile } = require('child_process')
const { promisify } = require('util')

const execFileAsync = promisify(execFile)

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
const ANDROID_VR_USER_AGENT =
  'com.google.android.apps.youtube.vr.oculus/1.57.29 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip'
const IOS_YOUTUBE_USER_AGENT =
  'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)'

const CHUNK_SIZE_BYTES = 8 * 1024 * 1024
const DOWNGRADE_QUALITY_TIERS = [480, 360, 220, 144, 80]
const MAX_CONCURRENT_SUBPROCESSES = Math.max(
  1,
  Number(process.env.MAX_CONCURRENT_JOBS) || 3,
)

let activeSubprocesses = 0
const subprocessWaitQueue = []

function runLimitedSubprocess(taskFn) {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeSubprocesses += 1
      Promise.resolve()
        .then(taskFn)
        .then(resolve, reject)
        .finally(() => {
          activeSubprocesses = Math.max(0, activeSubprocesses - 1)
          const next = subprocessWaitQueue.shift()
          if (next) next()
        })
    }

    if (activeSubprocesses < MAX_CONCURRENT_SUBPROCESSES) {
      start()
    } else {
      subprocessWaitQueue.push(start)
    }
  })
}

let cachedFfmpegPath = null
let cachedYtDlpPath = null
let cachedCookieFilePath = null

function findWindowsBinary(wingetPrefix, exeName, extraCandidates = []) {
  if (process.platform !== 'win32') return null

  const candidates = [...extraCandidates]
  const localAppData =
    process.env.LOCALAPPDATA ||
    (process.env.USERPROFILE
      ? path.join(process.env.USERPROFILE, 'AppData', 'Local')
      : '')
  const appData = process.env.APPDATA || ''

  if (localAppData) {
    const wingetBase = path.join(localAppData, 'Microsoft', 'WinGet')
    candidates.push(path.join(wingetBase, 'Links', exeName))

    const packagesDir = path.join(wingetBase, 'Packages')
    if (fs.existsSync(packagesDir)) {
      const pkgFolder = fs
        .readdirSync(packagesDir)
        .find((name) => name.toLowerCase().startsWith(wingetPrefix.toLowerCase()))

      if (pkgFolder) {
        const pkgRoot = path.join(packagesDir, pkgFolder)
        candidates.push(path.join(pkgRoot, exeName))

        try {
          for (const entry of fs.readdirSync(pkgRoot, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue
            candidates.push(path.join(pkgRoot, entry.name, exeName))
            candidates.push(path.join(pkgRoot, entry.name, 'bin', exeName))
          }
        } catch {
          // Ignore unreadable subdirectories
        }
      }
    }

    const pythonRoot = path.join(localAppData, 'Programs', 'Python')
    if (fs.existsSync(pythonRoot)) {
      try {
        for (const entry of fs.readdirSync(pythonRoot, { withFileTypes: true })) {
          if (entry.isDirectory()) {
            candidates.push(path.join(pythonRoot, entry.name, 'Scripts', exeName))
          }
        }
      } catch {
        // Ignore unreadable subdirectories
      }
    }
  }

  if (appData) {
    const roamingPython = path.join(appData, 'Python')
    if (fs.existsSync(roamingPython)) {
      try {
        for (const entry of fs.readdirSync(roamingPython, { withFileTypes: true })) {
          if (entry.isDirectory()) {
            candidates.push(path.join(roamingPython, entry.name, 'Scripts', exeName))
          }
        }
      } catch {
        // Ignore unreadable subdirectories
      }
    }
  }

  if (process.env.USERPROFILE) {
    candidates.push(path.join(process.env.USERPROFILE, 'scoop', 'shims', exeName))
  }
  candidates.push(path.join('C:', 'ProgramData', 'chocolatey', 'bin', exeName))

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate
    }
  }

  return null
}

function resolveFfmpegPath() {
  if (process.env.FFMPEG_PATH?.trim()) {
    return process.env.FFMPEG_PATH.trim()
  }
  if (cachedFfmpegPath && fs.existsSync(cachedFfmpegPath)) {
    return cachedFfmpegPath
  }

  const found = findWindowsBinary('Gyan.FFmpeg', 'ffmpeg.exe', [
    path.join('C:', 'ffmpeg', 'bin', 'ffmpeg.exe'),
  ])
  if (found) {
    cachedFfmpegPath = found
    return found
  }
  return 'ffmpeg'
}

function getFfmpegLocationArgs() {
  const ffmpeg = resolveFfmpegPath()
  return ffmpeg !== 'ffmpeg' ? ['--ffmpeg-location', ffmpeg] : []
}

function resolveCookiesPath() {
  const explicitFile = process.env.YTDLP_COOKIES_FILE?.trim()
  if (explicitFile && fs.existsSync(explicitFile)) {
    return explicitFile
  }

  const cookiesB64 = process.env.YTDLP_COOKIES_BASE64?.trim()
  if (!cookiesB64) return null

  const targetPath = path.join(os.tmpdir(), 'mediafetch-ytdlp-cookies.txt')
  if (cachedCookieFilePath === targetPath && fs.existsSync(targetPath)) {
    return targetPath
  }

  try {
    const decoded = Buffer.from(cookiesB64, 'base64').toString('utf8')
    if (decoded.trim()) {
      fs.writeFileSync(targetPath, decoded, 'utf8')
      cachedCookieFilePath = targetPath
      return targetPath
    }
  } catch (err) {
    console.error('Failed to decode YTDLP_COOKIES_BASE64:', err.message)
  }
  return null
}

function getCommonYtDlpArgs() {
  const args = ['--force-ipv4']
  const proxyUrl = process.env.YTDLP_PROXY?.trim()
  if (proxyUrl) {
    args.push('--proxy', proxyUrl)
  }
  const cookiesPath = resolveCookiesPath()
  if (cookiesPath) {
    args.push('--cookies', cookiesPath)
  }
  return args
}

function resolveYtDlpPath() {
  if (process.env.YTDLP_PATH?.trim()) {
    return process.env.YTDLP_PATH.trim()
  }
  if (cachedYtDlpPath && fs.existsSync(cachedYtDlpPath)) {
    return cachedYtDlpPath
  }

  const found = findWindowsBinary('yt-dlp.yt-dlp', 'yt-dlp.exe', [
    path.join('C:', 'yt-dlp', 'yt-dlp.exe'),
  ])
  if (found) {
    cachedYtDlpPath = found
    return found
  }
  return 'yt-dlp'
}

function isHttpUrl(value) {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function getStreamHeaders(mediaUrl, extraHeaders = {}) {
  const urlStr = String(mediaUrl || '')
  const userAgent = /c=ANDROID_VR/i.test(urlStr)
    ? ANDROID_VR_USER_AGENT
    : /c=IOS/i.test(urlStr)
      ? IOS_YOUTUBE_USER_AGENT
      : BROWSER_USER_AGENT
  return {
    'User-Agent': userAgent,
    Accept: '*/*',
    ...extraHeaders,
  }
}

function isNonMediaContentType(contentType) {
  const ct = String(contentType || '').toLowerCase()
  return (
    ct.includes('text/html') ||
    ct.includes('application/xhtml') ||
    ct.includes('application/json') ||
    ct.includes('text/plain')
  )
}

async function downloadDirectUrlToFile(mediaUrl, destPath) {
  const isRangeCdn = /googlevideo\.com/i.test(mediaUrl)

  if (!isRangeCdn) {
    const res = await fetch(mediaUrl, {
      headers: getStreamHeaders(mediaUrl),
      signal: AbortSignal.timeout(45000),
    })
    if (!res.ok || !res.body) {
      res.body?.cancel().catch(() => {})
      throw new Error(`HTTP ${res.status}`)
    }
    if (isNonMediaContentType(res.headers.get('content-type'))) {
      res.body.cancel().catch(() => {})
      throw new Error('Upstream returned non-media response')
    }
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(destPath))
    return
  }

  // Stream googlevideo.com in 8MB range chunks to bypass single-GET throttling
  let offset = 0
  let totalSize = null
  const out = fs.createWriteStream(destPath)

  try {
    while (totalSize === null || offset < totalSize) {
      const endByte =
        totalSize !== null
          ? Math.min(offset + CHUNK_SIZE_BYTES - 1, totalSize - 1)
          : offset + CHUNK_SIZE_BYTES - 1

      const res = await fetch(mediaUrl, {
        headers: getStreamHeaders(mediaUrl, { Range: `bytes=${offset}-${endByte}` }),
        signal: AbortSignal.timeout(25000),
      })

      if (!res.ok || !res.body) {
        res.body?.cancel().catch(() => {})
        throw new Error(`Range HTTP ${res.status}`)
      }
      if (isNonMediaContentType(res.headers.get('content-type'))) {
        res.body.cancel().catch(() => {})
        throw new Error('Upstream returned non-media response')
      }

      if (res.status === 200) {
        await pipeline(Readable.fromWeb(res.body), out, { end: false })
        break
      }

      const contentRange = res.headers.get('content-range') || ''
      const totalMatch = contentRange.match(/\/(\d+)$/)
      if (totalMatch) {
        totalSize = Number(totalMatch[1])
      }

      let chunkBytes = 0
      const reader = res.body.getReader()
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        chunkBytes += value.byteLength
        if (!out.write(value)) {
          await new Promise((resolve) => out.once('drain', resolve))
        }
      }

      if (chunkBytes === 0) break
      offset += chunkBytes
      if (!totalSize && chunkBytes < CHUNK_SIZE_BYTES) break
    }
  } finally {
    await new Promise((resolve) => out.end(resolve))
  }
}

function unescapeEmbeddedUrl(rawUrl) {
  return String(rawUrl || '')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .trim()
}

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec)
      if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return ''
      try {
        return String.fromCodePoint(code)
      } catch {
        return ''
      }
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16)
      if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return ''
      try {
        return String.fromCodePoint(code)
      } catch {
        return ''
      }
    })
}

function extractMetaContent(html, property) {
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']`,
      'i',
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`,
      'i',
    ),
  ]

  for (const pattern of patterns) {
    const match = html.match(pattern)
    if (match?.[1]) {
      return decodeHtmlEntities(match[1].trim())
    }
  }
  return ''
}

function getVideoHeight(item) {
  const width = Number(item?.width || 0)
  const height = Number(item?.height || 0)
  if (width > 0 && height > 0) return Math.min(width, height)
  if (height > 0) return height
  return 0
}

function isH264Codec(vcodec) {
  return /^avc1|^h264/i.test(String(vcodec || ''))
}

function isAudioOnlyFormat(f) {
  if (!isHttpUrl(f?.url)) return false
  if (f.acodec === 'none') return false
  const isDeclaredAudioOnly =
    f.vcodec === 'none' ||
    f.resolution === 'audio only' ||
    f.format_note === 'audio only'
  if (!isDeclaredAudioOnly) return false
  if (f.height || f.width) return false
  const ext = String(f.ext || '').toLowerCase()
  return Boolean(f.acodec) || ['m4a', 'mp3', 'aac', 'opus', 'ogg', 'wav'].includes(ext)
}

function isVideoFormat(f) {
  if (!isHttpUrl(f?.url)) return false
  if (f.vcodec === 'none') return false
  if (f.resolution === 'audio only' || f.format_note === 'audio only') return false
  const ext = String(f.ext || '').toLowerCase()
  return (
    Boolean(f.vcodec) ||
    Boolean(f.height) ||
    Boolean(f.width) ||
    ['mp4', 'mov', 'webm', 'mkv'].includes(ext)
  )
}

function formatQuality(item, height = getVideoHeight(item)) {
  if (height > 0) return `${height}p`
  if (item.format_note) return String(item.format_note).slice(0, 40)
  if (item.resolution && item.resolution !== 'audio only') {
    return String(item.resolution).slice(0, 40)
  }
  return 'Standard'
}

function sortVideoFormats(a, b) {
  const hDiff = getVideoHeight(b) - getVideoHeight(a)
  if (hDiff !== 0) return hDiff
  const h264Diff = (isH264Codec(b.vcodec) ? 1 : 0) - (isH264Codec(a.vcodec) ? 1 : 0)
  if (h264Diff !== 0) return h264Diff
  const mp4Diff = (b.ext === 'mp4' ? 1 : 0) - (a.ext === 'mp4' ? 1 : 0)
  if (mp4Diff !== 0) return mp4Diff
  return (b.tbr || 0) - (a.tbr || 0)
}

/**
 * Normalizes video entries, appends downgraded resolution options below maxHeight,
 * and appends MP3 / M4A / JPG formats consistently across all providers.
 */
function buildFormatList(videoEntries, options = {}) {
  const {
    audioUrl = '',
    audioLabel = 'M4A',
    audioQuality = 'Audio',
    thumbnail = '',
    extraImages = [],
    scaleDirectUrl = '',
    allowScale = true,
  } = options

  const sortedVideos = [...videoEntries].sort((a, b) => (b.height || 0) - (a.height || 0))
  const maxHeight = sortedVideos[0]?.height || 0

  if (allowScale && sortedVideos.length > 0 && maxHeight > 0) {
    for (const tier of DOWNGRADE_QUALITY_TIERS) {
      if (tier >= maxHeight - 15) continue
      const alreadyCovered = sortedVideos.some(
        (v) => v.height > 0 && Math.abs(v.height - tier) <= 25,
      )
      if (alreadyCovered) continue

      sortedVideos.push({
        height: tier,
        label: 'MP4',
        quality: `${tier}p`,
        url: scaleDirectUrl
          ? `ytdlp-scale://${tier}|${encodeURIComponent(scaleDirectUrl)}`
          : `ytdlp-scale://${tier}`,
      })
    }
    sortedVideos.sort((a, b) => (b.height || 0) - (a.height || 0))
  }

  const results = sortedVideos.map(({ label, quality, url }) => ({
    label,
    quality,
    url,
  }))

  const mp3Source = isHttpUrl(audioUrl) ? audioUrl : isHttpUrl(scaleDirectUrl) ? scaleDirectUrl : ''
  if (results.length > 0 || isHttpUrl(audioUrl)) {
    results.push({
      label: 'MP3',
      quality: 'Audio',
      url: mp3Source ? `ytdlp-audio://${encodeURIComponent(mp3Source)}` : 'ytdlp-audio://mp3',
    })
  }

  if (isHttpUrl(audioUrl)) {
    results.push({
      label: audioLabel,
      quality: audioQuality,
      url: audioUrl,
    })
  }

  const seenImages = new Set()
  for (const img of extraImages) {
    if (!isHttpUrl(img) || seenImages.has(img)) continue
    seenImages.add(img)
    results.push({ label: 'JPG', quality: 'Image', url: img })
  }

  if (isHttpUrl(thumbnail) && !seenImages.has(thumbnail)) {
    results.push({
      label: 'JPG',
      quality: 'Image',
      url: thumbnail,
    })
  }

  return results
}

function extractFormats(info) {
  const rawFormats = Array.isArray(info?.formats) ? info.formats : []
  const videoFormats = rawFormats.filter(isVideoFormat)

  const combined = videoFormats
    .filter((f) => f.acodec && f.acodec !== 'none')
    .sort(sortVideoFormats)

  const videoOnlyOrUnknown = videoFormats
    .filter((f) => !f.acodec || f.acodec === 'none')
    .sort(sortVideoFormats)

  const videoEntries = []
  const hasNearHeight = (h) =>
    h === 0
      ? videoEntries.some((v) => v.height === 0)
      : videoEntries.some((v) => v.height > 0 && Math.abs(v.height - h) <= 15)

  for (const item of combined) {
    const h = getVideoHeight(item)
    if (hasNearHeight(h)) continue
    videoEntries.push({
      height: h,
      label: item.ext ? String(item.ext).toUpperCase() : 'MP4',
      quality: formatQuality(item, h),
      url: item.url,
    })
  }

  const audio = rawFormats
    .filter(isAudioOnlyFormat)
    .sort((a, b) => (b.abr || 0) - (a.abr || 0))[0]

  for (const item of videoOnlyOrUnknown) {
    const h = getVideoHeight(item)
    if (hasNearHeight(h)) continue
    const fmtId = item.format_id || 'bv*'
    const mergeUrl =
      isHttpUrl(item.url) && isHttpUrl(audio?.url)
        ? `ytdlp-merge://${encodeURIComponent(fmtId)}|${encodeURIComponent(item.url)}|${encodeURIComponent(audio.url)}`
        : `ytdlp-merge://${encodeURIComponent(fmtId)}`

    videoEntries.push({
      height: h,
      label: 'MP4',
      quality: formatQuality(item, h),
      url: mergeUrl,
    })
  }

  if (videoEntries.length === 0 && isHttpUrl(info?.url)) {
    const h = getVideoHeight(info)
    const hasAudio = info.acodec && info.acodec !== 'none'
    videoEntries.push({
      height: h,
      label: info.ext ? String(info.ext).toUpperCase() : 'MP4',
      quality: h > 0 ? `${h}p` : 'HD',
      url: hasAudio ? info.url : 'ytdlp-merge://best',
    })
  }

  return buildFormatList(videoEntries, {
    audioUrl: audio?.url || '',
    audioLabel: audio?.ext ? String(audio.ext).toUpperCase() : 'M4A',
    audioQuality: audio?.abr ? `${Math.round(audio.abr)}kbps` : 'Audio',
    thumbnail: info?.thumbnail || '',
    scaleDirectUrl: combined[combined.length - 1]?.url || '',
  })
}

async function inspectPublicPageFallback(url, platform) {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(8000),
    })

    if (!response.ok) return null
    const html = await response.text()

    const ogVideo =
      extractMetaContent(html, 'og:video:secure_url') ||
      extractMetaContent(html, 'og:video')
    const ogVideoType = extractMetaContent(html, 'og:video:type').toLowerCase()
    const ogImage =
      extractMetaContent(html, 'og:image:secure_url') ||
      extractMetaContent(html, 'og:image')
    const ogTitle =
      extractMetaContent(html, 'og:title') ||
      extractMetaContent(html, 'twitter:title') ||
      `${platform.name} Media`

    const isEmbedVideo =
      /\/embed\//i.test(ogVideo) || ogVideoType.includes('text/html')

    const videoEntries = []
    if (isHttpUrl(ogVideo) && !isEmbedVideo) {
      videoEntries.push({ height: 720, label: 'MP4', quality: 'HD', url: ogVideo })
    }

    const formats = buildFormatList(videoEntries, {
      thumbnail: !isEmbedVideo && isHttpUrl(ogImage) ? ogImage : '',
      scaleDirectUrl: isHttpUrl(ogVideo) && !isEmbedVideo ? ogVideo : '',
      allowScale: Boolean(isHttpUrl(ogVideo) && !isEmbedVideo),
    })

    if (formats.length === 0) return null

    return {
      title: ogTitle.slice(0, 180) || `${platform.name} Media`,
      thumbnail: isHttpUrl(ogImage) ? ogImage : '',
      type: isHttpUrl(ogVideo) && !isEmbedVideo ? 'video' : 'image',
      platform: platform.name,
      formats,
    }
  } catch {
    return null
  }
}

function mapYtDlpError(error) {
  if (error?.code === 'ENOENT') {
    console.error('yt-dlp binary not found (ENOENT). Install yt-dlp on the server.')
    const err = new Error('Media service is temporarily unavailable. Please try again later.')
    err.status = 503
    return err
  }

  if (error?.killed || error?.signal === 'SIGTERM') {
    const err = new Error('Media lookup timed out. Please try again.')
    err.status = 504
    return err
  }

  const stderr = String(error?.stderr || error?.message || '').replace(
    /((?:https?|socks\d?):\/\/)([^:@\s]+):([^@\s]+)@/gi,
    '$1***:***@',
  )
  console.error('yt-dlp error:', stderr)

  if (/ffmpeg is not installed|ffprobe and ffmpeg not found/i.test(stderr)) {
    console.error('ffmpeg binary not found on the server.')
    const err = new Error(
      'Media processing service is temporarily unavailable for this format. Please try another format or try again later.',
    )
    err.status = 503
    return err
  }

  if (/confirm you.?re not a bot|not a bot|too many requests|rate.?limit|http error 429/i.test(stderr)) {
    console.error(
      'Platform rate-limited or bot-checked this server IP. Configure YTDLP_COOKIES_BASE64 or YTDLP_PROXY on the server.',
    )
    const err = new Error(
      'This platform is temporarily rate-limiting automated requests from our server. Please try again later.',
    )
    err.status = 503
    return err
  }

  if (/private|login|sign in|cookies|age|unavailable|404|not exist/i.test(stderr)) {
    const err = new Error(
      'Unable to access this media. It may be private, deleted, or require login.',
    )
    err.status = 404
    return err
  }

  const err = new Error(
    'Could not extract media from this URL. Verify the link is public and try again.',
  )
  err.status = 502
  return err
}

async function inspectWithYtDlp(url, platform, options = {}) {
  const { allowOgFallback = platform?.id !== 'youtube' } = options
  const ytDlp = resolveYtDlpPath()

  let stdout
  try {
    const result = await runLimitedSubprocess(() =>
      execFileAsync(
        ytDlp,
        [
          '--dump-single-json',
          '--no-playlist',
          '--no-warnings',
          '--skip-download',
          '--no-check-formats',
          '--socket-timeout',
          '8',
          ...getCommonYtDlpArgs(),
          url,
        ],
        { timeout: 22000, maxBuffer: 10 * 1024 * 1024 },
      ),
    )
    stdout = result.stdout
  } catch (error) {
    if (error?.code !== 'ENOENT' && allowOgFallback) {
      const fallback = await inspectPublicPageFallback(url, platform)
      if (fallback) return fallback
    }
    throw mapYtDlpError(error)
  }

  let info
  try {
    info = JSON.parse(stdout)
  } catch {
    if (allowOgFallback) {
      const fallback = await inspectPublicPageFallback(url, platform)
      if (fallback) return fallback
    }
    const err = new Error('Unexpected response from media extractor.')
    err.status = 502
    throw err
  }

  const primary =
    !info?.formats?.length && Array.isArray(info?.entries) && info.entries[0]
      ? info.entries[0]
      : info

  const formats = extractFormats(primary)
  if (formats.length === 0) {
    if (allowOgFallback) {
      const fallback = await inspectPublicPageFallback(url, platform)
      if (fallback) return fallback
    }
    const err = new Error(
      'No downloadable media found. The content may be private or restricted.',
    )
    err.status = 404
    throw err
  }

  const title = String(primary?.title || info?.title || `${platform.name} Media`)
    .trim()
    .slice(0, 180)

  const thumbnail = isHttpUrl(primary?.thumbnail || info?.thumbnail || '')
    ? primary?.thumbnail || info?.thumbnail
    : ''

  return {
    title: title || `${platform.name} Media`,
    thumbnail,
    type: formats[0]?.label === 'M4A' || formats[0]?.label === 'MP3' ? 'audio' : 'video',
    platform: platform.name,
    formats,
  }
}

async function convertToMp3WithFfmpeg(inputSource, outputPath) {
  const ffmpeg = resolveFfmpegPath()
  try {
    await runLimitedSubprocess(() =>
      execFileAsync(
        ffmpeg,
        [
          '-y',
          '-i',
          inputSource,
          '-vn',
          '-c:a',
          'libmp3lame',
          '-q:a',
          '2',
          outputPath,
        ],
        { timeout: 90000, maxBuffer: 5 * 1024 * 1024 },
      ),
    )
  } catch (error) {
    if (error?.code === 'ENOENT') {
      const err = new Error('ffmpeg is not installed on the server.')
      err.status = 503
      throw err
    }

    const stderr = String(error?.stderr || error?.message || '')
    console.error('ffmpeg mp3 error:', stderr)

    if (/does not contain any stream|no audio/i.test(stderr)) {
      const err = new Error('This media does not contain an audio track.')
      err.status = 404
      throw err
    }
    throw error
  }
}

async function scaleVideoWithFfmpeg(inputSource, targetHeight, outputPath) {
  const ffmpeg = resolveFfmpegPath()
  const h = Math.max(48, Math.min(2160, Math.round(Number(targetHeight) || 144)))
  const scaleExpr = `scale='trunc(if(lt(iw,ih),${h},iw*${h}/ih)/2)*2':'trunc(if(lt(iw,ih),ih*${h}/iw,${h})/2)*2'`

  try {
    await runLimitedSubprocess(() =>
      execFileAsync(
        ffmpeg,
        [
          '-y',
          '-i',
          inputSource,
          '-vf',
          scaleExpr,
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '28',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '64k',
          '-movflags',
          '+faststart',
          outputPath,
        ],
        { timeout: 120000, maxBuffer: 5 * 1024 * 1024 },
      ),
    )
  } catch (error) {
    if (error?.code === 'ENOENT') {
      console.error('ffmpeg binary missing during quality conversion (Windows: winget install Gyan.FFmpeg).')
      const err = new Error('Video quality conversion is temporarily unavailable on the server. Please try the original quality.')
      err.status = 503
      throw err
    }
    const stderr = String(error?.stderr || error?.message || '')
    console.error('ffmpeg scale error:', stderr)
    throw error
  }
}

async function muxDirectStreamsWithFfmpeg(videoPath, audioPath, outputPath) {
  const ffmpeg = resolveFfmpegPath()
  try {
    await runLimitedSubprocess(() =>
      execFileAsync(
        ffmpeg,
        [
          '-y',
          '-i',
          videoPath,
          '-i',
          audioPath,
          '-c',
          'copy',
          '-movflags',
          '+faststart',
          outputPath,
        ],
        { timeout: 90000, maxBuffer: 5 * 1024 * 1024 },
      ),
    )
  } catch (error) {
    if (error?.code === 'ENOENT') {
      console.error('ffmpeg binary missing during HD muxing (Windows: winget install Gyan.FFmpeg).')
      const err = new Error('HD video and audio merging is temporarily unavailable on the server. Please try another format.')
      err.status = 503
      throw err
    }
    throw error
  }
}

async function downloadWithYtDlp(sourceUrl, outputPath, options = {}) {
  const ytDlp = resolveYtDlpPath()
  const opts = typeof options === 'boolean' ? { isAudio: options } : options
  const {
    isAudio = false,
    mergeFormatId = '',
    mergeVideoUrl = '',
    mergeAudioUrl = '',
    extractMp3 = false,
    mp3SourceUrl = '',
    scaleHeight = 0,
    scaleSourceUrl = '',
    preferredHeight = 0,
  } = opts

  if (scaleHeight > 0) {
    const rawVideoPath = `${outputPath}.src.mp4`
    try {
      // Fast path: download direct CDN URL using Node chunked fetch before local disk ffmpeg scale
      if (isHttpUrl(scaleSourceUrl)) {
        try {
          await downloadDirectUrlToFile(scaleSourceUrl, rawVideoPath)
          await scaleVideoWithFfmpeg(rawVideoPath, scaleHeight, outputPath)
          return
        } catch (err) {
          if (err?.status === 503) throw err
          // Fall back to yt-dlp download below if direct CDN link expired or failed
        }
      }

      const srcSelector = `b[height>=${scaleHeight}][ext=mp4]/wv*[height>=${scaleHeight}][ext=mp4]+ba[ext=m4a]/bv*[vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b`
      await runLimitedSubprocess(() =>
        execFileAsync(
          ytDlp,
          [
            '--no-playlist',
            '--no-warnings',
            '--force-overwrites',
            '--concurrent-fragments',
            '8',
            '--http-chunk-size',
            '10M',
            '--retries',
            '3',
            '--fragment-retries',
            '3',
            '--socket-timeout',
            '12',
            ...getCommonYtDlpArgs(),
            ...getFfmpegLocationArgs(),
            '-f',
            srcSelector,
            '--merge-output-format',
            'mp4',
            '-o',
            rawVideoPath,
            sourceUrl,
          ],
          { timeout: 120000, maxBuffer: 5 * 1024 * 1024 },
        ),
      )
      await scaleVideoWithFfmpeg(rawVideoPath, scaleHeight, outputPath)
      return
    } catch (error) {
      if (error?.status) throw error
      throw mapYtDlpError(error)
    } finally {
      await fsp.unlink(rawVideoPath).catch(() => {})
    }
  }

  if (extractMp3) {
    const rawAudioPath = `${outputPath}.src`
    try {
      if (isHttpUrl(mp3SourceUrl)) {
        try {
          await downloadDirectUrlToFile(mp3SourceUrl, rawAudioPath)
          await convertToMp3WithFfmpeg(rawAudioPath, outputPath)
          return
        } catch (err) {
          if (err?.status === 404 || err?.status === 503) throw err
          // Fall back to yt-dlp source download below
        }
      }

      await runLimitedSubprocess(() =>
        execFileAsync(
          ytDlp,
          [
            '--no-playlist',
            '--no-warnings',
            '--force-overwrites',
            '--concurrent-fragments',
            '8',
            '--http-chunk-size',
            '10M',
            '--retries',
            '3',
            '--fragment-retries',
            '3',
            '--socket-timeout',
            '12',
            ...getCommonYtDlpArgs(),
            '-f',
            'ba/b',
            '-o',
            rawAudioPath,
            sourceUrl,
          ],
          { timeout: 120000, maxBuffer: 5 * 1024 * 1024 },
        ),
      )
      await convertToMp3WithFfmpeg(rawAudioPath, outputPath)
      return
    } catch (error) {
      if (error?.status) throw error
      throw mapYtDlpError(error)
    } finally {
      await fsp.unlink(rawAudioPath).catch(() => {})
    }
  }

  // Fast path for HD merge: download video + audio streams in parallel via Node, then copy-mux locally
  if (!isAudio && isHttpUrl(mergeVideoUrl) && isHttpUrl(mergeAudioUrl)) {
    const rawVid = `${outputPath}.v.tmp`
    const rawAud = `${outputPath}.a.tmp`
    try {
      await Promise.all([
        downloadDirectUrlToFile(mergeVideoUrl, rawVid),
        downloadDirectUrlToFile(mergeAudioUrl, rawAud),
      ])
      await muxDirectStreamsWithFfmpeg(rawVid, rawAud, outputPath)
      return
    } catch (err) {
      if (err?.status === 503) throw err
      // Fall back to yt-dlp below if CDN stream expired or codec incompatible
    } finally {
      await Promise.all([
        fsp.unlink(rawVid).catch(() => {}),
        fsp.unlink(rawAud).catch(() => {}),
      ])
    }
  }

  const formatSelector = isAudio
    ? 'ba[ext=m4a]/ba/b'
    : mergeFormatId && mergeFormatId !== 'best'
      ? `${mergeFormatId}+ba[ext=m4a]/${mergeFormatId}+ba/${mergeFormatId}/bv*[vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b`
      : preferredHeight > 0
        ? `b[height<=${preferredHeight}][ext=mp4]/bv*[height<=${preferredHeight}][vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[height<=${preferredHeight}][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b`
        : 'bv*[vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b'

  const args = [
    '--no-playlist',
    '--no-warnings',
    '--force-overwrites',
    '--concurrent-fragments',
    '8',
    '--http-chunk-size',
    '10M',
    '--retries',
    '3',
    '--fragment-retries',
    '3',
    '--socket-timeout',
    '12',
    ...getCommonYtDlpArgs(),
    ...getFfmpegLocationArgs(),
    '-f',
    formatSelector,
    ...(isAudio ? [] : ['--merge-output-format', 'mp4']),
    '-o',
    outputPath,
    sourceUrl,
  ]

  try {
    await runLimitedSubprocess(() =>
      execFileAsync(ytDlp, args, {
        timeout: 120000,
        maxBuffer: 5 * 1024 * 1024,
      }),
    )
  } catch (error) {
    throw mapYtDlpError(error)
  }
}

function formatDurationLabel(seconds) {
  const total = Math.round(Number(seconds) || 0)
  if (total <= 0) return ''
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

async function inspectPlaylistWithYtDlp(url, platform, limit = 12) {
  const ytDlp = resolveYtDlpPath()
  let stdout
  try {
    const result = await runLimitedSubprocess(() =>
      execFileAsync(
        ytDlp,
        [
          '--flat-playlist',
          '--dump-single-json',
          '--no-warnings',
          '--playlist-end',
          String(limit),
          '--socket-timeout',
          '10',
          ...getCommonYtDlpArgs(),
          url,
        ],
        { timeout: 22000, maxBuffer: 10 * 1024 * 1024 },
      ),
    )
    stdout = result.stdout
  } catch (error) {
    throw mapYtDlpError(error)
  }

  let info
  try {
    info = JSON.parse(stdout)
  } catch {
    const err = new Error('Unexpected response while loading profile/playlist.')
    err.status = 502
    throw err
  }

  const rawEntries = Array.isArray(info?.entries) ? info.entries : []
  const items = rawEntries
    .filter((e) => e && (isHttpUrl(e.url) || isHttpUrl(e.webpage_url) || e.id))
    .slice(0, limit)
    .map((e, idx) => {
      let itemUrl = e.webpage_url || e.url || ''
      if (!isHttpUrl(itemUrl) && platform?.id === 'youtube' && e.id) {
        itemUrl = `https://www.youtube.com/watch?v=${e.id}`
      }
      const thumbList = Array.isArray(e.thumbnails) ? e.thumbnails : []
      const bestThumb =
        (thumbList[thumbList.length - 1]?.url && isHttpUrl(thumbList[thumbList.length - 1].url)
          ? thumbList[thumbList.length - 1].url
          : '') ||
        (isHttpUrl(e.thumbnail) ? e.thumbnail : '') ||
        (platform?.id === 'youtube' && e.id ? `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg` : '')

      return {
        id: String(e.id || idx + 1),
        title: String(e.title || `${platform?.name || 'Media'} #${idx + 1}`).slice(0, 140),
        url: itemUrl,
        thumbnail: bestThumb,
        isVideo: true,
        type: /\/shorts\//i.test(itemUrl) ? 'Short' : 'Video',
        duration: formatDurationLabel(e.duration),
      }
    })
    .filter((item) => isHttpUrl(item.url))

  const thumbs = Array.isArray(info?.thumbnails) ? info.thumbnails : []
  const profileAvatar =
    (thumbs[thumbs.length - 1]?.url && isHttpUrl(thumbs[thumbs.length - 1].url)
      ? thumbs[thumbs.length - 1].url
      : '') ||
    items[0]?.thumbnail ||
    ''

  const name = String(info?.channel || info?.uploader || info?.title || `${platform?.name} Profile`).slice(0, 120)

  return {
    kind: 'profile',
    platform: platform?.name || 'Media',
    title: name,
    profile: {
      name,
      username: info?.uploader_id || info?.channel_id || '',
      bio: String(info?.description || '').slice(0, 260),
      avatar: profileAvatar,
      followers: info?.channel_follower_count || null,
      postsCount: info?.playlist_count || items.length,
      url: info?.webpage_url || url,
    },
    items,
  }
}

module.exports = {
  BROWSER_USER_AGENT,
  CHUNK_SIZE_BYTES,
  getStreamHeaders,
  isHttpUrl,
  unescapeEmbeddedUrl,
  decodeHtmlEntities,
  extractMetaContent,
  buildFormatList,
  extractFormats,
  inspectPublicPageFallback,
  inspectWithYtDlp,
  inspectPlaylistWithYtDlp,
  downloadWithYtDlp,
}
