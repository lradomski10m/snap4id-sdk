/**
 * A minimal, strict DER reader: just enough to list the extension OIDs of an X.509 certificate (Apple's
 * marker extensions are not exposed by `node:crypto`'s `X509Certificate`). Node has already parsed the certificate by
 * the time this runs; this walker still bounds-checks every length and refuses anything that is not definite-length
 * DER, so a malformed certificate yields null, never a throw or a partial answer.
 */

interface Tlv {
  /** The full identifier octet (class, constructed bit, tag number < 31). */
  readonly tag: number;
  /** Offset of the first content byte. */
  readonly start: number;
  /** Offset just past the last content byte. */
  readonly end: number;
}

const TAG_SEQUENCE = 0x30;
const TAG_OID = 0x06;
const TAG_BOOLEAN = 0x01;
const TAG_OCTET_STRING = 0x04;
/** `[3] EXPLICIT` in `TBSCertificate`: the extensions. */
const TAG_EXTENSIONS = 0xa3;

/** Reads one TLV at `offset`, which must end at or before `limit`. Null on anything malformed. */
function readTlv(der: Uint8Array, offset: number, limit: number): Tlv | null {
  if (offset + 2 > limit) return null;
  const tag = der[offset] as number;
  // High tag numbers (low five bits all set) never occur in a certificate's structure.
  if ((tag & 0x1f) === 0x1f) return null;
  const first = der[offset + 1] as number;
  let length: number;
  let start: number;
  if (first < 0x80) {
    length = first;
    start = offset + 2;
  } else {
    const count = first & 0x7f;
    // 0x80 is BER's indefinite length; more than four length bytes cannot occur in a certificate.
    if (count === 0 || count > 4 || offset + 2 + count > limit) return null;
    length = 0;
    for (let i = 0; i < count; i += 1) length = length * 256 + (der[offset + 2 + i] as number);
    // DER: the shortest form only.
    if (length < 0x80 || (der[offset + 2] as number) === 0) return null;
    start = offset + 2 + count;
  }
  const end = start + length;
  if (end > limit) return null;
  return { tag, start, end };
}

/** The TLVs directly inside a constructed value, which they must fill exactly. Null on anything malformed. */
function children(der: Uint8Array, parent: Tlv): Tlv[] | null {
  const out: Tlv[] = [];
  let offset = parent.start;
  while (offset < parent.end) {
    const child = readTlv(der, offset, parent.end);
    if (!child) return null;
    out.push(child);
    offset = child.end;
  }
  return out;
}

/** Decodes an OBJECT IDENTIFIER's content to dotted form. Null on a malformed encoding. */
export function decodeOid(content: Uint8Array): string | null {
  if (content.length === 0) return null;
  const arcs: number[] = [];
  let value = 0;
  let inArc = false;
  for (let i = 0; i < content.length; i += 1) {
    const byte = content[i] as number;
    // A leading 0x80 is a non-minimal encoding.
    if (!inArc && byte === 0x80) return null;
    value = value * 128 + (byte & 0x7f);
    if (value > Number.MAX_SAFE_INTEGER) return null;
    inArc = (byte & 0x80) !== 0;
    if (!inArc) {
      arcs.push(value);
      value = 0;
    }
  }
  if (inArc) return null;
  const head = arcs[0] as number;
  const firstArc = head < 40 ? 0 : head < 80 ? 1 : 2;
  return [firstArc, head - firstArc * 40, ...arcs.slice(1)].join('.');
}

/**
 * The OIDs of a certificate's extensions, in order. Null when the DER is not a well-formed certificate down to its
 * extensions; an empty list for a certificate without extensions.
 *
 * `Certificate ::= SEQUENCE { tbsCertificate, signatureAlgorithm, signatureValue }`; the extensions are the
 * `[3] EXPLICIT SEQUENCE OF Extension` element of `tbsCertificate`, and each
 * `Extension ::= SEQUENCE { extnID OID, critical BOOLEAN DEFAULT FALSE, extnValue OCTET STRING }`.
 */
export function certificateExtensionOids(der: Uint8Array): string[] | null {
  const certificate = readTlv(der, 0, der.length);
  if (!certificate || certificate.tag !== TAG_SEQUENCE || certificate.end !== der.length) return null;
  const certificateParts = children(der, certificate);
  if (!certificateParts || certificateParts.length !== 3) return null;
  const tbs = certificateParts[0] as Tlv;
  if (tbs.tag !== TAG_SEQUENCE) return null;
  const tbsParts = children(der, tbs);
  if (!tbsParts) return null;
  const extensionsWrapper = tbsParts.filter((part) => part.tag === TAG_EXTENSIONS);
  if (extensionsWrapper.length === 0) return [];
  if (extensionsWrapper.length > 1 || tbsParts[tbsParts.length - 1] !== extensionsWrapper[0]) return null;
  const wrapperParts = children(der, extensionsWrapper[0] as Tlv);
  if (!wrapperParts || wrapperParts.length !== 1) return null;
  const list = wrapperParts[0] as Tlv;
  if (list.tag !== TAG_SEQUENCE) return null;
  const extensions = children(der, list);
  if (!extensions || extensions.length === 0) return null;

  const oids: string[] = [];
  for (const extension of extensions) {
    if (extension.tag !== TAG_SEQUENCE) return null;
    const parts = children(der, extension);
    if (!parts || parts.length < 2 || parts.length > 3) return null;
    const [id, middle, last] = parts as [Tlv, Tlv, Tlv | undefined];
    if (id.tag !== TAG_OID) return null;
    if (last ? middle.tag !== TAG_BOOLEAN || last.tag !== TAG_OCTET_STRING : middle.tag !== TAG_OCTET_STRING) {
      return null;
    }
    const oid = decodeOid(der.subarray(id.start, id.end));
    if (oid === null) return null;
    oids.push(oid);
  }
  return oids;
}
