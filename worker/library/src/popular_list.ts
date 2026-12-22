// A language's popular books: the feed's title and the book ids in order.
export class PopularList {
    constructor(
        readonly title: string,
        readonly ids: string[],
    ) {}
}
