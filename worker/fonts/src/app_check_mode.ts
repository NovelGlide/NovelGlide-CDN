// What the Worker does with a request that fails App Check.
export enum AppCheckMode {
    // Record the result and serve the file anyway.
    Log = 'log',
    // Refuse the request with a 401.
    Enforce = 'enforce',
}
