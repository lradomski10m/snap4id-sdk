import { readFileSync } from 'node:fs';
import { ARTIFACT_DEFS } from './jobs';

const SAMPLE_PHOTO = new URL('../../assets/sample-photo.jpg', import.meta.url);

/** A minimal valid one-page PDF (text only), enough for a viewer to open. */
export function samplePdf(): Buffer {
  const stream = 'BT /F1 18 Tf 40 100 Td (Snap4ID fake page - sample sheet, test only) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export interface FileContent {
  mimeType: string;
  bytes: Buffer;
}

/** The sample artifacts, derived from the committed sample photo. */
export function loadSampleFiles(): Map<string, FileContent> {
  const photo = readFileSync(SAMPLE_PHOTO);
  const pdf = samplePdf();
  const files = new Map<string, FileContent>();
  for (const def of ARTIFACT_DEFS) {
    files.set(def.filename, { mimeType: def.mimeType, bytes: def.mimeType === 'application/pdf' ? pdf : photo });
  }
  return files;
}
