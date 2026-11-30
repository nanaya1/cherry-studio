const { CHINA_EDITION, getReleaseChannel } = require('./scripts/release/edition')

module.exports = async function createChinaEditionConfig({ packageMetadata }) {
  const { version } = await packageMetadata.value

  return {
    extends: './electron-builder.yml',
    appId: 'com.meacowork.desktop.cn',
    extraMetadata: {
      cherryEdition: CHINA_EDITION
    },
    // MEA:cherry-service-access Keep generating release manifests with a non-routable update origin.
    publish: {
      provider: 'generic',
      // url: 'https://releases.cherry-ai.com',
      url: 'https://updates.meacowork.invalid',
      useMultipleRangeRequest: false,
      channel: getReleaseChannel(version, CHINA_EDITION)
    }
  }
}
