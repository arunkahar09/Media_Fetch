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
const MAX_INSPECT_CACHE_SIZE = 150
const memoryInspectCache = new Map()
const inFlightInspects = new Map()

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'igsh',
  'igshid',
  'fbclid',
  'si',
  'feature',
  'ref',
])

function canonicalCacheKey(rawUrl, options = {}) {
  let normalized = rawUrl
  try {
    const parsed = new URL(rawUrl)
    for (const key of [...parsed.searchParams.keys()]) {
      if (TRACKING_QUERY_PARAMS.has(key.toLowerCase()) || /^utm_/i.test(key)) {
        parsed.searchParams.delete(key)
      }
    }
    normalized = parsed.toString()
  } catch {
    normalized = rawUrl
  }
  return `${normalized}:${options.offset || 0}:${options.limit || 24}`
}

async function getCachedInspect(url, options = {}) {
  const cacheKey = canonicalCacheKey(url, options)
  if (redis && redis.status === 'ready') {
    try {
      const cached = await redis.get(`inspect:v10:${cacheKey}`)
      if (cached) return JSON.parse(cached)
    } catch {
      // Ignore cache read errors
    }
  }

  const localEntry = memoryInspectCache.get(cacheKey)
  if (localEntry && localEntry.expiresAt > Date.now()) {
    // True O(1) LRU promotion: move accessed entry to MRU tail.
    memoryInspectCache.delete(cacheKey)
    memoryInspectCache.set(cacheKey, localEntry)
    return localEntry.data
  }
  memoryInspectCache.delete(cacheKey)
  return null
}

async function setCachedInspect(url, data, options = {}) {
  const cacheKey = canonicalCacheKey(url, options)
  if (redis && redis.status === 'ready') {
    try {
      await redis.set(`inspect:v10:${cacheKey}`, JSON.stringify(data), 'EX', 600)
      return
    } catch {
      // Ignore cache write errors
    }
  }

  if (memoryInspectCache.has(cacheKey)) {
    memoryInspectCache.delete(cacheKey)
  } else if (memoryInspectCache.size >= MAX_INSPECT_CACHE_SIZE) {
    const lruKey = memoryInspectCache.keys().next().value
    memoryInspectCache.delete(lruKey)
  }
  memoryInspectCache.set(cacheKey, {
    data,
    expiresAt: Date.now() + INSPECT_CACHE_TTL_MS,
  })
}

