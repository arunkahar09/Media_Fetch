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

function isProfileUrl(url) {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '') || '/'
    if (pathname === '/') return true
    if (/^\/(?:p|reel|reels|tv|stories|share)\//i.test(pathname)) return false
    if (/^\/[^/]+\/(?:p|reel|tv)\//i.test(pathname)) return false
    return /^\/[A-Za-z0-9._]+(?:\/(?:reels|tagged|channel))?$/i.test(pathname)
  } catch {
    return false
  }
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
    if (
      isHttpUrl(cleaned) &&
      !/s150x150|profile_pic|static\.cdninstagram\.com/i.test(cleaned) &&
      !out.includes(cleaned)
    ) {
      out.push(cleaned)
    }
  }
  return out
}

function extractEmbedMedia(html) {
  const videoUrls = [
    ...collectMatches(html, /"video_url"\s*:\s*"([^"]+)"/g),
    ...collectMatches(html, /<video[^>]+src=["']([^"']+)["']/gi),
  ]

  const displayUrls = [
    ...collectMatches(html, /"display_url"\s*:\s*"([^"]+)"/g),
    ...collectMatches(html, /"thumbnail_src"\s*:\s*"([^"]+)"/g),
    ...collectMatches(html, /<img[^>]+class=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]+src=["']([^"']+)["']/gi),
    ...collectMatches(html, /<img[^>]+src=["']([^"']+)["'][^>]+class=["'][^"']*EmbeddedMediaImage[^"']*["']/gi),
  ]

  return { videoUrls, displayUrls }
}

async function fetchInstagramHtml(targetUrl) {
  const response = await fetch(targetUrl, {
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: 'https://www.instagram.com/',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(5500),
  })
  if (!response.ok) return ''
  return response.text()
}

async function inspectViaEmbed(canonicalUrl) {
  const shortcode = extractShortcode(canonicalUrl)
  if (!shortcode) return null

  const candidatePages = [
    `https://www.instagram.com/p/${shortcode}/embed/captioned/`,
    `https://www.instagram.com/p/${shortcode}/embed/`,
  ]

  let html = ''
  let media = { videoUrls: [], displayUrls: [] }

  for (const pageUrl of candidatePages) {
    html = await fetchInstagramHtml(pageUrl).catch(() => '')
    if (!html) continue
    media = extractEmbedMedia(html)
    if (media.videoUrls.length > 0 || media.displayUrls.length > 0) {
      break
    }
  }

  // Fallback to public OG tags on the post page if embeds returned nothing
  if (media.videoUrls.length === 0 && media.displayUrls.length === 0) {
    const postHtml = await fetchInstagramHtml(canonicalUrl).catch(() => '')
    if (postHtml) {
      const ogVideo =
        extractMetaContent(postHtml, 'og:video:secure_url') ||
        extractMetaContent(postHtml, 'og:video')
      const ogImage =
        extractMetaContent(postHtml, 'og:image:secure_url') ||
        extractMetaContent(postHtml, 'og:image')
      if (isHttpUrl(ogVideo) && !/\/embed\//i.test(ogVideo)) {
        media.videoUrls.push(ogVideo)
      }
      if (isHttpUrl(ogImage) && !/s150x150|static\.cdninstagram\.com/i.test(ogImage)) {
        media.displayUrls.push(ogImage)
      }
      if (!html) html = postHtml
    }
  }

  if (media.videoUrls.length === 0 && media.displayUrls.length === 0) {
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

  const thumbnail = media.displayUrls[0] || ''
  const primaryVideo = media.videoUrls[0] || ''

  const videoEntries = primaryVideo
    ? [{ height, label: 'MP4', quality: `${height}p`, url: primaryVideo }]
    : []

  const formats = buildFormatList(videoEntries, {
    thumbnail,
    extraImages: media.displayUrls,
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

  if (isProfileUrl(canonicalUrl)) {
    const err = new Error(
      'Instagram profile links cannot be fetched directly. Please paste an individual Reel, Video, or Post link (e.g. instagram.com/reel/... or instagram.com/p/...).',
    )
    err.status = 400
    throw err
  }

  try {
    const embedData = await inspectViaEmbed(canonicalUrl)
    if (embedData) return embedData
  } catch {
    // Fall back to yt-dlp below when embed is blocked or unsupported (e.g. stories)
  }

  return inspectWithYtDlp(canonicalUrl, platform, { allowOgFallback: true })
}

module.exports = { inspect }
