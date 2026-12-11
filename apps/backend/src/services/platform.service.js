const PLATFORMS = [
  { id: 'instagram', name: 'Instagram', domains: ['instagram.com', 'instagr.am'] },
  { id: 'youtube', name: 'YouTube', domains: ['youtube.com', 'youtu.be'] },
  { id: 'facebook', name: 'Facebook', domains: ['facebook.com', 'fb.watch'] },
  { id: 'tiktok', name: 'TikTok', domains: ['tiktok.com'] },
  { id: 'x', name: 'X / Twitter', domains: ['x.com', 'twitter.com'] },
]

function detectPlatform(urlString) {
  const hostname = new URL(urlString).hostname.replace(/^www\./, '').toLowerCase()

  return (
    PLATFORMS.find((platform) =>
      platform.domains.some(
        (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
      ),
    ) || null
  )
}

module.exports = { PLATFORMS, detectPlatform }
