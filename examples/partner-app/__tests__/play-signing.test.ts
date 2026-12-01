import { describe, expect, it } from '@jest/globals';

const { applyPlaySigning } = require('../plugins/with-play-signing') as {
  applyPlaySigning: (gradle: string) => string;
};

const GRADLE = `android {\n    buildTypes {\n        release {\n            signingConfig = signingConfigs.debug\n        }\n    }\n    packagingOptions {\n        jniLibs {}\n    }\n}\n`;

describe('with-play-signing', () => {
  it('adds an upload signing config read from Gradle properties, once', () => {
    const once = applyPlaySigning(GRADLE);
    expect(once).toContain("findProperty('PLAY_UPLOAD_STORE_FILE')");
    expect(once).toContain('signingConfig = signingConfigs.upload');
    expect(once.indexOf('PLAY_UPLOAD_STORE_FILE')).toBeLessThan(once.indexOf('packagingOptions'));
    expect(applyPlaySigning(once)).toBe(once);
  });

  it('holds no credentials', () => {
    expect(applyPlaySigning(GRADLE)).not.toMatch(/storePassword '/);
  });

  it('leaves a file without the anchor unchanged', () => {
    expect(applyPlaySigning('android {}')).toBe('android {}');
  });
});
