const {
  BROWSER_USER_AGENT,
  isHttpUrl,
  unescapeEmbeddedUrl,
  decodeHtmlEntities,
  extractMetaContent,
  buildFormatList,
  inspectWithYtDlp,
  inspectPlaylistWithYtDlp,
  getPlatformCookieHeader,
  probeMediaDimensions,
} = require('./ytdlp.shared')

const RESERVED_IG_SEGMENTS = new Set([
  'p',
  'reel',
  'reels',
  'tv',
  'stories',
  'share',
  'explore',
  'accounts',
  'about',
  'legal',
  'developer',
  'direct',
])

const IG_APP_ID = '936619743392459'
const IG_DOC_ID = '27130156389949648'
const IG_BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const IG_SESSION_TTL_MS = 10 * 60 * 1000

let cachedIgSession = null
let inFlightIgSession = null

function mediaIdFromShortcode(code) {
  if (!code) return ''
  let n = 0n
  for (const ch of String(code)) {
    const idx = IG_BASE64_ALPHABET.indexOf(ch)
    if (idx < 0) return ''
    n = n * 64n + BigInt(idx)
  }
  return n.toString()
}

function mergeCookieStringIntoJar(jar, cookieHeader) {
  if (!cookieHeader) return
  for (const part of String(cookieHeader).split(';')) {
    const trimmed = part.trim()
    const eq = trimmed.indexOf('=')
    if (eq > 0) jar.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim())
  }
}

async function getIgGuestSession(force = false, targetUrl = 'https://www.instagram.com/') {
  if (!force && cachedIgSession && Date.now() - cachedIgSession.at < IG_SESSION_TTL_MS) {
    return cachedIgSession
  }
  if (!force && inFlightIgSession) {
    return inFlightIgSession
  }

  inFlightIgSession = (async () => {
    const jar = new Map()
    const res = await fetch('https://www.instagram.com/', {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(3500),
    })

    for (const rawCookie of res.headers.getSetCookie?.() || []) {
      const [kv] = rawCookie.split(';')
      const eq = kv.indexOf('=')
      if (eq > 0) jar.set(kv.slice(0, eq).trim(), kv.slice(eq + 1).trim())
    }

    // Merge optional configured server cookies on top (never logged or exposed).
    mergeCookieStringIntoJar(jar, getPlatformCookieHeader('instagram', targetUrl))

    const html = await res.text()
    if (!jar.has('csrftoken')) {
      const htmlCsrf = html.match(/"csrf_token"\s*:\s*"([^"]+)"/)?.[1]
      if (htmlCsrf) jar.set('csrftoken', htmlCsrf)
    }
    const lsd =
      html.match(/\["LSD",\[\],\{"token":"([^"]+)"/)?.[1] ||
      html.match(/"l":"([^"]+)"/)?.[1] ||
      ''

    cachedIgSession = { jar, lsd, at: Date.now() }
    return cachedIgSession
  })().finally(() => {
    inFlightIgSession = null
  })

  return inFlightIgSession
}

