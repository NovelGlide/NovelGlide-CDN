// One book of a search index: its folded text to match and its ready <entry>.
export class SearchBook {
    constructor(
        readonly id: string,
        readonly text: string,
        readonly entry: string,
    ) {}
}
