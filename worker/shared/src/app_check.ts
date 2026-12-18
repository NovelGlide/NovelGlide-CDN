// Verifies the Firebase App Check token a request carries in
// X-Firebase-AppCheck, as Firebase describes for a custom backend: an RS256
// JWT signed by a key from App Check's public JWKS, issued by
// https://firebaseappcheck.googleapis.com/<project number>, for the audience
// projects/<project number>, not expired. The JWKS is cached by jose (at most
// six hours, as Firebase asks).
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export const APP_CHECK_HEADER = 'X-Firebase-AppCheck';
const JWKS_URL = 'https://firebaseappcheck.googleapis.com/v1/jwks';
const JWKS_MAX_AGE_MS = 6 * 60 * 60 * 1000;
// A token is a few hundred bytes; anything far longer is not one.
const MAX_TOKEN_LENGTH = 4096;

export enum AppCheckResult {
    Valid = 'valid',
    Missing = 'missing',
    Invalid = 'invalid',
    // The JWKS could not be fetched: not the client's fault.
    Unverifiable = 'unverifiable',
    // The Worker was deployed without a project number.
    Unconfigured = 'unconfigured',
}

export class AppCheckVerifier {
    private readonly _keys: JWTVerifyGetKey;

    constructor(
        private readonly _projectNumber: string | undefined,
        keys?: JWTVerifyGetKey,
    ) {
        this._keys = keys ?? createRemoteJWKSet(new URL(JWKS_URL), { cacheMaxAge: JWKS_MAX_AGE_MS });
    }

    async verifyAsync(token: string | null): Promise<AppCheckResult> {
        if (!this._projectNumber || !/^\d+$/.test(this._projectNumber)) {
            return AppCheckResult.Unconfigured;
        }
        if (!token) {
            return AppCheckResult.Missing;
        }
        if (token.length > MAX_TOKEN_LENGTH) {
            return AppCheckResult.Invalid;
        }
        try {
            await jwtVerify(token, this._keys, {
                algorithms: ['RS256'],
                typ: 'JWT',
                issuer: `https://firebaseappcheck.googleapis.com/${this._projectNumber}`,
                audience: `projects/${this._projectNumber}`,
            });
            return AppCheckResult.Valid;
        } catch (error) {
            return this.isKeySetFailure(error) ? AppCheckResult.Unverifiable : AppCheckResult.Invalid;
        }
    }

    // A request passes App Check with a valid token, or when the keys could
    // not be fetched: an outage on Firebase's side is not the client's fault.
    isAccepted(result: AppCheckResult): boolean {
        return result === AppCheckResult.Valid || result === AppCheckResult.Unverifiable;
    }

    private isKeySetFailure(error: unknown): boolean {
        const code = (error as { code?: string } | null)?.code;
        return code === 'ERR_JWKS_TIMEOUT' || code === 'ERR_JOSE_GENERIC' || error instanceof TypeError;
    }
}
