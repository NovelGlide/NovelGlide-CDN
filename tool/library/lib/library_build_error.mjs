// =============================================================================
// tool/library/lib/library_build_error.mjs
//
// What the library build throws when a catalog entry, a source or a tool does
// not give it what it needs. The message names the book or the URL.
// =============================================================================
export class LibraryBuildError extends Error {
    constructor(message) {
        super(message);
        this.name = 'LibraryBuildError';
    }
}
