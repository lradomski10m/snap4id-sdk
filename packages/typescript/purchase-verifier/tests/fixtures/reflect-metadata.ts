/**
 * The minimal `Reflect` metadata API that `@peculiar/x509` 3 needs (its dependency `tsyringe` refuses to load
 * without one). The repository has no `reflect-metadata` / `@abraham/reflection` package; this covers exactly the
 * calls `tsyringe` makes (`defineMetadata`, `getMetadata`, `getOwnMetadata`). Test fixtures only; import it before
 * `@peculiar/x509`.
 */
type Key = string | symbol | undefined;
const store = new WeakMap<object, Map<Key, Map<unknown, unknown>>>();

function own(target: object, property: Key): Map<unknown, unknown> | undefined {
  return store.get(target)?.get(property);
}

const api = {
  defineMetadata(key: unknown, value: unknown, target: object, property?: Key): void {
    let byProperty = store.get(target);
    if (!byProperty) store.set(target, (byProperty = new Map()));
    let entries = byProperty.get(property);
    if (!entries) byProperty.set(property, (entries = new Map()));
    entries.set(key, value);
  },
  getOwnMetadata(key: unknown, target: object, property?: Key): unknown {
    return own(target, property)?.get(key);
  },
  getMetadata(key: unknown, target: object, property?: Key): unknown {
    for (let current: object | null = target; current; current = Object.getPrototypeOf(current)) {
      const entries = own(current, property);
      if (entries?.has(key)) return entries.get(key);
    }
    return undefined;
  },
};

const reflect = Reflect as unknown as Record<string, unknown>;
for (const [name, fn] of Object.entries(api)) {
  if (typeof reflect[name] !== 'function') reflect[name] = fn;
}
