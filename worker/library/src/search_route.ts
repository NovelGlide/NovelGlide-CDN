import type { Language } from './language.ts';
import { RouteKind } from './route_kind.ts';

// A search over one language's books.
export class SearchRoute {
    readonly kind = RouteKind.Search;

    constructor(readonly language: Language) {}
}
