import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { setStoreKitReference } = require('../plugins/with-storekit-config') as {
  setStoreKitReference: (xml: string, relative: string) => string;
};

describe('Xcode StoreKit testing configuration', () => {
  it("offers the fake Snap4ID page's product as a consumable", () => {
    const file = JSON.parse(readFileSync(join(__dirname, '../ios-storekit/PartnerApp.storekit'), 'utf8')) as {
      products: { productID: string; type: string }[];
    };
    expect(file.products).toEqual([
      expect.objectContaining({ productID: 'dev.snap4id.test.photo', type: 'Consumable' }),
    ]);
  });

  it('is referenced once from the scheme launch action', () => {
    const scheme = '<Scheme>\n   <LaunchAction buildConfiguration = "Debug">\n   </LaunchAction>\n</Scheme>';
    const twice = setStoreKitReference(
      setStoreKitReference(scheme, '../P/PartnerApp.storekit'),
      '../P/PartnerApp.storekit',
    );
    expect(twice.match(/StoreKitConfigurationFileReference>/g)).toHaveLength(1);
    expect(twice.indexOf('StoreKitConfigurationFileReference')).toBeLessThan(twice.indexOf('</LaunchAction>'));
  });
});
