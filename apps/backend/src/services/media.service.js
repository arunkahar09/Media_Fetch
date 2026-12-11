const fs = require('fs')
const fsp = require('fs/promises')
const path = require('path')
const { execFile } = require('child_process')
const { promisify } = require('util')

const execFileAsync = promisify(execFile)

function resolveFfmpegPath() {
  if (process.env.FFMPEG_PATH?.trim()) {
    return process.env.FFMPEG_PATH.trim()
  }
  return 'ffmpeg'
}

function getProxyArgs() {
  const proxyUrl = process.env.YTDLP_PROXY?.trim()
  return proxyUrl ? ['--proxy', proxyUrl] : []
}

function resolveYtDlpPath() {
  if (process.env.YTDLP_PATH?.trim()) {
    return process.env.YTDLP_PATH.trim()
  }

  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const wingetBase = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet')
    const wingetLink = path.join(wingetBase, 'Links', 'yt-dlp.exe')
    if (fs.existsSync(wingetLink)) {
      return wingetLink
    }

    const packagesDir = path.join(wingetBase, 'Packages')
    if (fs.existsSync(packagesDir)) {
      const pkgFolder = fs
        .readdirSync(packagesDir)
        .find((name) => name.startsWith('yt-dlp.yt-dlp'))
      if (pkgFolder) {
        const pkgBin = path.join(packagesDir, pkgFolder, 'yt-dlp.exe')
        if (fs.existsSync(pkgBin)) {
          return pkgBin
        }
      }
    }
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

function formatQuality(item) {
  if (item.height) return `${item.height}p`
  if (item.format_note) return String(item.format_note).slice(0, 40)
  if (item.resolution && item.resolution !== 'audio only') {
    return String(item.resolution).slice(0, 40)
  }
  return 'Standard'
}

function extractFormats(info) {
  const rawFormats = Array.isArray(info?.formats) ? info.formats : []
  const results = []
  const seenKeys = new Set()

  // 1. Direct combined video+audio streams (fast streaming, already has audio)
  const combined = rawFormats
    .filter(
      (f) =>
        isHttpUrl(f?.url) &&
        f.vcodec &&
        f.vcodec !== 'none' &&
        f.acodec &&
        f.acodec !== 'none',
    )
    .sort((a, b) => {
      const aMp4 = a.ext === 'mp4' ? 1 : 0
      const bMp4 = b.ext === 'mp4' ? 1 : 0
      if (aMp4 !== bMp4) return bMp4 - aMp4
      return (b.height || 0) - (a.height || 0)
    })

  for (const item of combined) {
    const label = item.ext ? String(item.ext).toUpperCase() : 'MP4'
    const quality = formatQuality(item)
    const key = `${label}-${quality}`
    if (seenKeys.has(key)) continue
    seenKeys.add(key)

    results.push({ label, quality, url: item.url })
    if (results.length >= 3) break
  }

  // 2. Video-only HD streams (Instagram DASH / YouTube 1080p+) -> merge with audio via yt-dlp + ffmpeg
  const videoOnly = rawFormats
    .filter(
      (f) =>
        isHttpUrl(f?.url) &&
        f.vcodec &&
        f.vcodec !== 'none' &&
        (!f.acodec || f.acodec === 'none'),
    )
    .sort((a, b) => (b.height || 0) - (a.height || 0))

  const topCombinedHeight = combined[0]?.height || 0
  if (videoOnly[0] && (results.length === 0 || (videoOnly[0].height || 0) > topCombinedHeight)) {
    const quality = formatQuality(videoOnly[0])
    const key = `MP4-${quality}`
    if (!seenKeys.has(key)) {
      seenKeys.add(key)
      const fmtId = videoOnly[0].format_id || 'bv*'
      results.unshift({
        label: 'MP4',
        quality,
        url: `ytdlp-merge://${encodeURIComponent(fmtId)}`,
      })
    }
  } else if (results.length === 0 && isHttpUrl(info?.url)) {
    results.push({
      label: info.ext ? String(info.ext).toUpperCase() : 'MP4',
      quality: info.height ? `${info.height}p` : 'HD',
      url: info.url,
    })
  }

  const audio = rawFormats
    .filter(
      (f) =>
        isHttpUrl(f?.url) &&
        f.acodec &&
        f.acodec !== 'none' &&
        (!f.vcodec || f.vcodec === 'none'),
    )
    .sort((a, b) => (b.abr || 0) - (a.abr || 0))[0]

  // 3. Audio options (MP3 via ffmpeg + direct M4A if available)
  const hasVideo = results.some((r) => r.label !== 'JPG' && r.label !== 'PNG')
  if (hasVideo || audio) {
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

  // 4. Cover / thumbnail image download option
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
    const ogImage =
      extractMetaContent(html, 'og:image:secure_url') ||
      extractMetaContent(html, 'og:image')
    const ogTitle =
      extractMetaContent(html, 'og:title') ||
      extractMetaContent(html, 'twitter:title') ||
      `${platform.name} Media`

    const formats = []
    if (isHttpUrl(ogVideo)) {
      formats.push({ label: 'MP4', quality: 'HD', url: ogVideo })
    }
    if (isHttpUrl(ogImage)) {
      formats.push({ label: 'JPG', quality: 'Image', url: ogImage })
    }

    if (formats.length === 0) return null

    return {
      title: ogTitle.slice(0, 180) || `${platform.name} Media`,
      thumbnail: isHttpUrl(ogImage) ? ogImage : '',
      type: isHttpUrl(ogVideo) ? 'video' : 'image',
      platform: platform.name,
      formats,
    }
  } catch {
    return null
  }
}

function mapYtDlpError(error) {
  if (error?.code === 'ENOENT') {
    const err = new Error('yt-dlp is not installed on the server.')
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
        '--socket-timeout',
        '10',
        ...getProxyArgs(),
        url,
      ],
      { timeout: 25000, maxBuffer: 10 * 1024 * 1024 },
    )
    stdout = result.stdout
  } catch (error) {
    const fallback = await inspectPublicPageFallback(url, platform)
    if (fallback) {
      return fallback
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

async function downloadWithYtDlp(sourceUrl, outputPath, options = {}) {
  const ytDlp = resolveYtDlpPath()
  const opts = typeof options === 'boolean' ? { isAudio: options } : options
  const {
    isAudio = false,
    mergeFormatId = '',
    extractMp3 = false,
    mp3SourceUrl = '',
  } = opts

  if (extractMp3) {
    if (isHttpUrl(mp3SourceUrl)) {
      try {
        await convertToMp3WithFfmpeg(mp3SourceUrl, outputPath)
        return
      } catch (err) {
        if (err?.status === 404) throw err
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
          ...getProxyArgs(),
          '-f',
          'ba/b',
          '-o',
          rawAudioPath,
          sourceUrl,
        ],
        { timeout: 90000, maxBuffer: 5 * 1024 * 1024 },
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
    : mergeFormatId
      ? `${mergeFormatId}+ba[ext=m4a]/${mergeFormatId}+ba/bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b`
      : 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b'

  const args = [
    '--no-playlist',
    '--no-warnings',
    '--force-overwrites',
    ...getProxyArgs(),
    '-f',
    formatSelector,
    ...(isAudio ? [] : ['--merge-output-format', 'mp4']),
    '-o',
    outputPath,
    sourceUrl,
  ]

  try {
    await execFileAsync(ytDlp, args, {
      timeout: 90000,
      maxBuffer: 5 * 1024 * 1024,
    })
  } catch (error) {
    throw mapYtDlpError(error)
  }
}

module.exports = { inspectMedia, downloadWithYtDlp }
