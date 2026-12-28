import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.pokedex.liquidglass',
  appName: '宝可梦图鉴',
  webDir: 'dist-android',
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
  },
}

export default config
