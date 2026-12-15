const {
  extractFormats,
  isHttpUrl,
  inspectWithYtDlp,
} = require('./ytdlp.shared')

function extractYouTubeVideoId(urlString) {
  try {
    const parsed = new URL(urlString)
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase()
    if (host === 'youtu.be') {
      return parsed.pathname.split('/').filter(Boolean)[0] || ''
    }
    if (parsed.searchParams.get('v')) {
      return parsed.searchParams.get('v')
    }
    const parts = parsed.pathname.split('/').filter(Boolean)
    if (['shorts', 'live', 'embed', 'v'].includes(parts[0]) && parts[1]) {
      return parts[1]
    }
    return ''
  } catch {
    return ''
  }
}

function mapInnerTubeFormat(f) {
  const mime = String(f?.mimeType || '')
  const extMatch = mime.match(/(?:video|audio)\/([a-z0-9]+)/i)
  const codecMatch = mime.match(/codecs="([^"]+)"/i)
  const codecs = codecMatch ? codecMatch[1] : ''
  const hasVideo = mime.startsWith('video/')
  const hasAudio = mime.startsWith('audio/') || codecs.includes(',')

  return {
    format_id: String(f.itag || ''),
    url: f.url,
    ext: extMatch ? extMatch[1].replace('mp4', hasVideo ? 'mp4' : 'm4a') : hasVideo ? 'mp4' : 'm4a',
    width: f.width,
    height: f.height,
    vcodec: hasVideo ? codecs.split(',')[0].trim() : 'none',
    acodec: hasAudio ? (codecs.includes(',') ? codecs.split(',')[1].trim() : codecs || 'mp4a') : 'none',
    abr: f.averageBitrate ? f.averageBitrate / 1000 : f.bitrate ? f.bitrate / 1000 : undefined,
    tbr: f.bitrate ? f.bitrate / 1000 : undefined,
    format_note: f.qualityLabel || f.quality || '',
  }
}

async function inspectViaInnerTube(url) {
  const videoId = extractYouTubeVideoId(url)
  if (!videoId) return null

  const response = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'com.google.android.apps.youtube.vr.oculus/1.57.29 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    },
    body: JSON.stringify({
      videoId,
      context: {
        client: {
          clientName: 'ANDROID_VR',
          clientVersion: '1.57.29',
          androidSdkVersion: 32,
          hl: 'en',
          gl: 'US',
        },
      },
      contentCheckOk: true,
      racyCheckOk: true,
    }),
    signal: AbortSignal.timeout(5500),
  })

  if (!response.ok) return null
  const data = await response.json().catch(() => null)
  if (data?.playabilityStatus?.status !== 'OK') return null

  const rawStreams = [
    ...(Array.isArray(data?.streamingData?.formats) ? data.streamingData.formats : []),
    ...(Array.isArray(data?.streamingData?.adaptiveFormats) ? data.streamingData.adaptiveFormats : []),
  ].filter((f) => isHttpUrl(f?.url))

  if (rawStreams.length === 0) return null

  const thumbs = data?.videoDetails?.thumbnail?.thumbnails || []
  const bestThumb = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

  const syntheticInfo = {
    title: data?.videoDetails?.title || 'YouTube Video',
    thumbnail: isHttpUrl(bestThumb) ? bestThumb : '',
    formats: rawStreams.map(mapInnerTubeFormat),
  }

  const formats = extractFormats(syntheticInfo)
  if (formats.length === 0) return null

  return {
    title: String(syntheticInfo.title).trim().slice(0, 180) || 'YouTube Video',
    thumbnail: syntheticInfo.thumbnail,
    type: formats[0]?.label === 'M4A' || formats[0]?.label === 'MP3' ? 'audio' : 'video',
    platform: 'YouTube',
    formats,
  }
}

async function inspect(url, platform) {
  try {
    const fastData = await inspectViaInnerTube(url)
    if (fastData) return fastData
  } catch {
    // Fall back to yt-dlp when YouTube requires signature solving or cookies
  }

  return inspectWithYtDlp(url, platform, { allowOgFallback: false })
}

module.exports = { inspect }
