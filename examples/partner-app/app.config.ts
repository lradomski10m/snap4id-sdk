import type { ConfigContext, ExpoConfig } from 'expo/config';
import { withAndroidManifest, withInfoPlist, type ConfigPlugin } from 'expo/config-plugins';

const isDevelopment = process.env.APP_VARIANT === 'development';
// Google Play build (APP_VARIANT=play, README "Google Play internal testing"): the release is signed with an upload
// key given as Gradle properties (plugins/with-play-signing.js).
const isPlay = process.env.APP_VARIANT === 'play';
// A Play build for a LOCAL page (EXPO_PUBLIC_SNAP4ID_ORIGIN over plain http, reached through `adb reverse`) needs
// cleartext; an https origin (Snap4ID) keeps the platform default.
const playCleartext = isPlay && (process.env.EXPO_PUBLIC_SNAP4ID_ORIGIN ?? '').startsWith('http://');
const BUNDLE_ID = process.env.APP_BUNDLE_ID ?? 'dev.snap4id.examples.partnerapp';
// A build under another bundle id (APP_BUNDLE_ID set, e.g. your own app's for a receipt check that compares bundle
// ids) gets its own link schemes, so it can sit beside the default build on one device without taking its links.
const SUFFIX = process.env.APP_BUNDLE_ID ? 'store' : '';

/**
 * Development builds reach the local Snap4ID page and backend over plain HTTP (127.0.0.1 / 10.0.2.2 / private LAN IPs). Other builds keep
 * the platform defaults (HTTPS only).
 */
const withDevNetworking: ConfigPlugin = (config) => {
  if (playCleartext) {
    return withAndroidManifest(config, (mod) => {
      const application = mod.modResults.manifest.application?.[0];
      if (application) application.$['android:usesCleartextTraffic'] = 'true';
      return mod;
    });
  }
  if (!isDevelopment) return config;
  config = withInfoPlist(config, (mod) => {
    mod.modResults.NSAppTransportSecurity = {
      ...((mod.modResults.NSAppTransportSecurity as object | undefined) ?? {}),
      NSAllowsLocalNetworking: true,
      // Plain-http WebView pages on a LAN IP (a real iPhone reaching the dev machine over Wi-Fi)
      NSAllowsArbitraryLoadsInWebContent: true,
    };
    return mod;
  });
  return withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    if (application) application.$['android:usesCleartextTraffic'] = 'true';
    return mod;
  });
};

export default ({ config }: ConfigContext): ExpoConfig =>
  withDevNetworking({
    ...config,
    // A build under another bundle id (APP_BUNDLE_ID set) sits beside the default build on one device: its own, unmistakable name.
    name: SUFFIX ? 'Partner app (StoreKit)' : isDevelopment ? 'Partner app (dev)' : 'Partner app',
    slug: SUFFIX ? 'partner-app-store' : 'partner-app',
    scheme: `partnerapp${SUFFIX}`,
    version: '0.1.0',
    orientation: 'portrait',
    userInterfaceStyle: 'automatic',
    ios: {
      bundleIdentifier: BUNDLE_ID,
      appleTeamId: process.env.APPLE_TEAM_ID,
      supportsTablet: false,
      infoPlist: { ITSAppUsesNonExemptEncryption: false },
    },
    android: { package: BUNDLE_ID, versionCode: Number(process.env.PLAY_VERSION_CODE) || 1 },
    plugins: [
      'expo-router',
      // Camera and photo-library usage texts and the Android camera permission (options: see the component README).
      '@snap4id-sdk/app-embed',
      'expo-iap',
      // Development only: Xcode local StoreKit testing (ios-storekit/PartnerApp.storekit) for Run from Xcode.
      ...(isDevelopment ? ['./plugins/with-storekit-config'] : []),
      ...(isPlay ? ['./plugins/with-play-signing'] : []),
      [
        'expo-media-library',
        {
          savePhotosPermission: 'Save your finished photos to your photo library.',
          photosPermission: false,
          granularPermissions: ['photo'],
        },
      ],
    ],
    experiments: { typedRoutes: true },
  });
