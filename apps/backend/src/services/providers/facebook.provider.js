const {
  BROWSER_USER_AGENT,
  isHttpUrl,
  unescapeEmbeddedUrl,
  extractMetaContent,
  buildFormatList,
  inspectWithYtDlp,
} = require('./ytdlp.shared')

async function inspectViaHtml(url) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
      'Sec-Fetch-Mode': 'navigate',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(5500),
  })

  if (!response.ok) return null
  const html = await response.text()

  const extractFirstUrl = (patterns) => {
    for (const pattern of patterns) {
      const match = html.match(pattern)
      if (match?.[1]) {
        const cleaned = unescapeEmbeddedUrl(match[1])
        if (isHttpUrl(cleaned)) return cleaned
      }
    }
    return ''
  }

  const hdUrl = extractFirstUrl([
    /"browser_native_hd_url"\s*:\s*"([^"]+)"/,
    /"playable_url_quality_hd"\s*:\s*"([^"]+)"/,
  ])

  const sdUrl = extractFirstUrl([
    /"browser_native_sd_url"\s*:\s*"([^"]+)"/,
    /"playable_url"\s*:\s*"([^"]+)"/,
  ])

  const ogVideo =
    extractMetaContent(html, 'og:video:secure_url') ||
    extractMetaContent(html, 'og:video')
  const ogImage =
    extractMetaContent(html, 'og:image:secure_url') ||
    extractMetaContent(html, 'og:image')
  const ogTitle =
    extractMetaContent(html, 'og:title') ||
    extractMetaContent(html, 'twitter:title') ||
    'Facebook Media'

  const videoEntries = []
  if (hdUrl) {
    videoEntries.push({ height: 720, label: 'MP4', quality: '720p', url: hdUrl })
  }
  if (sdUrl && sdUrl !== hdUrl) {
    videoEntries.push({ height: 480, label: 'MP4', quality: '480p', url: sdUrl })
  }
  if (videoEntries.length === 0 && isHttpUrl(ogVideo) && !/\/embed\//i.test(ogVideo)) {
    videoEntries.push({ height: 720, label: 'MP4', quality: 'HD', url: ogVideo })
  }

  if (videoEntries.length === 0) return null

  const primaryVideoUrl = hdUrl || sdUrl || videoEntries[0].url
  const formats = buildFormatList(videoEntries, {
    thumbnail: isHttpUrl(ogImage) ? ogImage : '',
    scaleDirectUrl: primaryVideoUrl,
    allowScale: true,
  })

  return {
    title: ogTitle.slice(0, 180) || 'Facebook Media',
    thumbnail: isHttpUrl(ogImage) ? ogImage : '',
    type: 'video',
    platform: 'Facebook',
    formats,
  }
}

async function inspect(url, platform) {
  try {
    const fastData = await inspectViaHtml(url)
    if (fastData) return fastData
  } catch {
    // Fall back to yt-dlp when Facebook requires redirect/auth extraction
  }

  return inspectWithYtDlp(url, platform, { allowOgFallback: true })
}

module.exports = { inspect }
