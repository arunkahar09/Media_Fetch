const { inspectWithYtDlp, downloadWithYtDlp } = require('./providers/ytdlp.shared')

const providers = {
  direct: require('./providers/direct.provider'),
  instagram: require('./providers/instagram.provider'),
  youtube: require('./providers/youtube.provider'),
  facebook: require('./providers/facebook.provider'),
  tiktok: require('./providers/tiktok.provider'),
  x: require('./providers/x.provider'),
  snapchat: require('./providers/snapchat.provider'),
}

async function inspectMedia(url, platform) {
  const provider = providers[platform?.id]
  if (provider?.inspect) {
    return provider.inspect(url, platform)
  }
  return inspectWithYtDlp(url, platform)
}

module.exports = { inspectMedia, downloadWithYtDlp }
