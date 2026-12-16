const express = require('express')
const cors = require('cors')
const rateLimit = require('express-rate-limit')
const { RedisStore } = require('rate-limit-redis')
const redis = require('./lib/redis')
const mediaRoutes = require('./routes/media.routes')
const analyticsRoutes = require('./routes/analytics.routes')
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler')

const app = express()
app.set('trust proxy', 1)

const allowedOrigins = (
  process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

app.use(cors({ origin: allowedOrigins }))
app.use(express.json({ limit: '16kb' }))

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  ...(redis
    ? {
        store: new RedisStore({
          sendCommand: (...args) => redis.call(...args),
        }),
      }
    : {}),
  message: { error: 'Too many requests, please try again later.' },
})

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'MediaFetch API',
  })
})

app.use('/api/media', apiLimiter, mediaRoutes)
app.use('/api/analytics', apiLimiter, analyticsRoutes)

app.use(notFoundHandler)
app.use(errorHandler)

module.exports = app
