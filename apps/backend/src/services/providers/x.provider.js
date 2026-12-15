const {
  BROWSER_USER_AGENT,
  isHttpUrl,
  buildFormatList,
  inspectWithYtDlp,
} = require('./ytdlp.shared')

function extractTweetId(url) {
  const match = String(url).match(/\/status\/(\d+)/i)
  return match ? match[1] : ''
}

function buildSyndicationToken(tweetId) {
  return ((Number(tweetId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')
}

function inferHeightFromVariantUrl(variantUrl) {
  const match = String(variantUrl).match(/\/vid\/(?:avc1\/)?(\d+)x(\d+)\//i)
  if (!match) return 0
  return Math.min(Number(match[1]), Number(match[2]))
}

async function inspectViaSyndication(url) {
  const tweetId = extractTweetId(url)
  if (!tweetId) return null

  const token = buildSyndicationToken(tweetId)
  const endpoint = `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&lang=en&token=${encodeURIComponent(token)}`

  const response = await fetch(endpoint, {
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(4500),
  })

  if (!response.ok) return null
  const data = await response.json().catch(() => null)
  if (!data || typeof data !== 'object') return null

  const mediaItems = Array.isArray(data.mediaDetails)
    ? data.mediaDetails
    : data.video
      ? [{ type: 'video', video_info: data.video, media_url_https: data.video.poster }]
      : []

  if (mediaItems.length === 0) return null

  const videoEntries = []
  const seenHeights = new Set()
  const images = []
  let primaryVideoUrl = ''

  for (const media of mediaItems) {
    if (media.media_url_https && isHttpUrl(media.media_url_https)) {
      images.push(media.media_url_https)
    }

    const variants = Array.isArray(media?.video_info?.variants)
      ? media.video_info.variants
      : Array.isArray(media?.variants)
        ? media.variants
        : []

    const mp4Variants = variants
      .filter((v) => /mp4/i.test(v?.content_type || v?.type || '') && isHttpUrl(v?.url || v?.src))
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))

    for (const v of mp4Variants) {
      const mediaUrl = v.url || v.src
      if (!primaryVideoUrl) primaryVideoUrl = mediaUrl
      const h = inferHeightFromVariantUrl(mediaUrl) || (videoEntries.length === 0 ? 720 : 360)
      if (seenHeights.has(h)) continue
      seenHeights.add(h)
      videoEntries.push({
        height: h,
        label: 'MP4',
        quality: `${h}p`,
        url: mediaUrl,
      })
    }
  }

  const formats = buildFormatList(videoEntries, {
    thumbnail: images[0] || '',
    extraImages: images,
    scaleDirectUrl: primaryVideoUrl,
    allowScale: Boolean(primaryVideoUrl),
  })

  if (formats.length === 0) return null

  const author = data.user?.name ? `${data.user.name}: ` : ''
  const rawText = String(data.text || '').replace(/https:\/\/t\.co\/\S+/g, '').trim()
  const title = `${author}${rawText}`.trim().slice(0, 180) || 'X / Twitter Media'

  return {
    title,
    thumbnail: images[0] || '',
    type: videoEntries.length > 0 ? 'video' : 'image',
    platform: 'X / Twitter',
    formats,
  }
}

async function inspect(url, platform) {
  try {
    const fastData = await inspectViaSyndication(url)
    if (fastData) return fastData
  } catch {
    // Fall back to yt-dlp below when tweet is age-gated or syndication misses
  }

  return inspectWithYtDlp(url, platform, { allowOgFallback: true })
}

module.exports = { inspect }