function buildGraphQlFormats(node) {
  const thumb = node?.image_versions2?.candidates?.[0]?.url || node?.display_uri || ''
  const rawVideos = Array.isArray(node?.video_versions) ? node.video_versions : []
  const isVideo = node?.media_type === 2 || rawVideos.length > 0

  if (!isVideo) {
    const candidates = Array.isArray(node?.image_versions2?.candidates)
      ? node.image_versions2.candidates.map((c) => c?.url).filter(isHttpUrl)
      : []
    return {
      isVideo: false,
      thumbnail: thumb,
      formats: buildFormatList([], {
        thumbnail: thumb,
        extraImages: candidates.slice(0, 1),
        allowScale: false,
      }),
    }
  }

  const byHeight = new Map()
  for (const v of rawVideos) {
    if (!isHttpUrl(v?.url)) continue
    const w = Number(v.width || node?.original_width || 0)
    const hRaw = Number(v.height || node?.original_height || 0)
    const h = w > 0 && hRaw > 0 ? Math.min(w, hRaw) : hRaw
    const key = h || 'original'
    if (!byHeight.has(key)) {
      byHeight.set(key, {
        height: h,
        width: w || null,
        label: 'MP4',
        quality: h > 0 ? `${h}p${w && hRaw ? ` (${w}×${hRaw})` : ''}` : 'Original',
        url: v.url,
      })
    }
  }

  const videoEntries = [...byHeight.values()].sort((a, b) => (b.height || 0) - (a.height || 0))
  const primaryVideo = videoEntries[0]?.url || ''
  const maxHeight = videoEntries[0]?.height || 0

  return {
    isVideo: true,
    thumbnail: thumb,
    formats: buildFormatList(videoEntries, {
      thumbnail: thumb,
      scaleDirectUrl: primaryVideo,
      allowScale: Boolean(primaryVideo && maxHeight),
    }),
  }
}

async function inspectViaGraphQL(canonicalUrl) {
  const shortcode = extractShortcode(canonicalUrl)
  if (!shortcode) return null
  const mediaId = mediaIdFromShortcode(shortcode)
  if (!mediaId) return null

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const sess = await getIgGuestSession(attempt > 0, canonicalUrl)
    const body = new URLSearchParams({
      lsd: sess.lsd,
      fb_api_caller_class: 'RelayModern',
      fb_api_req_friendly_name: 'PolarisLoggedOutDesktopWWWPostRootContentQuery',
      server_timestamps: 'true',
      variables: JSON.stringify({ media_id: mediaId }),
      doc_id: IG_DOC_ID,
    })

    const res = await fetch('https://www.instagram.com/api/graphql', {
      method: 'POST',
      headers: {
        'X-IG-App-ID': IG_APP_ID,
        'X-ASBD-ID': '359341',
        'X-IG-WWW-Claim': '0',
        'X-FB-Friendly-Name': 'PolarisLoggedOutDesktopWWWPostRootContentQuery',
        'X-CSRFToken': sess.jar.get('csrftoken') || '',
        'X-FB-LSD': sess.lsd,
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://www.instagram.com',
        Referer: `https://www.instagram.com/reel/${shortcode}/`,
        Accept: '*/*',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': BROWSER_USER_AGENT,
        Cookie: [...sess.jar].map(([k, v]) => `${k}=${v}`).join('; '),
      },
      body,
      signal: AbortSignal.timeout(4500),
    })

    if (res.status === 429 || res.status === 401 || res.status === 403) {
      console.warn(`[ig-graphql] HTTP ${res.status} for ${shortcode}`)
      return null
    }

    const text = await res.text()
    let product = null
    try {
      product = JSON.parse(text)?.data?.xig_polaris_media?.if_not_gated_logged_out || null
    } catch {
      // HTML / challenge response — retry once with refreshed guest session
    }
    if (!product) continue

    const caption = decodeHtmlEntities(product.caption?.text || '').replace(/\s+/g, ' ').trim()
    const author = product.user?.username ? `Video by @${product.user.username}` : 'Instagram Media'
    const title = (caption || author).slice(0, 180)
    const nodes = Array.isArray(product.carousel_media) && product.carousel_media.length
      ? product.carousel_media
      : [product]

    if (nodes.length > 1) {
      const items = nodes
        .map((node, index) => {
          const built = buildGraphQlFormats(node)
          if (!built.formats.length) return null
          return {
            id: String(node.id || node.pk || `${shortcode}-${index + 1}`),
            title: `${title} (${index + 1})`,
            url: canonicalUrl,
            thumbnail: built.thumbnail,
            isVideo: built.isVideo,
            type: built.isVideo ? 'Video' : 'Photo',
            formats: built.formats,
          }
        })
        .filter(Boolean)

      if (items.length > 1) {
        return {
          kind: 'collection',
          title,
          thumbnail: items[0]?.thumbnail || '',
          platform: 'Instagram',
          items,
        }
      }
      if (items.length === 1) {
        return {
          title,
          thumbnail: items[0].thumbnail,
          type: items[0].isVideo ? 'video' : 'image',
          platform: 'Instagram',
          formats: items[0].formats,
        }
      }
      return null
    }

    const built = buildGraphQlFormats(nodes[0])
    if (!built.formats.length) return null
    return {
      title,
      thumbnail: built.thumbnail,
      type: built.isVideo ? 'video' : 'image',
      platform: 'Instagram',
      formats: built.formats,
    }
  }

  return null
}

