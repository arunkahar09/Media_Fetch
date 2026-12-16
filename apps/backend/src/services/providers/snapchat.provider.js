const {
  BROWSER_USER_AGENT,
  isHttpUrl,
  extractMetaContent,
  buildFormatList,
  inspectWithYtDlp,
  inspectPlaylistWithYtDlp,
  probeMediaDimensions,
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

async function inspectViaPage(url, options = {}) {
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
    const ogImage =
      extractMetaContent(html, 'og:image:secure_url') ||
      extractMetaContent(html, 'og:image')
    const ogTitle =
      extractMetaContent(html, 'og:title') ||
      extractMetaContent(html, 'twitter:title') ||
      'Snapchat Profile'
    const ogDesc = extractMetaContent(html, 'og:description')

    return {
      kind: 'profile',
      platform: 'Snapchat',
      title: ogTitle.slice(0, 120),
      profile: {
        name: ogTitle.slice(0, 120),
        username: '',
        bio: ogDesc.slice(0, 260),
        avatar: isHttpUrl(ogImage) ? ogImage : '',
        followers: null,
        postsCount: null,
        url,
      },
      items: [],
      note: 'Snapchat profiles only share public profile info and avatar. Paste a direct Spotlight URL (snapchat.com/spotlight/...) to download videos.',
    }
  }

  const ogImage =
    extractMetaContent(html, 'og:image:secure_url') ||
    extractMetaContent(html, 'og:image')
  const ogTitle =
    extractMetaContent(html, 'og:title') ||
    extractMetaContent(html, 'twitter:title') ||
    'Snapchat Media'

  if (!videoUrl && !isHttpUrl(ogImage)) return null

  const dims = videoUrl ? await probeMediaDimensions(videoUrl) : null
  const videoEntries = videoUrl
    ? [{
        height: dims?.shortSide || 0,
        width: dims?.width || null,
        codec: dims?.codec || null,
        label: 'MP4',
        quality: dims ? `${dims.shortSide}p (${dims.width}×${dims.height})` : 'Original',
        url: videoUrl,
      }]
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

async function inspect(url, platform, options = {}) {
  try {
    const fastData = await inspectViaPage(url, options)
    if (fastData && !(fastData.kind === 'profile' && fastData.items.length === 0)) return fastData
    if (fastData?.kind === 'profile') {
      try {
        const playlist = await inspectPlaylistWithYtDlp(url, platform, options)
        if (playlist.items.length) return playlist
      } catch {}
      return fastData
    }
  } catch (err) {
    if (err?.status) throw err
    // Fall back to yt-dlp below if Snapchat blocks or obscures page JSON
  }

  return inspectWithYtDlp(url, platform, { allowOgFallback: true })
}

module.exports = { inspect }
