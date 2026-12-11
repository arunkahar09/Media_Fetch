const fs = require('fs/promises')
const path = require('path')
const crypto = require('crypto')
const { Readable } = require('stream')
const { pipeline } = require('stream/promises')
const prisma = require('../lib/prisma')
const redis = require('../lib/redis')
const { detectPlatform } = require('../services/platform.service')
const { inspectMedia, downloadWithYtDlp } = require('../services/media.service')
const { TEMP_DIR, ensureTempDir, removeFileSafe } = require('../utils/cleanup')

const INSPECT_CACHE_TTL_MS = 10 * 60 * 1000
const memoryInspectCache = new Map()

async function getCachedInspect(url) {
  if (redis && redis.status === 'ready') {
    try {
      const cached = await redis.get(`inspect:${url}`)
      if (cached) return JSON.parse(cached)
    } catch {
      // Ignore cache read errors
    }
  }

  const localEntry = memoryInspectCache.get(url)
  if (localEntry && localEntry.expiresAt > Date.now()) {
    return localEntry.data
  }
  memoryInspectCache.delete(url)
  return null
}

async function setCachedInspect(url, data) {
  if (redis && redis.status === 'ready') {
    try {
      await redis.set(`inspect:${url}`, JSON.stringify(data), 'EX', 600)
      return
    } catch {
      // Ignore cache write errors
    }
  }

  if (memoryInspectCache.size >= 100) {
    const oldestKey = memoryInspectCache.keys().next().value
    memoryInspectCache.delete(oldestKey)
  }
  memoryInspectCache.set(url, {
    data,
    expiresAt: Date.now() + INSPECT_CACHE_TTL_MS,
  })
}

async function inspectController(req, res) {
  const url = req.validatedUrl
  const platform = detectPlatform(url)

  if (!platform) {
    return res.status(400).json({
      error:
        'Unsupported platform. Public Instagram, YouTube, Facebook, TikTok and X links are currently supported.',
    })
  }

  let data = await getCachedInspect(url)
  if (!data) {
    data = await inspectMedia(url, platform)
    await setCachedInspect(url, data)
  }

  const saved = await prisma.mediaRequest.create({
    data: {
      url,
      platform: platform.name,
      title: String(data.title || 'Media').slice(0, 180),
      thumbnail: data.thumbnail || '',
      mediaType: String(data.type || 'video').slice(0, 30),
      formats: {
        create: data.formats.map((format) => ({
          label: String(format.label || 'MP4').slice(0, 30),
          quality: String(format.quality || '').slice(0, 60),
          downloadUrl: format.url,
        })),
      },
    },
    include: { formats: true },
  })

  return res.json({
    ...data,
    requestId: saved.id,
    formats: saved.formats.map((f) => ({
      id: f.id,
      label: f.label,
      quality: f.quality,
      url: f.downloadUrl,
    })),
  })
}

async function historyController(_req, res) {
  const history = await prisma.mediaRequest.findMany({
    orderBy: { createdAt: 'desc' },
    take: 10,
    include: { formats: true },
  })

  return res.json({ history })
}

const EXT_MAP = {
  mp3: 'mp3',
  m4a: 'm4a',
  jpg: 'jpg',
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
}

async function downloadController(req, res) {
  const formatId = Number(req.params.formatId)
  if (!Number.isInteger(formatId) || formatId <= 0) {
    return res.status(400).json({ error: 'Invalid format ID' })
  }

  const format = await prisma.mediaFormat.findUnique({
    where: { id: formatId },
    include: { request: true },
  })

  if (!format) {
    return res.status(404).json({ error: 'Format not found' })
  }

  const ext = EXT_MAP[format.label.toLowerCase()] || 'mp4'
  const downloadName = `media-${format.id}.${ext}`
  const isHls = /\.m3u8(\?|$)/i.test(format.downloadUrl)
  const isAudio = ext === 'mp3' || ext === 'm4a'

  if (!isHls) {
    const controller = new AbortController()
    const connectTimer = setTimeout(() => controller.abort(), 15000)

    try {
      const upstream = await fetch(format.downloadUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
        },
        signal: controller.signal,
      })
      clearTimeout(connectTimer)

      if (upstream.ok && upstream.body) {
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${downloadName}"`,
        )
        res.setHeader(
          'Content-Type',
          upstream.headers.get('content-type') || 'application/octet-stream',
        )
        const contentLength = upstream.headers.get('content-length')
        if (contentLength) {
          res.setHeader('Content-Length', contentLength)
        }

        await pipeline(Readable.fromWeb(upstream.body), res)
        return
      }
    } catch {
      clearTimeout(connectTimer)
      if (res.headersSent) {
        if (!res.destroyed) res.destroy()
        return
      }
      // Fall back to yt-dlp temp download below if direct stream fails
    }
  }

  await ensureTempDir()
  const tempFilePath = path.join(TEMP_DIR, `${crypto.randomUUID()}.${ext}`)
  res.on('close', () => removeFileSafe(tempFilePath))

  try {
    await downloadWithYtDlp(format.request.url, tempFilePath, isAudio)

    return res.download(tempFilePath, downloadName, () => {
      removeFileSafe(tempFilePath)
    })
  } catch (err) {
    await removeFileSafe(tempFilePath)
    throw err
  }
}

module.exports = { inspectController, historyController, downloadController }
