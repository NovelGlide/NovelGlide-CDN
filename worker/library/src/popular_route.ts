import type { Language } from './language.ts';
import { RouteKind } from './route_kind.ts';

// One language's popular books.
export class PopularRoute {
    readonly kind = RouteKind.Popular;

    constructor(readonly language: Language) {}
}
