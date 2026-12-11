const express = require('express')
const { validateMediaUrl } = require('../middleware/validateUrl')
const {
  inspectController,
  historyController,
  downloadController,
} = require('../controllers/media.controller')

const router = express.Router()

router.post('/inspect', validateMediaUrl, inspectController)
router.get('/history', historyController)
router.get('/download/:formatId', downloadController)

module.exports = router