const fs = require('fs/promises')
const path = require('path')
const crypto = require('crypto')
const { Readable } = require('stream')
const { pipeline } = require('stream/promises')
const prisma = require('../lib/prisma')
const redis = require('../lib/redis')
const { detectPlatform } = require('../services/platform.service')
const { inspectMedia, downloadWithYtDlp } = require('../services/media.service')
const { CHUNK_SIZE_BYTES, decodeHtmlEntities, getStreamHeaders } = require('../services/providers/ytdlp.shared')
const { TEMP_DIR, ensureTempDir, removeFileSafe } = require('../utils/cleanup')

const INSPECT_CACHE_TTL_MS = 10 * 60 * 1000
const memoryInspectCache = new Map()
const inFlightInspects = new Map()

async function getCachedInspect(url, options = {}) {
  if (redis && redis.status === 'ready') {
    try {
      const cached = await redis.get(`inspect:v8:${url}:${options.offset || 0}:${options.limit || 24}`)
      if (cached) return JSON.parse(cached)
    } catch {
      // Ignore cache read errors
    }
  }

  const cacheKey = `${url}:${options.offset || 0}:${options.limit || 24}`
  const localEntry = memoryInspectCache.get(cacheKey)
  if (localEntry && localEntry.expiresAt > Date.now()) {
    return localEntry.data
  }
  memoryInspectCache.delete(cacheKey)
  return null
}