function extractShortcode(url) {
  const match = String(url).match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i)
  return match ? match[1] : ''
}

function extractProfileUsername(url) {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '') || '/'
    if (pathname === '/') return ''
    if (/^\/(?:p|reel|reels|tv|stories|share)\//i.test(pathname)) return ''
    if (/^\/[^/]+\/(?:p|reel|tv)\//i.test(pathname)) return ''
    const match = pathname.match(/^\/([A-Za-z0-9._]{1,40})(?:\/(?:reels|tagged|channel))?$/i)
    if (!match) return ''
    const candidate = match[1]
    return RESERVED_IG_SEGMENTS.has(candidate.toLowerCase()) ? '' : candidate
  } catch {
    return ''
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
      signal: AbortSignal.timeout(3500),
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

async function fetchInstagramHtml(targetUrl, cookieHeaderOverride = '') {
  const cookieHeader = cookieHeaderOverride || getPlatformCookieHeader('instagram', targetUrl)
  const response = await fetch(targetUrl, {
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
      'Sec-Fetch-Site': 'none',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Dest': 'document',
      Referer: 'https://www.instagram.com/',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(4000),
  })
  if (!response.ok) return ''
  return response.text()
}

async function inspectPublicProfile(username, platform, options = {}) {
  const profileUrl = `https://www.instagram.com/${encodeURIComponent(username)}/`

  if ((options.offset || 0) > 0) {
    return inspectPlaylistWithYtDlp(profileUrl, platform, options)
  }

  let cookieHeader = getPlatformCookieHeader('instagram', profileUrl)

  // 1. Try Instagram public web_profile_info endpoint (with cached guest session + optional server cookies)
  try {
    const sess = await getIgGuestSession(false, profileUrl).catch(() => null)
    if (sess?.jar?.size) {
      cookieHeader = [...sess.jar].map(([k, v]) => `${k}=${v}`).join('; ')
    }

    const apiRes = await fetch(
      `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
      {
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: '*/*',
          'Accept-Language': 'en-US,en;q=0.9',
          Origin: 'https://www.instagram.com',
          Referer: profileUrl,
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-Mode': 'cors',
          'Sec-Fetch-Dest': 'empty',
          'X-IG-App-ID': IG_APP_ID,
          'X-ASBD-ID': '359341',
          'X-IG-WWW-Claim': '0',
          'X-Requested-With': 'XMLHttpRequest',
          ...(sess?.jar?.get('csrftoken') ? { 'X-CSRFToken': sess.jar.get('csrftoken') } : {}),
          ...(sess?.lsd ? { 'X-FB-LSD': sess.lsd } : {}),
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        },
        signal: AbortSignal.timeout(5000),
      },
    )

    if (!apiRes.ok) {
      console.warn(`[ig-profile] web_profile_info HTTP ${apiRes.status} for @${username}`)
    }

    if (apiRes.ok) {
      const payload = await apiRes.json().catch(() => null)
      const user = payload?.data?.user
      if (user) {
        if (user.is_private) {
          const err = new Error(
            `@${user.username || username} is a private Instagram account. Only public profiles can be viewed.`,
          )
          err.status = 403
          throw err
        }

        const edges = Array.isArray(user.edge_owner_to_timeline_media?.edges)
          ? user.edge_owner_to_timeline_media.edges
          : []

        const items = edges
          .slice(options.offset || 0, (options.offset || 0) + (options.limit || 24) + 1)
          .map(({ node }) => {
            if (!node?.shortcode) return null
            const isVideo = Boolean(node.is_video)
            const type =
              node.__typename === 'GraphSidecar'
                ? 'Album'
                : isVideo
                  ? node.product_type === 'clips'
                    ? 'Reel'
                    : 'Video'
                  : 'Photo'
            const caption = node.edge_media_to_caption?.edges?.[0]?.node?.text || ''
            return {
              id: String(node.id || node.shortcode),
              title:
                decodeHtmlEntities(caption).replace(/\s+/g, ' ').trim().slice(0, 140) ||
                `${type} (${node.shortcode})`,
              url: isVideo
                ? `https://www.instagram.com/reel/${node.shortcode}/`
                : `https://www.instagram.com/p/${node.shortcode}/`,
              thumbnail: node.display_url || node.thumbnail_src || '',
              isVideo,
              type,
              duration: '',
            }
          })
          .filter(Boolean)

        return {
          kind: 'profile',
          platform: 'Instagram',
          title: user.full_name || `@${user.username}`,
          profile: {
            name: user.full_name || user.username,
            username: `@${user.username}`,
            bio: decodeHtmlEntities(user.biography || '').slice(0, 280),
            avatar: user.profile_pic_url_hd || user.profile_pic_url || '',
            followers: user.edge_followed_by?.count ?? null,
            postsCount: user.edge_owner_to_timeline_media?.count ?? items.length,
            url: profileUrl,
          },
          items: items.slice(0, options.limit || 24),
          pagination: {
            offset: options.offset || 0,
            limit: options.limit || 24,
            // web_profile_info only returns the first timeline page. If it
            // filled the requested page, yt-dlp pagination is used for the
            // next request; otherwise there is no reliable next cursor here.
            hasMore:
              items.length > (options.limit || 24) ||
              (user.edge_owner_to_timeline_media?.count || 0) > items.length,
            nextOffset:
              items.length > (options.limit || 24) ||
              (user.edge_owner_to_timeline_media?.count || 0) > items.length
                ? Math.min(items.length, options.limit || 24)
                : null,
          },
          note:
            items.length === 0
              ? 'No public posts were returned for this profile.'
              : '',
        }
      }
    }
  } catch (err) {
    if (err?.status === 403 || err?.status === 404) throw err
  }

  // 2. Fallback: public HTML OpenGraph profile metadata (fast)
  const html = await fetchInstagramHtml(profileUrl, cookieHeader).catch(() => '')
  if (html && /sorry, this page isn.?t available|the link you followed may be broken/i.test(html)) {
    const notFoundErr = new Error(`Instagram user "@${username}" was not found.`)
    notFoundErr.status = 404
    throw notFoundErr
  }

  if (html && !/\/accounts\/login/i.test(html)) {
    const ogTitle = extractMetaContent(html, 'og:title')
    const ogDesc = extractMetaContent(html, 'og:description')
    const ogImage =
      extractMetaContent(html, 'og:image:secure_url') ||
      extractMetaContent(html, 'og:image')

    const looksLikeLogin = /^login\s*[•|-]|page not found|^instagram$/i.test((ogTitle || '').trim())
    if (!looksLikeLogin && (ogTitle || isHttpUrl(ogImage))) {
      return {
        kind: 'profile',
        platform: 'Instagram',
        title: ogTitle || `@${username}`,
        profile: {
          name: ogTitle.replace(/\(@[^)]+\).*/, '').trim() || username,
          username: `@${username}`,
          bio: ogDesc.slice(0, 260),
          avatar: isHttpUrl(ogImage) ? ogImage : '',
          followers: null,
          postsCount: null,
          url: profileUrl,
        },
        items: [],
        pagination: { offset: options.offset || 0, limit: options.limit || 24, hasMore: false, nextOffset: null },
        note: 'Full profile post browsing is temporarily limited by Instagram. Public profile info is shown above — paste an individual Reel or Post link to download media.',
      }
    }
  }

  // 3. yt-dlp profile/playlist extraction (primarily works when INSTAGRAM_COOKIES_BASE64 is configured)
  try {
    const playlist = await inspectPlaylistWithYtDlp(profileUrl, platform, options)
    if (playlist.items.length) return playlist
  } catch {
    // Fall through to rate-limit error below.
  }

  const blockedErr = new Error(
    `Instagram profile browsing for "@${username}" requires login or is temporarily rate-limited. Please paste an individual public Reel or Post link instead.`,
  )
  blockedErr.status = 503
  throw blockedErr
}

