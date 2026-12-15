const PLATFORMS = [
  { id: 'instagram', name: 'Instagram', domains: ['instagram.com', 'instagr.am'] },
  { id: 'youtube', name: 'YouTube', domains: ['youtube.com', 'youtu.be'] },
  { id: 'facebook', name: 'Facebook', domains: ['facebook.com', 'fb.watch'] },
  { id: 'tiktok', name: 'TikTok', domains: ['tiktok.com'] },
  { id: 'x', name: 'X / Twitter', domains: ['x.com', 'twitter.com'] },
  { id: 'snapchat', name: 'Snapchat', domains: ['snapchat.com', 't.snapchat.com'] },
]

const DIRECT_MEDIA_EXT_REGEX = /\.(mp4|mov|webm|mkv|mp3|m4a|aac|ogg|wav|jpe?g|png|webp|gif)$/i

function detectPlatform(urlString) {
  const parsed = new URL(urlString)
  const hostname = parsed.hostname.replace(/^www\./, '').toLowerCase()

  const matched = PLATFORMS.find((platform) =>
    platform.domains.some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
    ),
  )
  if (matched) return matched

  if (DIRECT_MEDIA_EXT_REGEX.test(parsed.pathname || '')) {
    return { id: 'direct', name: 'Direct Link', domains: [] }
  }

  return null
}

module.exports = { PLATFORMS, detectPlatform }