async function setCachedInspect(url, data, options = {}) {
  const cacheKey = `${url}:${options.offset || 0}:${options.limit || 24}`
  if (redis && redis.status === 'ready') {
    try {
      await redis.set(`inspect:v8:${cacheKey}`, JSON.stringify(data), 'EX', 600)
      return
    } catch {
      // Ignore cache write errors
    }
  }

  if (memoryInspectCache.size >= 100) {
    const oldestKey = memoryInspectCache.keys().next().value
    memoryInspectCache.delete(oldestKey)
  }
  memoryInspectCache.set(cacheKey, {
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
        'Unsupported platform. Public Instagram, YouTube, Facebook, TikTok, X, Snapchat, or direct media links are currently supported.',
    })
  }

  const options = req.inspectOptions || { offset: 0, limit: 24 }
  let data = await getCachedInspect(url, options)
  if (!data) {
    const flightKey = `${url}:${options.offset}:${options.limit}`
    let pending = inFlightInspects.get(flightKey)
    if (!pending) {
      pending = inspectMedia(url, platform, options).finally(() => {
        inFlightInspects.delete(flightKey)
      })
      inFlightInspects.set(flightKey, pending)
    }
    data = await pending
    await setCachedInspect(url, data, options)
  }

  if (data?.kind === 'profile') {
    return res.json(data)
  }

  if (data?.kind === 'collection') {
    const items = []
    for (const item of data.items || []) {
      const savedItem = await prisma.mediaRequest.create({
        data: {
          url: item.url || url,
          platform: platform.name,
          title: String(item.title || data.title || 'Media').slice(0, 180),
          thumbnail: item.thumbnail || '',
          mediaType: item.isVideo ? 'video' : 'image',
          formats: {
            create: (item.formats || []).map((format) => ({
              label: String(format.label || 'MP4').slice(0, 30),
              quality: String(format.quality || '').slice(0, 60),
              downloadUrl: format.url,
            })),
          },
        },
        include: { formats: true },
      })
      items.push({
        ...item,
        formats: savedItem.formats.map((f, index) => ({
          id: f.id,
          label: f.label,
          quality: f.quality,
          width: item.formats[index]?.width || null,
          height: item.formats[index]?.height || null,
          fps: item.formats[index]?.fps || null,
          codec: item.formats[index]?.codec || null,
          filesize: item.formats[index]?.filesize || null,
          direct: Boolean(item.formats[index]?.direct),
        })),
      })
    }
    return res.json({ ...data, items })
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
    formats: saved.formats.map((f, index) => ({
      id: f.id,
      label: f.label,
      quality: f.quality,
      width: data.formats[index]?.width || null,
      height: data.formats[index]?.height || null,
      fps: data.formats[index]?.fps || null,
      codec: data.formats[index]?.codec || null,
      filesize: data.formats[index]?.filesize || null,
      direct: Boolean(data.formats[index]?.direct),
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

function buildContentDisposition(title, fallbackId, ext, dispositionType = 'attachment') {
  const decoded = decodeHtmlEntities(title || '')
  const cleaned = decoded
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
  return `${dispositionType}; filename="${asciiFile}"; filename*=UTF-8''${encodeURIComponent(fullFile)}`
}

function parseRangeStart(rangeHeader) {
  const match = String(rangeHeader || '').match(/^bytes=(\d+)-/i)
  return match ? Number(match[1]) : null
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
  const isPreview = req.query.preview === '1'
  const requestedStart = isPreview ? parseRangeStart(req.headers.range) : null
  const contentDisposition = buildContentDisposition(
    format.request?.title,
    format.id,
    ext,
    isPreview ? 'inline' : 'attachment',
  )
  const isMergeRequest = format.downloadUrl.startsWith('ytdlp-merge://')
  const isMp3Request = format.downloadUrl.startsWith('ytdlp-audio://')
  const isScaleRequest = format.downloadUrl.startsWith('ytdlp-scale://')
  const isHls = /\.m3u8(\?|$)/i.test(format.downloadUrl)
  const isRangeCdn = /googlevideo\.com/i.test(format.downloadUrl)
  const isAudio = ext === 'mp3' || ext === 'm4a'

  if (!isMergeRequest && !isMp3Request && !isScaleRequest && !isHls) {
    if (isRangeCdn) {
      let offset = requestedStart !== null ? requestedStart : 0
      const initialOffset = offset
      let totalSize = null
      let clientClosed = false
      res.on('close', () => {
        clientClosed = true
      })

      try {
        while (!clientClosed && (totalSize === null || offset < totalSize)) {
          const endByte =
            totalSize !== null
              ? Math.min(offset + CHUNK_SIZE_BYTES - 1, totalSize - 1)
              : offset + CHUNK_SIZE_BYTES - 1

          const upstream = await fetch(format.downloadUrl, {
            headers: getStreamHeaders(format.downloadUrl, {
              Range: `bytes=${offset}-${endByte}`,
            }),
            signal: AbortSignal.timeout(10000),
          })

          if (!upstream.ok || !upstream.body) {
            upstream.body?.cancel().catch(() => {})
            throw new Error(`Range upstream HTTP ${upstream.status}`)
          }

          const contentType = (upstream.headers.get('content-type') || '').toLowerCase()
          if (
            contentType.includes('text/html') ||
            contentType.includes('application/xhtml') ||
            contentType.includes('application/json') ||
            contentType.includes('text/plain')
          ) {
            upstream.body.cancel().catch(() => {})
            throw new Error('Non-media upstream response')
          }

          if (!res.headersSent) {
            res.setHeader('Content-Disposition', contentDisposition)
            res.setHeader('Content-Type', contentType || 'application/octet-stream')
            res.setHeader('Accept-Ranges', 'bytes')
            const contentRange = upstream.headers.get('content-range') || ''
            const totalMatch = contentRange.match(/\/(\d+)$/)
            if (totalMatch) {
              totalSize = Number(totalMatch[1])
              if (requestedStart !== null && initialOffset < totalSize) {
                res.status(206)
                res.setHeader(
                  'Content-Range',
                  `bytes ${initialOffset}-${totalSize - 1}/${totalSize}`,
                )
                res.setHeader('Content-Length', totalSize - initialOffset)
              } else {
                res.setHeader('Content-Length', totalSize)
              }
            } else {
              const len = upstream.headers.get('content-length')
              if (len && upstream.status === 200) res.setHeader('Content-Length', len)
            }
          }

          if (upstream.status === 200) {
            await pipeline(Readable.fromWeb(upstream.body), res)
            return
          }

          let chunkBytes = 0
          const reader = upstream.body.getReader()
          while (!clientClosed) {
            const { done, value } = await reader.read()
            if (done) break
            chunkBytes += value.byteLength
            if (!res.write(value)) {
              await new Promise((resolve) => res.once('drain', resolve))
            }
          }

          if (chunkBytes === 0) break
          offset += chunkBytes
          if (!totalSize && chunkBytes < CHUNK_SIZE_BYTES) break
        }

        if (!res.writableEnded) res.end()
        return
      } catch {
        if (res.headersSent) {
          if (!res.destroyed) res.destroy()
          return
        }
        // Fall back to yt-dlp below if googlevideo range stream rejected
      }
    } else {
      const controller = new AbortController()
      const connectTimer = setTimeout(() => controller.abort(), 5000)

      try {
        const extraHeaders =
          isPreview && req.headers.range ? { Range: req.headers.range } : {}
        const upstream = await fetch(format.downloadUrl, {
          headers: getStreamHeaders(format.downloadUrl, extraHeaders),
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
            if (upstream.status === 206) {
              res.status(206)
              const upstreamRange = upstream.headers.get('content-range')
              if (upstreamRange) res.setHeader('Content-Range', upstreamRange)
            }
            const acceptRanges = upstream.headers.get('accept-ranges')
            if (acceptRanges || isPreview) {
              res.setHeader('Accept-Ranges', acceptRanges || 'bytes')
            }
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
  }

  if (['jpg', 'png', 'webp', 'gif'].includes(ext)) {
    return res.status(502).json({ error: 'Failed to fetch image source' })
  }

  await ensureTempDir()
  const tempFilePath = path.join(TEMP_DIR, `${crypto.randomUUID()}.${ext}`)
  res.on('close', () => removeFileSafe(tempFilePath))

  try {
    let mergeFormatId = ''
    let mergeVideoUrl = ''
    let mergeAudioUrl = ''
    if (isMergeRequest) {
      const mergePayload = format.downloadUrl.replace('ytdlp-merge://', '')
      const [rawFmt = '', rawVid = '', rawAud = ''] = mergePayload.split('|')
      mergeFormatId = decodeURIComponent(rawFmt)
      try {
        const decodedVid = rawVid ? decodeURIComponent(rawVid) : ''
        const decodedAud = rawAud ? decodeURIComponent(rawAud) : ''
        if (/^https?:\/\//i.test(decodedVid) && /^https?:\/\//i.test(decodedAud)) {
          mergeVideoUrl = decodedVid
          mergeAudioUrl = decodedAud
        }
      } catch {
        // Ignore malformed optional merge URLs
      }
    }

    const mp3Raw = isMp3Request
      ? decodeURIComponent(format.downloadUrl.replace('ytdlp-audio://', ''))
      : ''
    const mp3SourceUrl = /^https?:\/\//i.test(mp3Raw) ? mp3Raw : ''
    let scaleHeight = 0
    let scaleSourceUrl = ''
    if (isScaleRequest) {
      const scalePayload = format.downloadUrl.replace('ytdlp-scale://', '')
      const [rawH, rawSrc = ''] = scalePayload.split('|')
      scaleHeight = Number(rawH) || 144
      if (rawSrc) {
        try {
          const decoded = decodeURIComponent(rawSrc)
          if (/^https?:\/\//i.test(decoded)) scaleSourceUrl = decoded
        } catch {
          // Ignore malformed optional scale source URL
        }
      }
    }

    const qMatch = String(format.quality || '').match(/(\d{2,4})p/i)
    const preferredHeight =
      !isMergeRequest && !isScaleRequest && !isAudio && qMatch ? Number(qMatch[1]) : 0

    await downloadWithYtDlp(format.request.url, tempFilePath, {
      isAudio,
      mergeFormatId,
      mergeVideoUrl,
      mergeAudioUrl,
      extractMp3: isMp3Request,
      mp3SourceUrl,
      scaleHeight,
      scaleSourceUrl,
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
