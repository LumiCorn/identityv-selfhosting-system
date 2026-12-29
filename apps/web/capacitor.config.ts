import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.lumi.identityvselfhosting',
  appName: '代送记账',
  webDir: 'dist',
  android: {
    backgroundColor: '#f4f5f7',
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
