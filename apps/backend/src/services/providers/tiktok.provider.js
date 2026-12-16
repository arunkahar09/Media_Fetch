const {
  BROWSER_USER_AGENT,
  isHttpUrl,
  buildFormatList,
  inspectWithYtDlp,
  inspectPlaylistWithYtDlp,
} = require('./ytdlp.shared')

function isTikTokProfileUrl(url) {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '') || '/'
    return /^\/@[^/]+$/i.test(pathname)
  } catch {
    return false
  }
}

async function inspectTikTokProfile(url, platform, options = {}) {
  if ((options.offset || 0) > 0) {
    return inspectPlaylistWithYtDlp(url, platform, options)
  }
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(5500),
    })

    if (response.ok) {
      const html = await response.text()
      const rehydration = parseJsonScript(html, '__UNIVERSAL_DATA_FOR_REHYDRATION__')
      const userDetail = rehydration?.__DEFAULT_SCOPE__?.['webapp.user-detail']
      const user = userDetail?.userInfo?.user
      const stats = userDetail?.userInfo?.stats

      if (user) {
        if (user.privateAccount) {
          const err = new Error(`@${user.uniqueId} is a private TikTok account.`)
          err.status = 403
          throw err
        }

        const rawItems = Array.isArray(userDetail?.itemList) ? userDetail.itemList : []
        const items = rawItems.slice(options.offset || 0, (options.offset || 0) + (options.limit || 24) + 1).map((item, idx) => ({
          id: String(item.id || idx + 1),
          title: String(item.desc || `TikTok Video #${idx + 1}`).slice(0, 140),
          url: `https://www.tiktok.com/@${user.uniqueId}/video/${item.id}`,
          thumbnail: item.video?.cover || item.video?.originCover || '',
          isVideo: true,
          type: 'Video',
          duration: '',
        }))

        if (items.length > 0 || user.nickname) {
          return {
            kind: 'profile',
            platform: 'TikTok',
            title: user.nickname || `@${user.uniqueId}`,
            profile: {
              name: user.nickname || user.uniqueId,
              username: `@${user.uniqueId}`,
              bio: String(user.signature || '').slice(0, 260),
              avatar: user.avatarLarger || user.avatarMedium || '',
              followers: stats?.followerCount ?? null,
              postsCount: stats?.videoCount ?? items.length,
              url: `https://www.tiktok.com/@${user.uniqueId}`,
            },
            items: items.slice(0, options.limit || 24),
            pagination: {
              offset: options.offset || 0,
              limit: options.limit || 24,
              hasMore:
                items.length > (options.limit || 24) ||
                (stats?.videoCount || 0) > items.length,
              nextOffset:
                items.length > (options.limit || 24) ||
                (stats?.videoCount || 0) > items.length
                  ? Math.min(items.length, options.limit || 24)
                  : null,
            },
            note:
              items.length === 0
                ? 'TikTok profile loaded, but recent video list was hidden to unauthenticated requests. Paste a direct TikTok video URL to download.'
                : '',
          }
        }
      }
    }
  } catch (err) {
    if (err?.status === 403) throw err
  }

  return inspectPlaylistWithYtDlp(url, platform, options)
}

function parseJsonScript(html, id) {
  const pattern = new RegExp(
    `<script[^>]+id=["']${id}["'][^>]*>([\\s\\S]*?)<\\/script>`,
    'i',
  )
  const match = html.match(pattern)
  if (!match?.[1]) return null
  try {
    return JSON.parse(match[1])
  } catch {
    return null
  }
}

async function inspectViaPageJson(url) {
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

  const rehydration = parseJsonScript(html, '__UNIVERSAL_DATA_FOR_REHYDRATION__')
  const sigi = !rehydration ? parseJsonScript(html, 'SIGI_STATE') : null

  let item = null
  const defaultScope = rehydration?.__DEFAULT_SCOPE__
  if (defaultScope) {
    item =
      defaultScope['webapp.video-detail']?.itemInfo?.itemStruct ||
      defaultScope['webapp.reflow.video.detail']?.itemInfo?.itemStruct ||
      null
  } else if (sigi?.ItemModule) {
    const firstKey = Object.keys(sigi.ItemModule)[0]
    item = firstKey ? sigi.ItemModule[firstKey] : null
  }

  if (!item?.video) return null

  const videoEntries = []
  const seenHeights = new Set()

  if (Array.isArray(item.video.bitrateInfo)) {
    for (const b of item.video.bitrateInfo) {
      const h = Math.min(Number(b?.PlayAddr?.Height || 0), Number(b?.PlayAddr?.Width || 0)) ||
        Number(item.video.height || 0)
      const candidates = Array.isArray(b?.PlayAddr?.UrlList) ? b.PlayAddr.UrlList : []
      const mediaUrl = candidates.find((u) => isHttpUrl(u))
      if (!mediaUrl || (h > 0 && seenHeights.has(h))) continue
      if (h > 0) seenHeights.add(h)
      videoEntries.push({
        height: h || 0,
        label: 'MP4',
        quality: h > 0 ? `${h}p` : 'Original',
        url: mediaUrl,
      })
    }
  }

  const fallbackVideoUrl =
    item.video.downloadAddr || item.video.playAddr || ''
  if (videoEntries.length === 0 && isHttpUrl(fallbackVideoUrl)) {
    const h = Math.min(Number(item.video.height || 720), Number(item.video.width || 720))
    videoEntries.push({
      height: h || 0,
      label: 'MP4',
      quality: h > 0 ? `${h}p` : 'Original',
      url: fallbackVideoUrl,
    })
  }

  if (videoEntries.length === 0) return null

  const thumbnail =
    (isHttpUrl(item.video.originCover) && item.video.originCover) ||
    (isHttpUrl(item.video.cover) && item.video.cover) ||
    ''
  const audioUrl = isHttpUrl(item.music?.playUrl) ? item.music.playUrl : ''

  // Leave scaleDirectUrl empty so downgraded scaling falls back to yt-dlp with cookies if CDN 403s
  const formats = buildFormatList(videoEntries, {
    audioUrl,
    audioLabel: 'MP3',
    audioQuality: 'Audio',
    thumbnail,
    allowScale: true,
  })

  return {
    title: String(item.desc || 'TikTok Video').trim().slice(0, 180) || 'TikTok Video',
    thumbnail,
    type: 'video',
    platform: 'TikTok',
    formats,
  }
}

async function inspect(url, platform, options = {}) {
  if (isTikTokProfileUrl(url)) {
    return inspectTikTokProfile(url, platform, options)
  }

  try {
    const fastData = await inspectViaPageJson(url)
    if (fastData) return fastData
  } catch {
    // Fall back to yt-dlp when TikTok challenges or omits embedded JSON
  }

  return inspectWithYtDlp(url, platform, { allowOgFallback: true })
}

module.exports = { inspect }
