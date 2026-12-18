const {
  BROWSER_USER_AGENT,
  isHttpUrl,
  unescapeEmbeddedUrl,
  extractMetaContent,
  buildFormatList,
  inspectWithYtDlp,
  inspectPlaylistWithYtDlp,
  getPlatformCookieHeader,
  probeMediaDimensions,
} = require('./ytdlp.shared')

function isFacebookProfileUrl(url) {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '') || '/'
    if (/\/(?:videos|reel|watch|share|posts|photo|permalink)\b/i.test(pathname)) {
      return false
    }
    return pathname !== '/'
  } catch {
    return false
  }
}

async function inspectViaHtml(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
      'Sec-Fetch-Mode': 'navigate',
      ...(getPlatformCookieHeader('facebook', url)
        ? { Cookie: getPlatformCookieHeader('facebook', url) }
        : {}),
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

  const probeCandidates = [
    [hdUrl, 'HD'],
    [sdUrl && sdUrl !== hdUrl ? sdUrl : '', 'SD'],
    [!hdUrl && !sdUrl && isHttpUrl(ogVideo) && !/\/embed\//i.test(ogVideo) ? ogVideo : '', 'Original'],
  ].filter(([mediaUrl]) => Boolean(mediaUrl))

  const probed = await Promise.all(
    probeCandidates.map(async ([mediaUrl, fallbackQuality]) => ({
      mediaUrl,
      fallbackQuality,
      dims: await probeMediaDimensions(mediaUrl),
    })),
  )

  const videoEntries = probed.map(({ mediaUrl, fallbackQuality, dims }) => ({
    height: dims?.shortSide || 0,
    width: dims?.width || null,
    codec: dims?.codec || null,
    label: 'MP4',
    quality: dims ? `${dims.shortSide}p (${dims.width}×${dims.height})` : fallbackQuality,
    url: mediaUrl,
  }))

  if (videoEntries.length === 0) {
    const looksLikeLogin = /^log\s*in|^facebook$/i.test((ogTitle || '').trim())
    if (isFacebookProfileUrl(url) && !looksLikeLogin && (ogTitle || isHttpUrl(ogImage))) {
      return {
        kind: 'profile',
        platform: 'Facebook',
        title: ogTitle.slice(0, 120) || 'Facebook Profile',
        profile: {
          name: ogTitle.slice(0, 120) || 'Facebook Page',
          username: '',
          bio: extractMetaContent(html, 'og:description').slice(0, 260),
          avatar: isHttpUrl(ogImage) ? ogImage : '',
          followers: null,
          postsCount: null,
          url,
        },
        items: [],
        pagination: { offset: options.offset || 0, limit: options.limit || 24, hasMore: false, nextOffset: null },
        note: 'Facebook does not expose full profile post lists without login. Paste an individual public Reel or Video link to download.',
      }
    }
    return null
  }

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

async function inspect(url, platform, options = {}) {
  try {
    const fastData = await inspectViaHtml(url, options)
    if (fastData && !(fastData.kind === 'profile' && fastData.items.length === 0)) return fastData
    if (fastData?.kind === 'profile') {
      try {
        const playlist = await inspectPlaylistWithYtDlp(url, platform, options)
        if (playlist.items.length) return { ...playlist, profile: { ...fastData.profile, ...playlist.profile } }
      } catch {}
      return fastData
    }
  } catch {
    // Fall back to yt-dlp when Facebook requires redirect/auth extraction
  }

  return inspectWithYtDlp(url, platform, { allowOgFallback: true })
}

module.exports = { inspect }
