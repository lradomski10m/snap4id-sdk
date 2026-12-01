/** Expo config plugin `withSnap4Id`, applied to a minimal config with the mods run in memory (introspect). */
import { describe, expect, it } from '@jest/globals';
import { compileModsAsync, withAndroidManifest } from '@expo/config-plugins';
import path from 'node:path';

type Options = { cameraPermission?: string; photosPermission?: string; savePhotosPermission?: string };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const withSnap4Id = require('../../app.plugin.js') as (config: object, options?: Options) => any;

const USAGE_KEYS = ['NSCameraUsageDescription', 'NSPhotoLibraryUsageDescription', 'NSPhotoLibraryAddUsageDescription'];

function minimal(ios: object = {}) {
  return {
    name: 'Host',
    slug: 'host',
    ios: { bundleIdentifier: 'com.example.host', ...ios },
    android: { package: 'com.example.host' },
  };
}

/** Runs the config's mods plus an outermost probe mod: mods run last-added first, so the probe sees the result. */
async function compile(plugin: (config: object) => object, ios?: object) {
  let permissions: string[] = [];
  const probed: any = plugin(
    withAndroidManifest(minimal(ios) as never, (mod) => {
      permissions = (mod.modResults.manifest['uses-permission'] ?? []).map((p) => p.$['android:name']);
      return mod;
    }),
  );
  const done = await compileModsAsync(probed, {
    projectRoot: path.resolve(__dirname, '../..'),
    platforms: ['ios', 'android'],
    introspect: true,
  });
  return { done: done as any, permissions };
}

async function applied(options?: Options, ios?: object) {
  const { done } = await compile((config) => withSnap4Id(config, options), ios);
  const plist = done.ios.infoPlist as Record<string, string>;
  const usage = Object.fromEntries(USAGE_KEYS.map((key) => [key, plist[key]]));
  return { done, usage };
}

describe('withSnap4Id', () => {
  it('adds the three iOS usage descriptions with default texts (snapshot)', async () => {
    const { usage } = await applied();
    expect(usage).toMatchInlineSnapshot(`
     {
       "NSCameraUsageDescription": "Allow $(PRODUCT_NAME) to use the camera to take your photo.",
       "NSPhotoLibraryAddUsageDescription": "Allow $(PRODUCT_NAME) to save your finished photos to your library.",
       "NSPhotoLibraryUsageDescription": "Allow $(PRODUCT_NAME) to access your photos so you can choose one.",
     }
    `);
  });

  it('adds android.permission.CAMERA', async () => {
    const { permissions } = await compile((config) => withSnap4Id(config));
    expect(permissions).toContain('android.permission.CAMERA');
  });

  it('custom texts override the defaults, also an existing Info.plist value', async () => {
    const { usage } = await applied(
      { cameraPermission: 'cam', photosPermission: 'photos', savePhotosPermission: 'save' },
      { infoPlist: { NSCameraUsageDescription: 'host text' } },
    );
    expect(usage).toEqual({
      NSCameraUsageDescription: 'cam',
      NSPhotoLibraryUsageDescription: 'photos',
      NSPhotoLibraryAddUsageDescription: 'save',
    });
  });

  it('keeps a text the host app already set when no option is given', async () => {
    const { usage } = await applied(undefined, { infoPlist: { NSCameraUsageDescription: 'host text' } });
    expect(usage.NSCameraUsageDescription).toBe('host text');
    expect(usage.NSPhotoLibraryUsageDescription).toMatch(/photos/);
  });

  it('is idempotent: applying twice adds the permission once', async () => {
    const { permissions } = await compile((config) => withSnap4Id(withSnap4Id(config)));
    expect(permissions.filter((name) => name === 'android.permission.CAMERA')).toHaveLength(1);
  });
});
