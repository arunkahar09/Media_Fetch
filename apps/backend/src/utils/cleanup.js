const fs = require('fs/promises')
const path = require('path')

const TEMP_DIR = path.join(__dirname, '../../tmp')

async function ensureTempDir() {
  await fs.mkdir(TEMP_DIR, { recursive: true })
}

async function removeFileSafe(filePath) {
  try {
    await fs.unlink(filePath)
  } catch {
    // Ignore if already deleted
  }
}

async function cleanupOldTempFiles(maxAgeMs = 15 * 60 * 1000) {
  try {
    await ensureTempDir()
    const files = await fs.readdir(TEMP_DIR)
    const now = Date.now()

    for (const file of files) {
      const fullPath = path.join(TEMP_DIR, file)
      const stat = await fs.stat(fullPath)
      if (stat.isFile() && now - stat.mtimeMs > maxAgeMs) {
        await removeFileSafe(fullPath)
      }
    }
  } catch (err) {
    console.error('Temp cleanup error:', err.message)
  }
}

module.exports = { TEMP_DIR, ensureTempDir, removeFileSafe, cleanupOldTempFiles }