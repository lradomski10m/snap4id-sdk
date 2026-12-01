const { withInfoPlist, withAndroidManifest, AndroidConfig } = require('@expo/config-plugins');

const DEFAULTS = {
  cameraPermission: 'Allow $(PRODUCT_NAME) to use the camera to take your photo.',
  photosPermission: 'Allow $(PRODUCT_NAME) to access your photos so you can choose one.',
  savePhotosPermission: 'Allow $(PRODUCT_NAME) to save your finished photos to your library.',
};

const CAMERA = 'android.permission.CAMERA';

/**
 * @param {import('@expo/config-plugins').ExpoConfig} config
 * @param {{ cameraPermission?: string, photosPermission?: string, savePhotosPermission?: string }} [options]
 *   Texts override the defaults; without an option an existing value in the app's own Info.plist is kept.
 */
function withSnap4Id(config, options = {}) {
  const text = (key) => options[key] ?? DEFAULTS[key];
  const keys = [
    ['NSCameraUsageDescription', 'cameraPermission'],
    ['NSPhotoLibraryUsageDescription', 'photosPermission'],
    ['NSPhotoLibraryAddUsageDescription', 'savePhotosPermission'],
  ];
  config = withInfoPlist(config, (mod) => {
    for (const [plistKey, option] of keys) {
      if (options[option] !== undefined || !mod.modResults[plistKey]) mod.modResults[plistKey] = text(option);
    }
    return mod;
  });
  return withAndroidManifest(config, (mod) => {
    AndroidConfig.Permissions.ensurePermission(mod.modResults, CAMERA);
    return mod;
  });
}

module.exports = withSnap4Id;
module.exports.DEFAULTS = DEFAULTS;
