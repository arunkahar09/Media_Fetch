const express = require('express')
const { validateMediaUrl } = require('../middleware/validateUrl')
const {
  inspectController,
  historyController,
  prepareController,
  downloadController,
} = require('../controllers/media.controller')

const router = express.Router()

router.post('/inspect', validateMediaUrl, inspectController)
router.get('/history', historyController)
router.post('/prepare/:formatId', prepareController)
router.get('/download/:formatId', downloadController)

module.exports = router