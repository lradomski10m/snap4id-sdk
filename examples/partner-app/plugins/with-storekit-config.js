const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

/**
 * Wires a StoreKit configuration file into the generated iOS project, so a Run from Xcode uses Xcode's local StoreKit
 * testing (the real purchase sheet, no App Store Connect product, no account).
 *
 * The file: `ios-storekit/PartnerApp.storekit` (one consumable, `dev.snap4id.test.photo`, the fake Snap4ID page's
 * product), or your own with `STOREKIT_CONFIG_FILE=<path relative to this app>` at prebuild.
 * What it does: copies the file next to the Xcode project (ios/<ProjectName>/PartnerApp.storekit) and adds
 * <StoreKitConfigurationFileReference identifier="../<ProjectName>/PartnerApp.storekit"/> (relative to the .xcodeproj) to the
 * shared scheme's LaunchAction.
 * Limits: applied only when Xcode launches the app (Product → Run); `expo run:ios` installs and launches without it. A StoreKit configuration is a scheme setting, never part of a built or
 * archived app. The scheme file exists only after prebuild, so a project created before this plugin ran needs
 * `expo prebuild --clean`; the file is not added to the Xcode project's resources (the scheme references it by path).
 */
const STOREKIT_FILE = 'PartnerApp.storekit';
const SOURCE = process.env.STOREKIT_CONFIG_FILE || path.join('ios-storekit', STOREKIT_FILE);
const LAUNCH_ACTION_OPEN = /<LaunchAction\b[^>]*>/;
const REFERENCE_PATTERN =
  /<StoreKitConfigurationFileReference[\s\S]*?\/>|<StoreKitConfigurationFileReference[\s\S]*?<\/StoreKitConfigurationFileReference>/;

/** Pure: returns the scheme XML with the StoreKit configuration reference set (idempotent). */
function setStoreKitReference(schemeXml, relativePath) {
  const reference = `<StoreKitConfigurationFileReference\n         identifier = "${relativePath}">\n      </StoreKitConfigurationFileReference>`;
  const cleaned = schemeXml.replace(REFERENCE_PATTERN, '');
  const open = LAUNCH_ACTION_OPEN.exec(cleaned);
  if (!open) return schemeXml;
  const end = cleaned.indexOf('</LaunchAction>');
  if (end === -1) return schemeXml;
  return `${cleaned.slice(0, end)}   ${reference}\n   ${cleaned.slice(end)}`;
}

const withStoreKitConfig = (config) =>
  withDangerousMod(config, [
    'ios',
    (mod) => {
      const { projectRoot, platformProjectRoot, projectName } = mod.modRequest;
      const target = path.join(platformProjectRoot, projectName, STOREKIT_FILE);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(projectRoot, SOURCE), target);

      const schemesDir = path.join(platformProjectRoot, `${projectName}.xcodeproj`, 'xcshareddata', 'xcschemes');
      const scheme = path.join(schemesDir, `${projectName}.xcscheme`);
      if (fs.existsSync(scheme)) {
        const xml = fs.readFileSync(scheme, 'utf8');
        // Xcode stores the path relative to the .xcodeproj (verified on Xcode 26.4: picking the file in
        // Edit Scheme > Options writes "../<Folder>/PartnerApp.storekit"); relative to the schemes dir it shows red
        // and Xcode drops the configuration at launch.
        const xcodeproj = path.join(platformProjectRoot, `${projectName}.xcodeproj`);
        const relative = path.relative(xcodeproj, target).split(path.sep).join('/');
        fs.writeFileSync(scheme, setStoreKitReference(xml, relative));
      }
      return mod;
    },
  ]);

module.exports = withStoreKitConfig;
module.exports.setStoreKitReference = setStoreKitReference;
