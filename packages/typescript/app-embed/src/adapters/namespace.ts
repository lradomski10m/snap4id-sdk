import { Directory, Paths } from 'expo-file-system';

const ROOT_DIRECTORY = 'snap4id';
export const DEFAULT_NAMESPACE = 'default';

/** `<documents>/snap4id/<namespace>/`: everything the component keeps for one app user. */
export function namespaceDirectory(namespace: string = DEFAULT_NAMESPACE): Directory {
  return new Directory(Paths.document, ROOT_DIRECTORY, encodeURIComponent(namespace || DEFAULT_NAMESPACE));
}