async function inspectController(req, res) {
  const startedAt = Date.now()
  const url = req.validatedUrl
  const platform = detectPlatform(url)

  if (!platform) {
    return res.status(400).json({
      error:
        'Unsupported platform. Public Instagram, YouTube, Facebook, TikTok, X, Snapchat, or direct media links are currently supported.',
    })
  }

  const options = req.inspectOptions || { offset: 0, limit: 24 }
  const cached = await getCachedInspect(url, options)
  if (cached) {
    console.log(`[inspect] ${platform.id} cache-hit ${Date.now() - startedAt}ms`)
    return res.json(cached)
  }

  const flightKey = canonicalCacheKey(url, options)
  let pending = inFlightInspects.get(flightKey)
  if (!pending) {
    pending = inspectMedia(url, platform, options).finally(() => {
      inFlightInspects.delete(flightKey)
    })
    inFlightInspects.set(flightKey, pending)
  }
  const data = await pending

  if (data?.kind === 'profile') {
    await setCachedInspect(url, data, options)
    console.log(`[inspect] ${platform.id} profile ${Date.now() - startedAt}ms`)
    return res.json(data)
  }

  if (data?.kind === 'collection') {
    const items = await Promise.all(
      (data.items || []).map(async (item) => {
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
        return {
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
        }
      }),
    )
    const responsePayload = { ...data, items }
    await setCachedInspect(url, responsePayload, options)
    console.log(`[inspect] ${platform.id} collection(${items.length}) ${Date.now() - startedAt}ms`)
    return res.json(responsePayload)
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

  const responsePayload = {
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
  }
  await setCachedInspect(url, responsePayload, options)
  console.log(`[inspect] ${platform.id} fresh ${Date.now() - startedAt}ms`)
  return res.json(responsePayload)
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

const PREPARED_TTL_MS = 3 * 60 * 1000
const preparedFiles = new Map()
const inFlightPrepares = new Map()

function clearPreparedEntry(formatId) {
  const entry = preparedFiles.get(formatId)
  if (!entry) return
  clearTimeout(entry.timer)
  preparedFiles.delete(formatId)
  removeFileSafe(entry.filePath)
}

function storePreparedFile(formatId, filePath) {
  clearPreparedEntry(formatId)
  const timer = setTimeout(() => {
    const current = preparedFiles.get(formatId)
    if (current?.filePath === filePath) {
      preparedFiles.delete(formatId)
      removeFileSafe(filePath)
    }
  }, PREPARED_TTL_MS)
  if (typeof timer.unref === 'function') timer.unref()
  preparedFiles.set(formatId, { filePath, expiresAt: Date.now() + PREPARED_TTL_MS, timer })
}

async function takePreparedFile(formatId, keepForRange = false) {
  const entry = preparedFiles.get(formatId)
  if (!entry) return null
  if (entry.expiresAt <= Date.now()) {
    clearPreparedEntry(formatId)
    return null
  }
  try {
    await fsp.access(entry.filePath)
  } catch {
    clearPreparedEntry(formatId)
    return null
  }
  if (!keepForRange) {
    clearTimeout(entry.timer)
    preparedFiles.delete(formatId)
  }
  return entry.filePath
}

function parseDownloadFormat(format, ext) {
  const isMergeRequest = format.downloadUrl.startsWith('ytdlp-merge://')
  const isMp3Request = format.downloadUrl.startsWith('ytdlp-audio://')
  const isScaleRequest = format.downloadUrl.startsWith('ytdlp-scale://')
  const isHls = /\.m3u8(\?|$)/i.test(format.downloadUrl)
  const isRangeCdn = /googlevideo\.com/i.test(format.downloadUrl)
  const isAudio = ext === 'mp3' || ext === 'm4a'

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

  return {
    isMergeRequest,
    isMp3Request,
    isScaleRequest,
    isHls,
    isRangeCdn,
    isAudio,
    needsServerProcessing: isMergeRequest || isMp3Request || isScaleRequest || isHls,
    downloadOptions: {
      isAudio,
      mergeFormatId,
      mergeVideoUrl,
      mergeAudioUrl,
      extractMp3: isMp3Request,
      mp3SourceUrl,
      scaleHeight,
      scaleSourceUrl,
      preferredHeight,
    },
  }
}

async function prepareTempFile(format, ext, parsed) {
  const existing = await takePreparedFile(format.id, true)
  if (existing) return existing

  let pending = inFlightPrepares.get(format.id)
  if (!pending) {
    pending = (async () => {
      await ensureTempDir()
      const tempFilePath = path.join(TEMP_DIR, `${crypto.randomUUID()}.${ext}`)
      try {
        await downloadWithYtDlp(format.request.url, tempFilePath, parsed.downloadOptions)
        storePreparedFile(format.id, tempFilePath)
        return tempFilePath
      } catch (err) {
        await removeFileSafe(tempFilePath)
        throw err
      }
    })().finally(() => {
      inFlightPrepares.delete(format.id)
    })
    inFlightPrepares.set(format.id, pending)
  }
  return pending
}

async function isDirectUrlAlive(mediaUrl) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    const extra = /googlevideo\.com/i.test(mediaUrl) ? { Range: 'bytes=0-1' } : {}
    const res = await fetch(mediaUrl, {
      headers: getStreamHeaders(mediaUrl, extra),
      signal: controller.signal,
    })
    res.body?.cancel().catch(() => {})
    if (!res.ok) {
      console.error('Direct URL probe returned HTTP', res.status)
      return false
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase()
    if (
      ct.includes('text/html') ||
      ct.includes('application/xhtml') ||
      ct.includes('application/json') ||
      ct.includes('text/plain') ||
      ct.includes('text/xml') ||
      ct.includes('application/xml')
    ) {
      console.error('Direct URL probe returned non-media content-type:', ct)
      return false
    }
    return true
  } catch (err) {
    console.error('Direct URL probe failed:', err?.message || err)
    return false
  } finally {
    clearTimeout(timer)
  }
}

async function prepareController(req, res) {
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
  const parsed = parseDownloadFormat(format, ext)

  if (!parsed.needsServerProcessing) {
    const alive = await isDirectUrlAlive(format.downloadUrl)
    if (alive) {
      return res.json({ ready: true, direct: true })
    }
    if (['jpg', 'png', 'webp', 'gif'].includes(ext)) {
      return res.status(502).json({ error: 'Failed to fetch image source' })
    }
  }

  await prepareTempFile(format, ext, parsed)
  return res.json({ ready: true, direct: false })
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
  const parsed = parseDownloadFormat(format, ext)
  const { isRangeCdn, needsServerProcessing } = parsed

  const earlyPrepared = await takePreparedFile(format.id, isPreview)
  if (earlyPrepared) {
    if (!isPreview) {
      res.on('close', () => removeFileSafe(earlyPrepared))
    }
    res.setHeader('Content-Disposition', contentDisposition)
    return res.sendFile(earlyPrepared, (sendErr) => {
      if (!isPreview) removeFileSafe(earlyPrepared)
      if (sendErr && !res.headersSent) {
        res.status(500).json({ error: 'Failed to send downloaded file' })
      }
    })
  }

  if (!needsServerProcessing) {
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
      const connectTimer = setTimeout(() => controller.abort(), 8000)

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
        } else {
          console.error('Direct stream upstream rejected:', upstream.status)
        }
      } catch (streamErr) {
        clearTimeout(connectTimer)
        console.error('Direct stream fetch failed:', streamErr?.message || streamErr)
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

  const preparedPath = await takePreparedFile(format.id, isPreview)
  if (preparedPath) {
    if (!isPreview) {
      res.on('close', () => removeFileSafe(preparedPath))
    }
    res.setHeader('Content-Disposition', contentDisposition)
    return res.sendFile(preparedPath, (sendErr) => {
      if (!isPreview) removeFileSafe(preparedPath)
      if (sendErr && !res.headersSent) {
        res.status(500).json({ error: 'Failed to send downloaded file' })
      }
    })
  }

  await ensureTempDir()
  const tempFilePath = path.join(TEMP_DIR, `${crypto.randomUUID()}.${ext}`)
  const cleanupTemp = () => {
    if (!isPreview) removeFileSafe(tempFilePath)
  }
  res.on('close', cleanupTemp)

  try {
    await downloadWithYtDlp(format.request.url, tempFilePath, parsed.downloadOptions)
    if (isPreview) storePreparedFile(format.id, tempFilePath)

    res.setHeader('Content-Disposition', contentDisposition)
    return res.sendFile(tempFilePath, (sendErr) => {
      cleanupTemp()
      if (sendErr && !res.headersSent) {
        res.status(500).json({ error: 'Failed to send downloaded file' })
      }
    })
  } catch (err) {
    await removeFileSafe(tempFilePath)
    throw err
  }
}

module.exports = { inspectController, historyController, prepareController, downloadController }
