// How many times one book was downloaded.
export class BookDownloads {
    constructor(
        readonly language: string,
        readonly id: string,
        readonly downloads: number,
    ) {}
}
