const { Queue, Worker } = require('bullmq')
const connection = require('../lib/redis')
const { detectPlatform } = require('../services/platform.service')
const { inspectMedia } = require('../services/media.service')

const mediaQueue = new Queue('media-inspect', { connection })

function startMediaWorker() {
  return new Worker(
    'media-inspect',
    async (job) => {
      const platform = detectPlatform(job.data.url)
      if (!platform) throw new Error('Unsupported platform')
      return inspectMedia(job.data.url, platform)
    },
    { connection },
  )
}

module.exports = { mediaQueue, startMediaWorker }