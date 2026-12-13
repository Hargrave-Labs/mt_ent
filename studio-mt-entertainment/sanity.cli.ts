import {defineCliConfig} from 'sanity/cli'

export default defineCliConfig({
  api: {
    projectId: 'nmjgru1q',
    dataset: 'production'
  },
  deployment: {
    // mtentertainment.sanity.studio, so `npm run deploy` doesn't ask which studio to deploy to
    appId: 'y8nbotnfnkx7zrq2xehk1xom',
    /**
     * Enable auto-updates for studios.
     * Learn more at https://www.sanity.io/docs/studio/latest-version-of-sanity#k47faf43faf56
     */
    autoUpdates: true,
  }
})
