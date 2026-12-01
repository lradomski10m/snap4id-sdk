/**
 * The pinned App Store trust anchor: Apple Root CA - G3. The DER is
 * `certs/AppleRootCA-G3.cer` (downloaded from https://www.apple.com/certificateauthority/AppleRootCA-G3.cer), kept
 * equal to the file by `tests/ios/apple-root.test.ts`. It is a constant so that neither a bundle nor the runtime reads
 * certificate files.
 *
 * The module refuses to load if the bytes below do not have the pinned SHA-256 fingerprint, so an edit to one without
 * the other cannot ship.
 */
import { createHash } from 'node:crypto';

/** SHA-256 of the DER of Apple Root CA - G3, as Apple publishes it (lower-case hex, no separators). */
export const APPLE_ROOT_CA_G3_SHA256 = '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179';

const APPLE_ROOT_CA_G3_BASE64 =
  'MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwSQXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQL' +
  'DB1BcHBsZSBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcNMTQwNDMw' +
  'MTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBSb290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRp' +
  'ZmljYXRpb24gQXV0aG9yaXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49AgEGBSuBBAAiA2IA' +
  'BJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtfTjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqX' +
  'l5dvMVztK517IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySrMA8GA1UdEwEB/wQFMAMBAf8w' +
  'DgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gAMGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWT' +
  'xnS4at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM6BgD56KyKA==';

/** The library's own copy, used as the default anchor; never handed out, so no caller can alter it. */
const PINNED = Buffer.from(APPLE_ROOT_CA_G3_BASE64, 'base64');

if (createHash('sha256').update(PINNED).digest('hex') !== APPLE_ROOT_CA_G3_SHA256) {
  throw new Error('purchase-verifier: the bundled Apple Root CA - G3 does not match its pinned SHA-256 fingerprint');
}

/** Apple Root CA - G3 (DER), the default App Store trust anchor. A copy: changing it changes nothing in the library. */
export const APPLE_ROOT_CA_G3: Uint8Array = new Uint8Array(PINNED);

/** The default trust anchors of App Store verification (internal; callers pass `trustAnchors` only in tests). */
export function defaultTrustAnchors(): readonly Uint8Array[] {
  return [PINNED];
}
