/** The npm entry. Importing it does nothing by itself. */
import { mountInline, openModal } from './default-entry';
import type { Handle, Options } from './types';

export type * from './types';

/** A copy that keeps getters: `/react` passes `theme` and `copy` so, to have them read at each opening. */
const withOrigin = (options: Options): Options =>
  Object.defineProperties({} as Options, {
    ...Object.getOwnPropertyDescriptors(options),
    origin: { value: options.origin ?? 'https://snap4.id', enumerable: true },
  });

/** Opens the window over the page. */
export const open = (options: Options): Handle => openModal(withOrigin(options));
/** Puts Snap4ID into `element`. */
export const mount = (element: HTMLElement, options: Options): Handle => mountInline(element, withOrigin(options));
