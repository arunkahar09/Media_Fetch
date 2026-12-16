const { z } = require('zod')

const urlSchema = z.object({
  url: z
    .string({ error: 'Media URL is required' })
    .trim()
    .min(1, 'Media URL is required'),
  offset: z.coerce.number().int().min(0).max(100000).optional().default(0),
  limit: z.coerce.number().int().min(1).max(50).optional().default(24),
})

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase()
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  )
}

function validateMediaUrl(req, res, next) {
  const parsedBody = urlSchema.safeParse(req.body || {})
  if (!parsedBody.success) {
    return res.status(400).json({
      error: parsedBody.error.issues[0]?.message || 'Media URL is required',
    })
  }

  try {
    const parsedUrl = new URL(parsedBody.data.url)
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return res.status(400).json({ error: 'Only http and https URLs are allowed' })
    }
    if (isPrivateHost(parsedUrl.hostname)) {
      return res.status(400).json({ error: 'Private or local URLs are not allowed' })
    }

    req.validatedUrl = parsedUrl.toString()
    req.inspectOptions = {
      offset: parsedBody.data.offset,
      limit: parsedBody.data.limit,
    }
    return next()
  } catch {
    return res.status(400).json({ error: 'Invalid URL format' })
  }
}

module.exports = { validateMediaUrl }