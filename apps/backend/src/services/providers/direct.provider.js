const path = require('path')
const { BROWSER_USER_AGENT, buildFormatList, isHttpUrl, probeMediaDimensions } = require('./ytdlp.shared')

const EXT_TO_LABEL = {
  mp4: 'MP4',
  mov: 'MOV',
  webm: 'WEBM',
  mkv: 'MKV',
  mp3: 'MP3',
  m4a: 'M4A',
  aac: 'M4A',
  ogg: 'OGG',
  wav: 'WAV',
  jpg: 'JPG',
  jpeg: 'JPG',
  png: 'PNG',
  webp: 'WEBP',
  gif: 'GIF',
}

function labelFromContentType(contentType) {
  const ct = String(contentType || '').toLowerCase()
  if (ct.includes('video/mp4')) return 'MP4'
  if (ct.includes('video/webm')) return 'WEBM'
  if (ct.includes('video/quicktime')) return 'MOV'
  if (ct.includes('audio/mpeg') || ct.includes('audio/mp3')) return 'MP3'
  if (ct.includes('audio/mp4') || ct.includes('audio/m4a') || ct.includes('audio/aac')) return 'M4A'
  if (ct.includes('image/jpeg')) return 'JPG'
  if (ct.includes('image/png')) return 'PNG'
  if (ct.includes('image/webp')) return 'WEBP'
  if (ct.includes('image/gif')) return 'GIF'
  return ''
}

function extractFileTitle(url) {
  try {
    const pathname = new URL(url).pathname
    const base = path.basename(pathname).replace(/\.[a-z0-9]{2,5}$/i, '')
    const decoded = decodeURIComponent(base).replace(/[_-]+/g, ' ').trim()
    return decoded ? decoded.slice(0, 120) : 'Direct Media'
  } catch {
    return 'Direct Media'
  }
}

async function inspect(url, platform) {
  if (!isHttpUrl(url)) {
    const err = new Error('Invalid direct media URL.')
    err.status = 400
    throw err
  }

  let extMatch = null
  try {
    extMatch = new URL(url).pathname.match(/\.([a-z0-9]{2,5})$/i)
  } catch {
    extMatch = null
  }
  let label = extMatch ? EXT_TO_LABEL[extMatch[1].toLowerCase()] || '' : ''

  // Lightweight HEAD probe to confirm reachability and MIME type (no yt-dlp spawned)
  try {
    const headRes = await fetch(url, {
      method: 'HEAD',
      headers: { 'User-Agent': BROWSER_USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(5000),
    })

    if (!headRes.ok && headRes.status !== 405 && headRes.status !== 403) {
      const err = new Error(`Direct media URL returned HTTP ${headRes.status}.`)
      err.status = headRes.status === 404 ? 404 : 502
      throw err
    }

    const mimeLabel = labelFromContentType(headRes.headers.get('content-type'))
    if (!label && mimeLabel) label = mimeLabel
  } catch (err) {
    if (err?.status) throw err
  }

  if (!label) label = 'MP4'

  const isImage = ['JPG', 'PNG', 'WEBP', 'GIF'].includes(label)
  const isAudio = ['MP3', 'M4A', 'OGG', 'WAV'].includes(label)

  let formats
  if (isImage) {
    formats = [{ label, quality: 'Original', url }]
  } else if (isAudio) {
    formats = [{ label, quality: 'Audio', url }]
  } else {
    const dims = await probeMediaDimensions(url)
    formats = buildFormatList(
      [{
        height: dims?.shortSide || 0,
        width: dims?.width || null,
        codec: dims?.codec || null,
        label,
        quality: dims ? `${dims.shortSide}p (${dims.width}×${dims.height})` : 'Original',
        url,
      }],
      { scaleDirectUrl: url, allowScale: Boolean(dims) },
    )
  }

  return {
    title: extractFileTitle(url),
    thumbnail: isImage ? url : '',
    type: isImage ? 'image' : isAudio ? 'audio' : 'video',
    platform: platform?.name || 'Direct Link',
    formats,
  }
}

module.exports = { inspect }
