const test = require('node:test')
const assert = require('node:assert/strict')
const {
  buildFormatList,
  extractFormats,
  getCommonYtDlpArgs,
  getPlatformCookieHeader,
} = require('../src/services/providers/ytdlp.shared')
const { mediaIdFromShortcode } = require('../src/services/providers/instagram.provider')

test('all standard downgrade qualities are offered below source', () => {
  const formats = buildFormatList([
    { height: 2160, width: 3840, label: 'MP4', quality: '2160p', url: 'https://cdn.example/v.mp4' },
  ])
  const qualities = formats.map((f) => f.quality)
  for (const q of ['1440p', '1080p', '720p', '540p', '480p', '360p', '240p', '144p', '80p']) {
    assert.ok(qualities.includes(q), q)
  }
  assert.ok(formats.some((f) => f.label === 'MP3'))
})

test('video-only HD is merged with audio and all audio bitrates kept', () => {
  const formats = extractFormats({
    thumbnail: 'https://cdn.example/t.jpg',
    formats: [
      { format_id: '137', url: 'https://cdn.example/v1080.mp4', ext: 'mp4', width: 1920, height: 1080, vcodec: 'avc1.640028', acodec: 'none', tbr: 4000 },
      { format_id: '18', url: 'https://cdn.example/v360.mp4', ext: 'mp4', width: 640, height: 360, vcodec: 'avc1', acodec: 'mp4a', tbr: 500 },
      { format_id: '140', url: 'https://cdn.example/a128.m4a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a', abr: 128 },
      { format_id: '139', url: 'https://cdn.example/a48.m4a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a', abr: 48 },
    ],
  })
  assert.match(formats[0].url, /^ytdlp-merge:\/\//)
  assert.ok(formats.some((f) => f.label === 'M4A' && f.quality === '128kbps'))
  assert.ok(formats.some((f) => f.label === 'M4A' && f.quality === '48kbps'))
  assert.ok(formats.some((f) => f.label === 'MP3'))
  assert.ok(formats.some((f) => f.label === 'JPG'))
})

test('yt-dlp always receives a JS runtime', () => {
  const args = getCommonYtDlpArgs('https://www.youtube.com/watch?v=x')
  assert.ok(args.includes('--js-runtimes'))
})

test('platform cookies are scoped to that platform', () => {
  const cookies = [
    '.instagram.com\tTRUE\t/\tTRUE\t9999999999\tsessionid\tig-secret',
    '.youtube.com\tTRUE\t/\tTRUE\t9999999999\tSID\tyt-secret',
  ].join('\n')
  process.env.INSTAGRAM_COOKIES_BASE64 = Buffer.from(cookies).toString('base64')
  try {
    assert.equal(getPlatformCookieHeader('instagram'), 'sessionid=ig-secret')
  } finally {
    delete process.env.INSTAGRAM_COOKIES_BASE64
  }
})

test('instagram shortcode converts accurately to media_id', () => {
  assert.equal(mediaIdFromShortcode('B'), '1')
  assert.equal(mediaIdFromShortcode('C4l6huEh5MU'), '3325321303791473428')
})
