require('dotenv').config()

const app = require('./app')
const { cleanupOldTempFiles } = require('./utils/cleanup')
const PORT = process.env.PORT || 3001

app.listen(PORT, () => {
  console.log(`Backend running at http://localhost:${PORT}`)
  cleanupOldTempFiles()
  setInterval(() => cleanupOldTempFiles(), 10 * 60 * 1000).unref()
})