import fs from 'fs';
import path from 'path';
import { hasAndroidClient } from './scripts/google-services.cjs';

const IS_DEV = process.env.APP_ENV === 'development';
const appPackage = IS_DEV ? 'com.elabins.pika.dev' : 'com.elabins.pika';

// Firebase config for server pushes (FCM), never committed (public repo). EAS builds get it
// from the file environment variable GOOGLE_SERVICES_JSON (a path); locally, put the file
// at ./google-services.json. It is always used from that one path, so the runtime
// fingerprint sees the same file on every machine, and .fingerprintignore leaves it out,
// so an OTA published without it still reaches builds made with it (the fingerprint also
// drops android.googleServicesFile from the config). It is only used when it has a client
// for this build's package: the Gradle plugin fails on a file without one, so dev builds
// (com.elabins.pika.dev) get no server pushes until that app is added in Firebase. Without
// the file the app builds and runs, just without server pushes.
const GOOGLE_SERVICES = './google-services.json';
const googleServicesPath = path.resolve(__dirname, GOOGLE_SERVICES);
const googleServicesSource = process.env.GOOGLE_SERVICES_JSON;
if (
  googleServicesSource &&
  fs.existsSync(googleServicesSource) &&
  path.resolve(googleServicesSource) !== googleServicesPath
) {
  fs.copyFileSync(googleServicesSource, googleServicesPath);
}
const googleServicesFile = hasAndroidClient(googleServicesPath, appPackage) ? GOOGLE_SERVICES : undefined;

export default {
  expo: {
    name: IS_DEV ? 'Pika (Dev)' : 'Pika',
    slug: 'pika',
    scheme: 'pika',
    version: '1.2.3',
    // OTA updates (EAS Update) only reach builds with the same native code.
    runtimeVersion: { policy: 'fingerprint' },
    updates: {
      url: 'https://u.expo.dev/22e0e671-4565-4627-b55c-c682985bce0d',
      checkAutomatically: 'ON_LOAD',
      fallbackToCacheTimeout: 0,
    },
    orientation: 'portrait',
    userInterfaceStyle: 'dark',
    icon: './assets/icons/ios-light.png',
    ios: {
      supportsTablet: false,
      bundleIdentifier: appPackage,
      icon: {
        light: './assets/icons/ios-light.png',
        dark: './assets/icons/ios-dark.png',
        tinted: './assets/icons/ios-tinted.png',
      },
      infoPlist: {
        NSCameraUsageDescription: 'Pika uses the camera to scan receipts and bills.',
        NSPhotoLibraryUsageDescription:
          'Pika accesses your photos to attach receipts to transactions.',
      },
      entitlements: {
        'aps-environment': 'development',
      },
    },
    android: {
      adaptiveIcon: {
        foregroundImage: './assets/icons/adaptive-icon.png',
        backgroundColor: '#0d1322',
      },
      package: appPackage,
      ...(googleServicesFile ? { googleServicesFile } : {}),
      permissions: [
        'android.permission.CAMERA',
        'android.permission.READ_MEDIA_IMAGES',
        // Self-update: open the installer for an APK downloaded from a GitHub release.
        'android.permission.REQUEST_INSTALL_PACKAGES',
      ],
      // Contacts are only read (import people); expo-contacts would also add WRITE_CONTACTS.
      blockedPermissions: ['android.permission.WRITE_CONTACTS'],
    },
    web: {
      output: 'static',
      favicon: './assets/favicon.png',
    },
    plugins: [
      'expo-router',
      'expo-secure-store',
      [
        'expo-splash-screen',
        {
          backgroundColor: '#0d1322',
          image: './assets/icons/splash-icon-dark.png',
          imageWidth: 180,
          resizeMode: 'contain',
          dark: {
            image: './assets/icons/splash-icon-dark.png',
            backgroundColor: '#0d1322',
          },
          light: {
            image: './assets/icons/splash-icon-light.png',
            backgroundColor: '#f4f6ff',
          },
        },
      ],
      [
        'expo-notifications',
        {
          // Android draws this as a silhouette: white on transparent, tinted with `color`.
          icon: './assets/icons/notification-icon.png',
          color: '#4d8eff',
          defaultChannel: 'default',
          sounds: [],
        },
      ],
      './modules/pika-share/app.plugin.js',
      [
        'expo-contacts',
        { contactsPermission: 'Pika reads your contacts only when you import people from them.' },
      ],
      'expo-web-browser',
      'expo-sharing',
    ],
    extra: {
      eas: {
        projectId: '22e0e671-4565-4627-b55c-c682985bce0d',
      },
      router: {},
    },
    owner: 'elabinnovations',
  },
};
