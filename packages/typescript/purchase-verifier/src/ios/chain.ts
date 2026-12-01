/**
 * The App Store certificate chain, the same checks as Apple's `SignedDataVerifier` with online
 * checks off: `x5c` holds exactly leaf, intermediate and root; each is issued and signed by the next; the root's DER
 * equals a pinned anchor; the root and intermediate are CAs and the leaf is not; the leaf carries Apple's receipt
 * signing marker and the intermediate Apple's WWDR intermediate marker; every certificate is valid at the
 * transaction's signed date (not "now", so an older purchase recovered later still verifies).
 *
 * Split in two because the signed date lives in the payload, which is read only after the signature verifies:
 * `checkAppleChain` (everything but validity) gives the leaf key; `isChainValidAt` runs once the payload is trusted.
 */
import { X509Certificate } from 'node:crypto';
import { certificateExtensionOids } from './der';
import { decodeX5cEntry } from './jws';

/** Apple's marker on the App Store receipt signing leaf (`Mac App Store and iTunes Store Receipt Signing`). */
export const APPLE_LEAF_MARKER_OID = '1.2.840.113635.100.6.11.1';
/** Apple's marker on the Worldwide Developer Relations intermediate CA. */
export const APPLE_INTERMEDIATE_MARKER_OID = '1.2.840.113635.100.6.2.1';

/** A chain that passed every check but validity. */
export interface AppleChain {
  readonly leaf: X509Certificate;
  readonly intermediate: X509Certificate;
  readonly root: X509Certificate;
}

/** Parses `x5c` entries into certificates. Null when any entry is not strict base64 DER of one certificate. */
export function parseX5c(x5c: readonly string[]): X509Certificate[] | null {
  const certificates: X509Certificate[] = [];
  for (const entry of x5c) {
    const der = decodeX5cEntry(entry);
    if (!der) return null;
    let certificate: X509Certificate;
    try {
      certificate = new X509Certificate(der);
    } catch {
      return null;
    }
    // Trailing bytes after the certificate: Node may accept them; the bytes must be exactly one certificate.
    if (!certificate.raw.equals(der)) return null;
    certificates.push(certificate);
  }
  return certificates;
}

function hasExtension(certificate: X509Certificate, oid: string): boolean {
  return certificateExtensionOids(certificate.raw)?.includes(oid) ?? false;
}

/** `issuer` issued `subject` (names and key identifiers) and signed it. */
function isIssuedAndSignedBy(subject: X509Certificate, issuer: X509Certificate): boolean {
  try {
    return subject.checkIssued(issuer) && subject.verify(issuer.publicKey);
  } catch {
    return false;
  }
}

/**
 * Every chain check but validity. Null when `x5c` is not exactly three certificates or any check fails. `anchors` are
 * DER certificates; the root must equal one byte for byte.
 */
export function checkAppleChain(x5c: readonly string[], anchors: readonly Uint8Array[]): AppleChain | null {
  if (x5c.length !== 3) return null;
  const certificates = parseX5c(x5c);
  if (!certificates) return null;
  const [leaf, intermediate, root] = certificates as [X509Certificate, X509Certificate, X509Certificate];

  if (!anchors.some((anchor) => root.raw.equals(anchor))) return null;
  if (!isIssuedAndSignedBy(root, root)) return null;
  if (!isIssuedAndSignedBy(intermediate, root)) return null;
  if (!isIssuedAndSignedBy(leaf, intermediate)) return null;
  if (!root.ca || !intermediate.ca || leaf.ca) return null;
  if (!hasExtension(intermediate, APPLE_INTERMEDIATE_MARKER_OID)) return null;
  if (!hasExtension(leaf, APPLE_LEAF_MARKER_OID)) return null;
  return { leaf, intermediate, root };
}

/** `notBefore <= at <= notAfter` (RFC 5280 §4.1.2.5: both bounds inclusive). */
export function isValidAt(certificate: X509Certificate, at: Date): boolean {
  const time = at.getTime();
  if (!Number.isFinite(time)) return false;
  return certificate.validFromDate.getTime() <= time && time <= certificate.validToDate.getTime();
}

/** Every certificate of the chain is valid at `at`. */
export function isChainValidAt(chain: AppleChain, at: Date): boolean {
  return isValidAt(chain.leaf, at) && isValidAt(chain.intermediate, at) && isValidAt(chain.root, at);
}
