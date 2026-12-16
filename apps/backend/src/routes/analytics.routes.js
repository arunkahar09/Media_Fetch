const express = require('express')
const {
  trackVisitController,
  statsController,
} = require('../controllers/analytics.controller')

const router = express.Router()

router.post('/visit', trackVisitController)
router.get('/stats', statsController)

module.exports = router
