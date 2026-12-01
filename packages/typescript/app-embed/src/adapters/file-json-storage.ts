import { Directory, File } from 'expo-file-system';
import { CorruptDocumentError, type JsonStore } from '../core';
import { namespaceDirectory } from './namespace';

const STORE_DIRECTORY = 'store';
const DOCUMENT_SUFFIX = '.json';
const TEMP_SUFFIX = '.tmp';
const CORRUPT_SUFFIX = '.corrupt';

/**
 * One JSON file per document name under `snap4id/<namespace>/store/` in the documents directory; writes go to a temp
 * file first and are moved into place (atomic rename).
 */
export class FileJsonStorage implements JsonStore {
  private readonly directory: Directory;

  constructor(namespace?: string, directory?: Directory) {
    this.directory = directory ?? new Directory(namespaceDirectory(namespace), STORE_DIRECTORY);
  }

  async read<T>(name: string): Promise<T | null> {
    const file = this.documentFile(name);
    if (!file.exists) return null;
    const text = await file.text();
    try {
      return JSON.parse(text) as T;
    } catch {
      // Keep the bad content for inspection (one copy, the latest), then let the reader start the document over.
      const aside = new File(this.directory, `${encodeURIComponent(name)}${DOCUMENT_SUFFIX}${CORRUPT_SUFFIX}`);
      await file.move(aside, { overwrite: true });
      throw new CorruptDocumentError(name, aside.uri);
    }
  }

  async write<T>(name: string, value: T): Promise<void> {
    this.directory.create({ intermediates: true, idempotent: true });
    const temp = new File(this.directory, `${encodeURIComponent(name)}${DOCUMENT_SUFFIX}${TEMP_SUFFIX}`);
    if (temp.exists) temp.delete();
    temp.create();
    await temp.write(JSON.stringify(value));
    await temp.move(this.documentFile(name), { overwrite: true });
  }

  async clear(): Promise<void> {
    if (this.directory.exists) this.directory.delete();
  }

  private documentFile(name: string): File {
    return new File(this.directory, `${encodeURIComponent(name)}${DOCUMENT_SUFFIX}`);
  }
}
