const {
  BROWSER_USER_AGENT,
  isHttpUrl,
  unescapeEmbeddedUrl,
  decodeHtmlEntities,
  extractMetaContent,
  buildFormatList,
  inspectWithYtDlp,
} = require('./ytdlp.shared')

function extractShortcode(url) {
  const match = String(url).match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i)
  return match ? match[1] : ''
}

async function resolveShareUrl(url) {
  if (!/instagram\.com\/share\//i.test(url)) return url
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
    })
    return res.url || url
  } catch {
    return url
  }
}

function collectMatches(text, regex) {
  const out = []
  let match
  while ((match = regex.exec(text)) !== null) {
    const cleaned = unescapeEmbeddedUrl(match[1])
    if (isHttpUrl(cleaned) && !out.includes(cleaned)) {
      out.push(cleaned)
    }
  }
  return out
}

async function inspectViaEmbed(canonicalUrl) {
  const shortcode = extractShortcode(canonicalUrl)
  if (!shortcode) return null

  const embedUrl = `https://www.instagram.com/p/${shortcode}/embed/captioned/`
  const response = await fetch(embedUrl, {
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: 'https://www.instagram.com/',
    },
    signal: AbortSignal.timeout(5500),
  })

  if (!response.ok) return null
  const html = await response.text()

  // Extract combined H.264 MP4 stream(s) (Instagram embed serves video+audio together)
  const videoUrls = [
    ...collectMatches(html, /"video_url"\s*:\s*"([^"]+)"/g),
    ...collectMatches(html, /<video[^>]+src=["']([^"']+)["']/gi),
  ]

  const displayUrls = [
    ...collectMatches(html, /"display_url"\s*:\s*"([^"]+)"/g),
    ...collectMatches(html, /"thumbnail_src"\s*:\s*"([^"]+)"/g),
    ...collectMatches(html, /<img[^>]+class=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]+src=["']([^"']+)["']/gi),
  ]

  if (videoUrls.length === 0 && displayUrls.length === 0) {
    return null
  }

  let height = 720
  const dimMatch = html.match(/"dimensions"\s*:\s*\{\s*"height"\s*:\s*(\d+)\s*,\s*"width"\s*:\s*(\d+)/)
  if (dimMatch) {
    const h = Number(dimMatch[1])
    const w = Number(dimMatch[2])
    if (h > 0 && w > 0) height = Math.min(h, w)
  }

  let title = 'Instagram Media'
  const captionMatch =
    html.match(/"edge_media_to_caption".*?"text"\s*:\s*"((?:\\.|[^"\\])*)"/) ||
    html.match(/class=["'][^"']*Caption[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)

  if (captionMatch?.[1]) {
    const rawCaption = captionMatch[1]
      .replace(/<[^>]+>/g, ' ')
      .replace(/\\n/g, ' ')
      .replace(/\\"/g, '"')
    const cleaned = decodeHtmlEntities(rawCaption).replace(/\s+/g, ' ').trim()
    if (cleaned) title = cleaned.slice(0, 180)
  } else {
    const ogTitle = extractMetaContent(html, 'og:title')
    if (ogTitle) title = ogTitle.slice(0, 180)
  }

  const thumbnail = displayUrls[0] || ''
  const primaryVideo = videoUrls[0] || ''

  const videoEntries = primaryVideo
    ? [{ height, label: 'MP4', quality: `${height}p`, url: primaryVideo }]
    : []

  const formats = buildFormatList(videoEntries, {
    thumbnail,
    extraImages: displayUrls,
    scaleDirectUrl: primaryVideo,
    allowScale: Boolean(primaryVideo),
  })

  if (formats.length === 0) return null

  return {
    title,
    thumbnail,
    type: primaryVideo ? 'video' : 'image',
    platform: 'Instagram',
    formats,
  }
}

async function inspect(url, platform) {
  const canonicalUrl = await resolveShareUrl(url)

  try {
    const embedData = await inspectViaEmbed(canonicalUrl)
    if (embedData) return embedData
  } catch {
    // Fall back to yt-dlp below when embed is blocked or unsupported (e.g. stories)
  }

  return inspectWithYtDlp(canonicalUrl, platform, { allowOgFallback: true })
}

module.exports = { inspect }
