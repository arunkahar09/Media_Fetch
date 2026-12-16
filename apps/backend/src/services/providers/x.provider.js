const {
  BROWSER_USER_AGENT,
  isHttpUrl,
  buildFormatList,
  inspectWithYtDlp,
  inspectPlaylistWithYtDlp,
  getPlatformCookieHeader,
} = require('./ytdlp.shared')

function extractTweetId(url) {
  const match = String(url).match(/\/status\/(\d+)/i)
  return match ? match[1] : ''
}

function extractXUsername(url) {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '') || '/'
    if (pathname === '/' || /\/status\//i.test(pathname)) return ''
    const match = pathname.match(/^\/([A-Za-z0-9_]{1,30})(?:\/(?:media|with_replies|likes|highlights))?$/i)
    return match ? match[1] : ''
  } catch {
    return ''
  }
}

async function inspectXProfile(username, platform, options = {}) {
  if ((options.offset || 0) > 0) {
    return inspectPlaylistWithYtDlp(
      `https://x.com/${encodeURIComponent(username)}/media`,
      platform,
      options,
    )
  }
  const profileUrl = `https://x.com/${encodeURIComponent(username)}`
  const endpoint = `https://syndication.twimg.com/srv/timeline-profile/screen-name/${encodeURIComponent(username)}`

  try {
    const response = await fetch(endpoint, {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(5500),
    })

    if (response.ok) {
      const html = await response.text()
      const nextMatch = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)
      if (nextMatch?.[1]) {
        const nextData = JSON.parse(nextMatch[1])
        const entries = nextData?.props?.pageProps?.timeline?.entries || []
        const userEntry = entries.find((e) => e?.content?.tweet?.user)?.content?.tweet?.user

        const items = entries
          .map((e) => e?.content?.tweet)
          .filter((t) => t?.id_str && (t?.extended_entities?.media?.length || t?.entities?.media?.length))
          .slice(options.offset || 0, (options.offset || 0) + (options.limit || 24) + 1)
          .map((t) => {
            const mediaList = t.extended_entities?.media || t.entities?.media || []
            const firstMedia = mediaList[0] || {}
            const isVideo = firstMedia.type === 'video' || firstMedia.type === 'animated_gif'
            const screenName = t.user?.screen_name || username
            return {
              id: t.id_str,
              title: String(t.full_text || t.text || 'X Post').replace(/https:\/\/t\.co\/\S+/g, '').trim().slice(0, 140) || 'X Post',
              url: `https://x.com/${screenName}/status/${t.id_str}`,
              thumbnail: firstMedia.media_url_https || '',
              isVideo,
              type: firstMedia.type === 'animated_gif' ? 'GIF' : isVideo ? 'Video' : 'Photo',
              duration: '',
            }
          })

        if (userEntry || items.length > 0) {
          return {
            kind: 'profile',
            platform: 'X / Twitter',
            title: userEntry?.name || `@${username}`,
            profile: {
              name: userEntry?.name || username,
              username: `@${userEntry?.screen_name || username}`,
              bio: String(userEntry?.description || '').slice(0, 260),
              avatar: (userEntry?.profile_image_url_https || '').replace('_normal.', '_400x400.'),
              followers: userEntry?.followers_count ?? null,
              postsCount: items.length,
              url: profileUrl,
            },
            items: items.slice(0, options.limit || 24),
            pagination: {
              offset: options.offset || 0,
              limit: options.limit || 24,
              hasMore: items.length > (options.limit || 24),
              nextOffset: items.length > (options.limit || 24) ? (options.offset || 0) + (options.limit || 24) : null,
            },
            note:
              items.length === 0
                ? 'No recent public media posts returned for this X profile.'
                : '',
          }
        }
      }
    }
  } catch {
    // Fall through to honest error below
  }

  return inspectPlaylistWithYtDlp(profileUrl, platform, options)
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
      const h = inferHeightFromVariantUrl(mediaUrl)
      if (seenHeights.has(h)) continue
      seenHeights.add(h)
      videoEntries.push({
        height: h,
        label: 'MP4',
        quality: h > 0 ? `${h}p` : 'Original',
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

async function inspect(url, platform, options = {}) {
  const username = extractXUsername(url)
  if (username) {
    return inspectXProfile(username, platform, options)
  }

  try {
    const fastData = await inspectViaSyndication(url)
    if (fastData) return fastData
  } catch {
    // Fall back to yt-dlp below when tweet is age-gated or syndication misses
  }

  return inspectWithYtDlp(url, platform, { allowOgFallback: true })
}

module.exports = { inspect }
