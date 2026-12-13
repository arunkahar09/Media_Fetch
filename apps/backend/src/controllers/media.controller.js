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
      const cached = await redis.get(`inspect:v3:${url}`)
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
      await redis.set(`inspect:v3:${url}`, JSON.stringify(data), 'EX', 600)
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
  gif: 'gif',
}

function buildContentDisposition(title, fallbackId, ext) {
  const cleaned = String(title || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)

  const baseName = cleaned || `media-${fallbackId}`
  const asciiFallback =
    baseName.replace(/[^\x20-\x7E]/g, '').replace(/[";]/g, '').trim() ||
    `media-${fallbackId}`

  const fullFile = `${baseName}.${ext}`
  const asciiFile = `${asciiFallback}.${ext}`
  return `attachment; filename="${asciiFile}"; filename*=UTF-8''${encodeURIComponent(fullFile)}`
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
  const contentDisposition = buildContentDisposition(
    format.request?.title,
    format.id,
    ext,
  )
  const isMergeRequest = format.downloadUrl.startsWith('ytdlp-merge://')
  const isMp3Request = format.downloadUrl.startsWith('ytdlp-audio://')
  const isScaleRequest = format.downloadUrl.startsWith('ytdlp-scale://')
  const isHls = /\.m3u8(\?|$)/i.test(format.downloadUrl)
  const isThrottledDirectCdn = /googlevideo\.com/i.test(format.downloadUrl)
  const isAudio = ext === 'mp3' || ext === 'm4a'

  if (!isMergeRequest && !isMp3Request && !isScaleRequest && !isHls && !isThrottledDirectCdn) {
    const controller = new AbortController()
    const connectTimer = setTimeout(() => controller.abort(), 5000)

    try {
      const upstream = await fetch(format.downloadUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: '*/*',
        },
        signal: controller.signal,
      })
      clearTimeout(connectTimer)

      if (upstream.ok && upstream.body) {
        const contentType = (
          upstream.headers.get('content-type') || ''
        ).toLowerCase()
        const isNotMedia =
          contentType.includes('text/html') ||
          contentType.includes('application/xhtml') ||
          contentType.includes('application/json') ||
          contentType.includes('text/plain')

        if (isNotMedia) {
          upstream.body.cancel().catch(() => {})
        } else {
          res.setHeader('Content-Disposition', contentDisposition)
          res.setHeader(
            'Content-Type',
            contentType || 'application/octet-stream',
          )
          const contentLength = upstream.headers.get('content-length')
          if (contentLength) {
            res.setHeader('Content-Length', contentLength)
          }

          await pipeline(Readable.fromWeb(upstream.body), res)
          return
        }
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

  if (['jpg', 'png', 'webp', 'gif'].includes(ext)) {
    return res.status(502).json({ error: 'Failed to fetch image source' })
  }

  await ensureTempDir()
  const tempFilePath = path.join(TEMP_DIR, `${crypto.randomUUID()}.${ext}`)
  res.on('close', () => removeFileSafe(tempFilePath))

  try {
    const mergeFormatId = isMergeRequest
      ? decodeURIComponent(format.downloadUrl.replace('ytdlp-merge://', ''))
      : ''
    const mp3Raw = isMp3Request
      ? decodeURIComponent(format.downloadUrl.replace('ytdlp-audio://', ''))
      : ''
    const mp3SourceUrl = /^https?:\/\//i.test(mp3Raw) ? mp3Raw : ''
    const scaleHeight = isScaleRequest
      ? Number(format.downloadUrl.replace('ytdlp-scale://', '')) || 144
      : 0
    const qMatch = String(format.quality || '').match(/(\d{2,4})p/i)
    const preferredHeight =
      !isMergeRequest && !isScaleRequest && !isAudio && qMatch ? Number(qMatch[1]) : 0

    await downloadWithYtDlp(format.request.url, tempFilePath, {
      isAudio,
      mergeFormatId,
      extractMp3: isMp3Request,
      mp3SourceUrl,
      scaleHeight,
      preferredHeight,
    })

    res.setHeader('Content-Disposition', contentDisposition)
    return res.sendFile(tempFilePath, (sendErr) => {
      removeFileSafe(tempFilePath)
      if (sendErr && !res.headersSent) {
        res.status(500).json({ error: 'Failed to send downloaded file' })
      }
    })
  } catch (err) {
    await removeFileSafe(tempFilePath)
    throw err
  }
}

module.exports = { inspectController, historyController, downloadController }
