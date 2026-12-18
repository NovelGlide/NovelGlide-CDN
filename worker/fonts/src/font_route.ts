import type { RouteKind } from './route_kind.ts';

// A file served from the bucket as it is: the manifest, a font or a licence.
export class FontRoute {
    constructor(
        readonly kind: RouteKind,
        readonly key: string,
        readonly contentType: string,
        readonly cacheControl: string,
    ) {}
}
