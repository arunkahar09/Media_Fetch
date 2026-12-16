const {
  BROWSER_USER_AGENT,
  isHttpUrl,
  extractMetaContent,
  buildFormatList,
  inspectWithYtDlp,
} = require('./ytdlp.shared')

function findFirstVideoUrl(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 7) return ''
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = findFirstVideoUrl(item, depth + 1)
      if (found) return found
    }
    return ''
  }

  for (const key of ['videoUrl', 'mediaUrl', 'contentUrl']) {
    if (typeof obj[key] === 'string' && isHttpUrl(obj[key])) {
      return obj[key]
    }
  }
  if (obj.streamingMediaInfo?.prefixUrl && obj.streamingMediaInfo?.mediaUrl) {
    const combined = `${obj.streamingMediaInfo.prefixUrl}${obj.streamingMediaInfo.mediaUrl}`
    if (isHttpUrl(combined)) return combined
  }

  for (const val of Object.values(obj)) {
    const found = findFirstVideoUrl(val, depth + 1)
    if (found) return found
  }
  return ''
}

function isProfileUrl(url) {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '') || '/'
    if (/\/spotlight\//i.test(pathname) || /\/p\//i.test(pathname)) return false
    return /^\/(?:add|@)[^/]+$/i.test(pathname)
  } catch {
    return false
  }
}

async function inspectViaPage(url) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(5500),
  })

  if (!response.ok) return null
  const html = await response.text()

  let videoUrl = ''
  const nextDataMatch = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)
  if (nextDataMatch?.[1]) {
    try {
      const nextData = JSON.parse(nextDataMatch[1])
      videoUrl = findFirstVideoUrl(nextData)
    } catch {
      // Ignore JSON parse error
    }
  }

  if (!videoUrl) {
    const ogVideo =
      extractMetaContent(html, 'og:video:secure_url') ||
      extractMetaContent(html, 'og:video')
    if (isHttpUrl(ogVideo) && !/\/embed\//i.test(ogVideo)) {
      videoUrl = ogVideo
    }
  }

  if (!videoUrl && isProfileUrl(url)) {
    const err = new Error(
      'Snapchat profile links do not expose videos. Please paste a direct Spotlight link (snapchat.com/spotlight/...).',
    )
    err.status = 400
    throw err
  }

  const ogImage =
    extractMetaContent(html, 'og:image:secure_url') ||
    extractMetaContent(html, 'og:image')
  const ogTitle =
    extractMetaContent(html, 'og:title') ||
    extractMetaContent(html, 'twitter:title') ||
    'Snapchat Media'

  if (!videoUrl && !isHttpUrl(ogImage)) return null

  const videoEntries = videoUrl
    ? [{ height: 720, label: 'MP4', quality: 'HD', url: videoUrl }]
    : []

  const formats = buildFormatList(videoEntries, {
    thumbnail: isHttpUrl(ogImage) ? ogImage : '',
    scaleDirectUrl: videoUrl,
    allowScale: Boolean(videoUrl),
  })

  if (formats.length === 0) return null

  return {
    title: ogTitle.slice(0, 180) || 'Snapchat Media',
    thumbnail: isHttpUrl(ogImage) ? ogImage : '',
    type: videoUrl ? 'video' : 'image',
    platform: 'Snapchat',
    formats,
  }
}

async function inspect(url, platform) {
  try {
    const fastData = await inspectViaPage(url)
    if (fastData) return fastData
  } catch (err) {
    if (err?.status) throw err
    // Fall back to yt-dlp below if Snapchat blocks or obscures page JSON
  }

  return inspectWithYtDlp(url, platform, { allowOgFallback: true })
}

module.exports = { inspect }
