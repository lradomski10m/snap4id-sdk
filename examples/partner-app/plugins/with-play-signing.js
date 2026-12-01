const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Signs the release build with an upload key given as Gradle properties (never committed): PLAY_UPLOAD_STORE_FILE,
 * PLAY_UPLOAD_STORE_PASSWORD, PLAY_UPLOAD_KEY_ALIAS, PLAY_UPLOAD_KEY_PASSWORD. Pass them as `-P...` or as
 * ORG_GRADLE_PROJECT_<name> environment variables (README "Google Play internal testing"); keep the password out of files.
 * Without the properties the release build keeps the template's debug signing, so a normal build is unchanged.
 */
const MARKER = '// play-upload-signing';

/** Pure: returns the app build.gradle with the upload signing config added (idempotent). */
function applyPlaySigning(gradle) {
  if (gradle.includes(MARKER)) return gradle;
  const signing = `
    ${MARKER}
    if (findProperty('PLAY_UPLOAD_STORE_FILE')) {
        signingConfigs {
            upload {
                storeFile file(findProperty('PLAY_UPLOAD_STORE_FILE'))
                storePassword findProperty('PLAY_UPLOAD_STORE_PASSWORD')
                keyAlias findProperty('PLAY_UPLOAD_KEY_ALIAS')
                keyPassword findProperty('PLAY_UPLOAD_KEY_PASSWORD')
            }
        }
        buildTypes {
            release {
                signingConfig = signingConfigs.upload
            }
        }
    }
`;
  const anchor = /\n\s*packagingOptions \{/;
  if (!anchor.test(gradle)) return gradle;
  return gradle.replace(anchor, `${signing}$&`);
}

const withPlaySigning = (config) =>
  withAppBuildGradle(config, (mod) => {
    mod.modResults.contents = applyPlaySigning(mod.modResults.contents);
    return mod;
  });

module.exports = withPlaySigning;
module.exports.applyPlaySigning = applyPlaySigning;
