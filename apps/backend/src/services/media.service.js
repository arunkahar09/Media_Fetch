const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')
const { promisify } = require('util')

const execFileAsync = promisify(execFile)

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
    if (results.length >= 4) break
  }

  if (results.length === 0) {
    const videoOnly = rawFormats
      .filter((f) => isHttpUrl(f?.url) && f.vcodec && f.vcodec !== 'none')
      .sort((a, b) => (b.height || 0) - (a.height || 0))

    if (videoOnly[0]) {
      results.push({
        label: videoOnly[0].ext ? String(videoOnly[0].ext).toUpperCase() : 'MP4',
        quality: formatQuality(videoOnly[0]),
        url: videoOnly[0].url,
      })
    } else if (isHttpUrl(info?.url)) {
      results.push({
        label: info.ext ? String(info.ext).toUpperCase() : 'MP4',
        quality: info.height ? `${info.height}p` : 'HD',
        url: info.url,
      })
    }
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

  if (audio) {
    const label = audio.ext ? String(audio.ext).toUpperCase() : 'M4A'
    const quality = audio.abr ? `${Math.round(audio.abr)}kbps` : 'Audio'
    results.push({ label, quality, url: audio.url })
  }

  return results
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

  const stderr = String(error?.stderr || error?.message || '')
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
        url,
      ],
      { timeout: 25000, maxBuffer: 10 * 1024 * 1024 },
    )
    stdout = result.stdout
  } catch (error) {
    throw mapYtDlpError(error)
  }

  let info
  try {
    info = JSON.parse(stdout)
  } catch {
    const err = new Error('Unexpected response from media extractor.')
    err.status = 502
    throw err
  }

  const formats = extractFormats(info)
  if (formats.length === 0) {
    const err = new Error(
      'No downloadable media found. The content may be private or restricted.',
    )
    err.status = 404
    throw err
  }

  const title = String(info?.title || `${platform.name} Media`)
    .trim()
    .slice(0, 180)

  const thumbnail = isHttpUrl(info?.thumbnail || '') ? info.thumbnail : ''

  return {
    title: title || `${platform.name} Media`,
    thumbnail,
    type: formats[0]?.label === 'M4A' || formats[0]?.label === 'MP3' ? 'audio' : 'video',
    platform: platform.name,
    formats,
  }
}

async function downloadWithYtDlp(sourceUrl, outputPath, isAudio = false) {
  const ytDlp = resolveYtDlpPath()
  const formatSelector = isAudio ? 'ba[ext=m4a]/ba/b' : 'b[ext=mp4]/b'

  try {
    await execFileAsync(
      ytDlp,
      [
        '--no-playlist',
        '--no-warnings',
        '--force-overwrites',
        '-f',
        formatSelector,
        '-o',
        outputPath,
        sourceUrl,
      ],
      { timeout: 60000, maxBuffer: 5 * 1024 * 1024 },
    )
  } catch (error) {
    throw mapYtDlpError(error)
  }
}

module.exports = { inspectMedia, downloadWithYtDlp }
