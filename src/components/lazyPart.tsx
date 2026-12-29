import { type ComponentProps, type ComponentType, createElement, lazy, type LazyExoticComponent } from "react";

/** A part of the app that is fetched when it is first needed (like `React.lazy`), with two additions:
 * - `preload()` fetches it ahead, quietly, and never rejects; a part fetched ahead shows at once, with no waiting message;
 * - `retry()` forgets a failed fetch so the next render fetches it again (`React.lazy` alone remembers the failure for good). */
export interface LazyPart<P> {
  (props: P): ReturnType<typeof createElement>;
  preload: () => Promise<void>;
  retry: () => void;
  /** True once the part has arrived. */
  loaded: () => boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the same loose bound `React.lazy` has: the part's own props are read from it
export function lazyPart<T extends ComponentType<any>>(importer: () => Promise<{ default: T }>): LazyPart<ComponentProps<T>> {
  type P = ComponentProps<T>;
  let pending: Promise<{ default: T }> | null = null;
  let arrived: T | null = null;
  const load = () => {
    pending ??= importer().then(
      (module) => {
        arrived = module.default;
        return module;
      },
      (err: unknown) => {
        pending = null; // a failed fetch is not kept: the next try goes to the network again
        throw err;
      },
    );
    return pending;
  };
  let Inner: LazyExoticComponent<T> = lazy(load);
  const Part = ((props: P) => createElement((arrived ?? Inner) as ComponentType<P>, props)) as unknown as LazyPart<P>;
  Part.preload = () =>
    load().then(
      () => undefined,
      () => undefined,
    );
  Part.retry = () => {
    if (arrived) return;
    pending = null;
    Inner = lazy(load);
  };
  Part.loaded = () => arrived !== null;
  return Part;
}
