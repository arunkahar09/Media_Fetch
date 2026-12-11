function notFoundHandler(_req, res) {
  res.status(404).json({ error: 'Route not found' })
}

function errorHandler(err, _req, res, _next) {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body' })
  }

  if (
    err?.name === 'PrismaClientInitializationError' ||
    err?.code === 'P1001' ||
    err?.code === 'P2021'
  ) {
    console.error('Database error:', err.message)
    return res.status(503).json({
      error:
        'Database is not ready. Check DATABASE_URL in .env and run Prisma migrations.',
    })
  }

  console.error(err)
  return res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
  })
}

module.exports = { notFoundHandler, errorHandler }