function parseEmbedContextMedia(html) {
  const key = '"contextJSON":"'
  const at = html.indexOf(key)
  if (at < 0) return null

  const start = at + key.length - 1
  let i = start + 1
  while (i < html.length) {
    if (html[i] === '\\') {
      i += 2
      continue
    }
    if (html[i] === '"') break
    i += 1
  }
  if (i >= html.length) return null

  try {
    return JSON.parse(JSON.parse(html.slice(start, i + 1)))?.gql_data?.shortcode_media || null
  } catch {
    return null
  }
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

    const ctxMedia = parseEmbedContextMedia(html)
    if (ctxMedia) {
      const nodes = ctxMedia.edge_sidecar_to_children?.edges?.length
        ? ctxMedia.edge_sidecar_to_children.edges.map((e) => e.node)
        : [ctxMedia]

      // Instagram's embed omits video_url for some reels; never pass a video off as a JPG photo.
      if (nodes.some((n) => n?.is_video && !n?.video_url)) {
        return null
      }

      const rawCaption = ctxMedia.edge_media_to_caption?.edges?.[0]?.node?.text || ''
      const caption = decodeHtmlEntities(rawCaption).replace(/\s+/g, ' ').trim()
      const author = ctxMedia.owner?.username ? `Video by @${ctxMedia.owner.username}` : 'Instagram Media'
      const title = (caption || author).slice(0, 180)

      if (nodes.length > 1) {
        const items = nodes
          .map((n, index) => {
            const thumb = isHttpUrl(n.display_url) ? n.display_url : ''
            const w = Number(n.dimensions?.width || 0)
            const hRaw = Number(n.dimensions?.height || 0)
            const shortSide = w > 0 && hRaw > 0 ? Math.min(w, hRaw) : hRaw
            const videoEntries = n.is_video && isHttpUrl(n.video_url)
              ? [{
                  height: shortSide,
                  width: w || null,
                  label: 'MP4',
                  quality: shortSide ? `${shortSide}p${w && hRaw ? ` (${w}×${hRaw})` : ''}` : 'Original',
                  url: n.video_url,
                }]
              : []
            const formats = buildFormatList(videoEntries, {
              thumbnail: thumb,
              extraImages: thumb ? [thumb] : [],
              scaleDirectUrl: n.is_video ? n.video_url : '',
              allowScale: Boolean(n.is_video && shortSide),
            })
            if (!formats.length) return null
            return {
              id: String(n.id || `${shortcode}-${index + 1}`),
              title: `${title} (${index + 1})`,
              url: canonicalUrl,
              thumbnail: thumb,
              isVideo: Boolean(n.is_video),
              type: n.is_video ? 'Video' : 'Photo',
              formats,
            }
          })
          .filter(Boolean)

        if (items.length > 1) {
          return {
            kind: 'collection',
            title,
            thumbnail: items[0]?.thumbnail || '',
            platform: 'Instagram',
            items,
          }
        }
      }

      const n = nodes[0]
      const thumb = isHttpUrl(n?.display_url) ? n.display_url : ''
      const w = Number(n?.dimensions?.width || 0)
      const hRaw = Number(n?.dimensions?.height || 0)
      const shortSide = w > 0 && hRaw > 0 ? Math.min(w, hRaw) : hRaw
      const videoUrl = n?.is_video && isHttpUrl(n.video_url) ? n.video_url : ''
      const videoEntries = videoUrl
        ? [{
            height: shortSide,
            width: w || null,
            label: 'MP4',
            quality: shortSide ? `${shortSide}p${w && hRaw ? ` (${w}×${hRaw})` : ''}` : 'Original',
            url: videoUrl,
          }]
        : []
      const formats = buildFormatList(videoEntries, {
        thumbnail: thumb,
        extraImages: thumb ? [thumb] : [],
        scaleDirectUrl: videoUrl,
        allowScale: Boolean(videoUrl && shortSide),
      })
      if (formats.length) {
        return {
          title,
          thumbnail: thumb,
          type: videoUrl ? 'video' : 'image',
          platform: 'Instagram',
          formats,
        }
      }
    }

    media = extractEmbedMedia(html)
    if (media.videoUrls.length > 0 || media.displayUrls.length > 0) {
      break
    }
  }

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

  let height = 0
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

  // Carousel / multi-media post: do not drop children after the first one.
  if (media.videoUrls.length > 1) {
    const items = []
    for (let i = 0; i < media.videoUrls.length; i += 1) {
      const videoUrl = media.videoUrls[i]
      const dims = await probeMediaDimensions(videoUrl)
      const h = dims?.shortSide || height
      items.push({
        id: `${shortcode}-${i + 1}`,
        title: `${title} (${i + 1})`,
        url: canonicalUrl,
        thumbnail: media.displayUrls[i] || thumbnail,
        isVideo: true,
        type: 'Video',
        formats: buildFormatList(
          [{
            height: h,
            width: dims?.width || null,
            codec: dims?.codec || null,
            label: 'MP4',
            quality: h ? `${h}p` : 'Original',
            url: videoUrl,
          }],
          {
            thumbnail: media.displayUrls[i] || thumbnail,
            scaleDirectUrl: videoUrl,
            allowScale: Boolean(h),
          },
        ),
      })
    }
    return {
      kind: 'collection',
      title,
      thumbnail,
      platform: 'Instagram',
      items,
    }
  }

  const dims = primaryVideo && !height ? await probeMediaDimensions(primaryVideo) : null
  if (dims?.shortSide) height = dims.shortSide
  const videoEntries = primaryVideo
    ? [{
        height,
        width: dims?.width || null,
        codec: dims?.codec || null,
        label: 'MP4',
        quality: height ? `${height}p` : 'Original',
        url: primaryVideo,
      }]
    : []

  const formats = buildFormatList(videoEntries, {
    thumbnail,
    extraImages: media.displayUrls,
    scaleDirectUrl: primaryVideo,
    allowScale: Boolean(primaryVideo && height),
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

async function inspect(url, platform, options = {}) {
  const canonicalUrl = await resolveShareUrl(url)

  const profileUsername = extractProfileUsername(canonicalUrl)
  if (profileUsername) {
    return inspectPublicProfile(profileUsername, platform, options)
  }

  try {
    const t0 = Date.now()
    const graphQlData = await inspectViaGraphQL(canonicalUrl)
    if (graphQlData) {
      console.log(`[ig] graphql ok in ${Date.now() - t0}ms`)
      return graphQlData
    }
  } catch (err) {
    console.warn('[ig] graphql miss:', err?.message || err)
  }

  try {
    const t1 = Date.now()
    const embedData = await inspectViaEmbed(canonicalUrl)
    if (embedData) {
      console.log(`[ig] embed ok in ${Date.now() - t1}ms`)
      return embedData
    }
  } catch {
    // Fall back to yt-dlp below when embed is blocked or unsupported
  }

  console.log('[ig] falling back to yt-dlp')
  return inspectWithYtDlp(canonicalUrl, platform, { allowOgFallback: true })
}

module.exports = { inspect, mediaIdFromShortcode }
