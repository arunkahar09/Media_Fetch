const prisma = require('../lib/prisma')

const VISITOR_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/

async function queryStats() {
  if (!prisma.visitor) {
    return {
      uniqueVisitors: 0,
      totalVisits: 0,
      todayVisitors: 0,
      totalMediaRequests: 0,
    }
  }

  const startOfToday = new Date()
  startOfToday.setUTCHours(0, 0, 0, 0)

  const [uniqueVisitors, visitAgg, todayVisitors, totalMediaRequests] =
    await Promise.all([
      prisma.visitor.count(),
      prisma.visitor.aggregate({ _sum: { visitCount: true } }),
      prisma.visitor.count({ where: { lastSeen: { gte: startOfToday } } }),
      prisma.mediaRequest.count(),
    ])

  return {
    uniqueVisitors,
    totalVisits: visitAgg?._sum?.visitCount || 0,
    todayVisitors,
    totalMediaRequests,
  }
}

async function trackVisitController(req, res) {
  const rawId = typeof req.body?.visitorId === 'string' ? req.body.visitorId.trim() : ''

  if (!VISITOR_ID_REGEX.test(rawId)) {
    return res.status(400).json({ error: 'Valid visitorId cookie is required' })
  }

  try {
    if (prisma.visitor) {
      await prisma.visitor.upsert({
        where: { visitorId: rawId },
        create: { visitorId: rawId, visitCount: 1 },
        update: { visitCount: { increment: 1 } },
      })
    }

    res.cookie('vd_visitor', rawId, {
      maxAge: 365 * 24 * 60 * 60 * 1000,
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
    })

    const stats = await queryStats()
    return res.json({ ok: true, ...stats })
  } catch (err) {
    console.error('Visitor tracking error:', err.message)
    return res.json({
      ok: false,
      uniqueVisitors: 0,
      totalVisits: 0,
      todayVisitors: 0,
      totalMediaRequests: 0,
    })
  }
}

async function statsController(_req, res) {
  try {
    const stats = await queryStats()
    return res.json(stats)
  } catch (err) {
    console.error('Visitor stats error:', err.message)
    return res.json({
      uniqueVisitors: 0,
      totalVisits: 0,
      todayVisitors: 0,
      totalMediaRequests: 0,
    })
  }
}

module.exports = { trackVisitController, statsController }
