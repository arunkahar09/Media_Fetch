const IORedis = require('ioredis')

const redisConnection = process.env.REDIS_URL
  ? new IORedis(process.env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    })
  : null

if (redisConnection) {
  redisConnection.on('error', (err) => {
    console.error('Redis error:', err.message)
  })
}

module.exports = redisConnection
