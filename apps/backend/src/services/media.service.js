const fs = require('fs')
const fsp = require('fs/promises')
const path = require('path')
const { execFile } = require('child_process')
const { promisify } = require('util')

const execFileAsync = promisify(execFile)

function findWinGetBinary(packagePrefix, exeName) {
  if (process.platform !== 'win32') return null

  const localAppData =
    process.env.LOCALAPPDATA ||
    (process.env.USERPROFILE
      ? path.join(process.env.USERPROFILE, 'AppData', 'Local')
      : '')
  if (!localAppData) return null

  const wingetBase = path.join(localAppData, 'Microsoft', 'WinGet')
  const wingetLink = path.join(wingetBase, 'Links', exeName)
  if (fs.existsSync(wingetLink)) {
    return wingetLink
  }

  const packagesDir = path.join(wingetBase, 'Packages')
  if (!fs.existsSync(packagesDir)) return null

  const pkgFolder = fs
    .readdirSync(packagesDir)
    .find((name) => name.startsWith(packagePrefix))
  if (!pkgFolder) return null

  const pkgRoot = path.join(packagesDir, pkgFolder)
  const directBin = path.join(pkgRoot, exeName)
  if (fs.existsSync(directBin)) {
    return directBin
  }

  // Some WinGet packages (e.g. Gyan.FFmpeg) nest binaries under <version>/bin/
  for (const entry of fs.readdirSync(pkgRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const nestedBin = path.join(pkgRoot, entry.name, 'bin', exeName)
    if (fs.existsSync(nestedBin)) {
      return nestedBin
    }
  }

  return null
}

function resolveFfmpegPath() {
  if (process.env.FFMPEG_PATH?.trim()) {
    return process.env.FFMPEG_PATH.trim()
  }
  return findWinGetBinary('Gyan.FFmpeg', 'ffmpeg.exe') || 'ffmpeg'
}

function getProxyArgs() {
  const proxyUrl = process.env.YTDLP_PROXY?.trim()
  return proxyUrl ? ['--proxy', proxyUrl] : []
}

function resolveYtDlpPath() {
  if (process.env.YTDLP_PATH?.trim()) {
    return process.env.YTDLP_PATH.trim()
  }
  return findWinGetBinary('yt-dlp.yt-dlp', 'yt-dlp.exe') || 'yt-dlp'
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

function inferLabelFromMedia(item, mediaUrl) {
  const raw = String(
    item?.label || item?.ext || item?.extension || item?.type || '',
  )
    .trim()
    .toUpperCase()

  if (raw.includes('MP3')) return 'MP3'
  if (raw.includes('M4A')) return 'M4A'
  if (raw.includes('AUDIO')) return 'MP3'
  if (raw.includes('PNG')) return 'PNG'
  if (raw.includes('WEBP')) return 'WEBP'
  if (raw.includes('GIF')) return 'GIF'
  if (raw.includes('JPG') || raw.includes('JPEG') || raw.includes('IMAGE')) {
    return 'JPG'
  }
  if (raw.includes('MP4') || raw.includes('VIDEO')) return 'MP4'

  const pathOnly = String(mediaUrl || '').split('?')[0].toLowerCase()
  if (pathOnly.endsWith('.mp3')) return 'MP3'
  if (pathOnly.endsWith('.m4a')) return 'M4A'
  if (pathOnly.endsWith('.png')) return 'PNG'
  if (pathOnly.endsWith('.webp')) return 'WEBP'
  if (pathOnly.endsWith('.gif')) return 'GIF'
  if (pathOnly.endsWith('.jpg') || pathOnly.endsWith('.jpeg')) return 'JPG'
  return 'MP4'
}

function normalizeApifyItems(items, platform) {
  const list = Array.isArray(items) ? items : items ? [items] : []
  const first = list[0]
  if (!first || typeof first !== 'object') return null

  const formats = []
  const seenUrls = new Set()
  const addFormat = (label, quality, mediaUrl) => {
    if (!isHttpUrl(mediaUrl) || /\/embed\//i.test(mediaUrl) || seenUrls.has(mediaUrl)) {
      return
    }
    seenUrls.add(mediaUrl)
    formats.push({
      label,
      quality: String(quality || '').slice(0, 60),
      url: mediaUrl,
    })
  }

  for (const rawItem of list) {
    const item =
      rawItem?.data && typeof rawItem.data === 'object' ? rawItem.data : rawItem

    const nested =
      (Array.isArray(item?.medias) && item.medias) ||
      (Array.isArray(item?.formats) && item.formats) ||
      (Array.isArray(item?.links) && item.links) ||
      (Array.isArray(item?.downloads) && item.downloads) ||
      []

    for (const entry of nested) {
      const mediaUrl =
        entry?.direct_url || entry?.url || entry?.download_url || entry?.link || ''
      if (!isHttpUrl(mediaUrl)) continue
      addFormat(
        inferLabelFromMedia(entry, mediaUrl),
        entry?.quality || entry?.resolution || entry?.type || 'HD',
        mediaUrl,
      )
    }

    const directMedia =
      item?.direct_url ||
      item?.download_url ||
      item?.video_url ||
      item?.media_url ||
      ''
    if (isHttpUrl(directMedia)) {
      addFormat(
        inferLabelFromMedia(item, directMedia),
        item?.quality || 'HD',
        directMedia,
      )
    }

    if (Array.isArray(item?.images)) {
      for (const img of item.images) {
        const imgUrl = typeof img === 'string' ? img : img?.url || img?.direct_url
        if (isHttpUrl(imgUrl)) {
          addFormat(inferLabelFromMedia({ type: 'image' }, imgUrl), 'Image', imgUrl)
        }
      }
    }

    if (isHttpUrl(item?.image_url || '')) {
      addFormat('JPG', 'Image', item.image_url)
    }
  }

  if (formats.length === 0) return null

  const firstVideo = formats.find((f) => f.label === 'MP4')
  const hasMp3 = formats.some((f) => f.label === 'MP3')
  if (firstVideo && !hasMp3) {
    formats.push({
      label: 'MP3',
      quality: 'Audio',
      url: `ytdlp-audio://${encodeURIComponent(firstVideo.url)}`,
    })
  }

  const thumbnail = isHttpUrl(first?.thumbnail || first?.cover || '')
    ? first.thumbnail || first.cover
    : ''

  if (thumbnail && !formats.some((f) => f.url === thumbnail)) {
    formats.push({ label: 'JPG', quality: 'Image', url: thumbnail })
  }

  const title = String(
    first?.title || first?.caption || first?.description || `${platform.name} Media`,
  )
    .trim()
    .slice(0, 180)

  const primaryType =
    formats[0]?.label === 'JPG' ||
    formats[0]?.label === 'PNG' ||
    formats[0]?.label === 'WEBP'
      ? 'image'
      : formats[0]?.label === 'MP3' || formats[0]?.label === 'M4A'
        ? 'audio'
        : 'video'

  return {
    title: title || `${platform.name} Media`,
    thumbnail,
    type: primaryType,
    platform: platform.name,
    formats,
  }
}

async function inspectWithApify(url, platform) {
  const token = process.env.APIFY_TOKEN?.trim()
  if (!token) return null

  const actorId = (
    process.env.APIFY_ACTOR_ID?.trim() || 'easyapi~all-in-one-media-downloader'
  ).replace('/', '~')

  const endpoint = `https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/run-sync-get-dataset-items`

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ link: url }),
    signal: AbortSignal.timeout(45000),
  })

  const raw = await response.json().catch(() => null)
  if (!response.ok) {
    const errMsg = raw?.error?.message || `Apify HTTP ${response.status}`
    throw new Error(errMsg)
  }

  const normalized = normalizeApifyItems(raw, platform)
  if (!normalized) {
    const firstErr = Array.isArray(raw) ? raw[0]?.error || raw[0]?.message : ''
    throw new Error(firstErr || 'Apify returned no downloadable media')
  }

  return normalized
}

async function inspectMedia(url, platform) {
  let apifyError = null
  if (process.env.APIFY_TOKEN?.trim()) {
    try {
      const apifyResult = await inspectWithApify(url, platform)
      if (apifyResult) return apifyResult
    } catch (apifyErr) {
      apifyError = apifyErr
      console.error('Apify inspect error:', apifyErr.message)
    }
  }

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
    if (apifyError && /401|402|403|token|limit|credit|paid|permission/i.test(apifyError.message)) {
      const err = new Error(`Apify error: ${apifyError.message}`)
      err.status = 502
      throw err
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
