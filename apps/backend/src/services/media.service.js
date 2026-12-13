const fs = require('fs')
const fsp = require('fs/promises')
const os = require('os')
const path = require('path')
const { execFile } = require('child_process')
const { promisify } = require('util')

const execFileAsync = promisify(execFile)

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

const DOWNGRADE_QUALITY_TIERS = [480, 360, 220, 144, 80]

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

  // 1. Combined video+audio streams (max to lowest available native resolutions)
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

  // 2. Video-only / DASH streams -> merge with audio via yt-dlp + ffmpeg
  for (const item of videoOnlyOrUnknown) {
    const h = getVideoHeight(item)
    if (hasNearHeight(h)) continue
    const fmtId = item.format_id || 'bv*'
    videoEntries.push({
      height: h,
      label: 'MP4',
      quality: formatQuality(item, h),
      url: `ytdlp-merge://${encodeURIComponent(fmtId)}`,
    })
  }

  // 3. Fallback single URL if extractor omitted formats[]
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

  videoEntries.sort((a, b) => b.height - a.height)

  // 4. Generate downgraded lower-resolution options (down to 220p / 144p / 80p) below max
  const maxHeight = videoEntries[0]?.height || 0
  if (videoEntries.length > 0 && maxHeight > 0) {
    for (const tier of DOWNGRADE_QUALITY_TIERS) {
      if (tier >= maxHeight - 15) continue
      const alreadyCovered = videoEntries.some(
        (v) => v.height > 0 && Math.abs(v.height - tier) <= 25,
      )
      if (alreadyCovered) continue

      videoEntries.push({
        height: tier,
        label: 'MP4',
        quality: `${tier}p`,
        url: `ytdlp-scale://${tier}`,
      })
    }
    videoEntries.sort((a, b) => b.height - a.height)
  }

  const results = videoEntries.map(({ label, quality, url }) => ({
    label,
    quality,
    url,
  }))

  const audio = rawFormats
    .filter(isAudioOnlyFormat)
    .sort((a, b) => (b.abr || 0) - (a.abr || 0))[0]

  // 5. Audio options (MP3 via ffmpeg + direct M4A if available)
  if (results.length > 0 || audio) {
    results.push({
      label: 'MP3',
      quality: 'Audio',
      url: audio ? `ytdlp-audio://${encodeURIComponent(audio.url)}` : 'ytdlp-audio://mp3',
    })
  }

  if (audio) {
    const label = audio.ext ? String(audio.ext).toUpperCase() : 'M4A'
    const quality = audio.abr ? `${Math.round(audio.abr)}kbps` : 'Audio'
    results.push({ label, quality, url: audio.url })
  }

  // 6. Cover / thumbnail image download option
  if (isHttpUrl(info?.thumbnail || '')) {
    results.push({
      label: 'JPG',
      quality: 'Image',
      url: info.thumbnail,
    })
  }

  return results
}

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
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

async function inspectPublicPageFallback(url, platform) {
  if (/\.(jpe?g|png|webp|gif|mp4|mp3|m4a)(\?|$)/i.test(url)) {
    const extMatch = url.match(/\.(jpe?g|png|webp|gif|mp4|mp3|m4a)(?:\?|$)/i)
    const label = extMatch ? extMatch[1].toUpperCase().replace('JPEG', 'JPG') : 'MP4'
    return {
      title: `${platform.name} Media`,
      thumbnail: ['JPG', 'PNG', 'WEBP', 'GIF'].includes(label) ? url : '',
      type: label === 'MP3' || label === 'M4A' ? 'audio' : label === 'MP4' ? 'video' : 'image',
      platform: platform.name,
      formats: [{ label, quality: 'Original', url }],
    }
  }

  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(10000),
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

    const formats = []
    if (isHttpUrl(ogVideo) && !isEmbedVideo) {
      formats.push({ label: 'MP4', quality: 'HD', url: ogVideo })
    }
    if (!isEmbedVideo && isHttpUrl(ogImage)) {
      formats.push({ label: 'JPG', quality: 'Image', url: ogImage })
    }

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
    const err = new Error(
      'yt-dlp is not installed on the server. Install it (Windows: winget install yt-dlp.yt-dlp) and restart the backend.',
    )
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
    const err = new Error(
      'ffmpeg is required on the server to merge HD video/audio or convert MP3. Install it (Windows: winget install Gyan.FFmpeg) and restart.',
    )
    err.status = 503
    return err
  }

  if (/confirm you.?re not a bot|not a bot|too many requests|rate.?limit|http error 429/i.test(stderr)) {
    const err = new Error(
      'Platform blocked this server IP (bot check / rate limit). Run locally or configure YTDLP_COOKIES_BASE64 / YTDLP_PROXY on the server.',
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

async function inspectMedia(url, platform) {
  const ytDlp = resolveYtDlpPath()

  let stdout
  try {
    const result = await execFileAsync(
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
    )
    stdout = result.stdout
  } catch (error) {
    if (error?.code !== 'ENOENT' && platform?.id !== 'youtube') {
      const fallback = await inspectPublicPageFallback(url, platform)
      if (fallback) {
        return fallback
      }
    }
    throw mapYtDlpError(error)
  }

  let info
  try {
    info = JSON.parse(stdout)
  } catch {
    const fallback = await inspectPublicPageFallback(url, platform)
    if (fallback) return fallback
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
    const fallback = await inspectPublicPageFallback(url, platform)
    if (fallback) return fallback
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
    await execFileAsync(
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
    await execFileAsync(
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
    )
  } catch (error) {
    if (error?.code === 'ENOENT') {
      const err = new Error(
        'ffmpeg is required on the server to downgrade video quality. Install it (Windows: winget install Gyan.FFmpeg) and restart.',
      )
      err.status = 503
      throw err
    }
    const stderr = String(error?.stderr || error?.message || '')
    console.error('ffmpeg scale error:', stderr)
    throw error
  }
}

async function downloadWithYtDlp(sourceUrl, outputPath, options = {}) {
  const ytDlp = resolveYtDlpPath()
  const opts = typeof options === 'boolean' ? { isAudio: options } : options
  const {
    isAudio = false,
    mergeFormatId = '',
    extractMp3 = false,
    mp3SourceUrl = '',
    scaleHeight = 0,
    preferredHeight = 0,
  } = opts

  if (scaleHeight > 0) {
    const rawVideoPath = `${outputPath}.src.mp4`
    const srcSelector = `b[height>=${scaleHeight}][ext=mp4]/bv*[vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b`
    try {
      await execFileAsync(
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
    if (isHttpUrl(mp3SourceUrl)) {
      try {
        await convertToMp3WithFfmpeg(mp3SourceUrl, outputPath)
        return
      } catch (err) {
        if (err?.status === 404 || err?.status === 503) throw err
        // Fall back to yt-dlp source download below
      }
    }

    const rawAudioPath = `${outputPath}.src`
    try {
      await execFileAsync(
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
    await execFileAsync(ytDlp, args, {
      timeout: 120000,
      maxBuffer: 5 * 1024 * 1024,
    })
  } catch (error) {
    throw mapYtDlpError(error)
  }
}

module.exports = { inspectMedia, downloadWithYtDlp }
