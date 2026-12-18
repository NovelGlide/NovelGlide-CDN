import type { RouteKind } from './route_kind.ts';

// A file served from the bucket as it is: the manifest or a pack.
export class DictionaryRoute {
    constructor(
        readonly kind: RouteKind,
        readonly key: string,
        readonly contentType: string,
        readonly cacheControl: string,
    ) {}
}
