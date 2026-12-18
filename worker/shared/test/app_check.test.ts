import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey, SignJWT } from 'jose';

import { AppCheckResult, AppCheckVerifier } from '../src/app_check.ts';

const PROJECT = '123456789';
// Filled once by `before`: generating RSA keys is slow.
class KeyFixture {
    keys!: JWTVerifyGetKey;
    privateKey!: CryptoKey;
    otherKey!: CryptoKey;
}

const fixture = new KeyFixture();

function sign(claims: { iss?: string; aud?: string[]; exp?: number }, key = fixture.privateKey) { return new SignJWT({})
        .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'k1' })
        .setIssuer(claims.iss ?? `https://firebaseappcheck.googleapis.com/${PROJECT}`)
        .setAudience(claims.aud ?? [`projects/${PROJECT}`, 'projects/some-id'])
        .setSubject('1:123:android:abc')
        .setExpirationTime(claims.exp ?? Math.floor(Date.now() / 1000) + 3600)
        .sign(key); }

before(async () => {
    const pair = await generateKeyPair('RS256');
    fixture.privateKey = pair.privateKey;
    fixture.otherKey = (await generateKeyPair('RS256')).privateKey;
    fixture.keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }] });
});

describe('AppCheckVerifier', () => {
    it('accepts a token Firebase would issue', async () => {
        assert.equal(await new AppCheckVerifier(PROJECT, fixture.keys).verifyAsync(await sign({})), AppCheckResult.Valid);
    });

    it('tells a missing token from a bad one', async () => {
        const verifier = new AppCheckVerifier(PROJECT, fixture.keys);
        assert.equal(await verifier.verifyAsync(null), AppCheckResult.Missing);
        assert.equal(await verifier.verifyAsync('not-a-token'), AppCheckResult.Invalid);
        assert.equal(await verifier.verifyAsync('x'.repeat(5000)), AppCheckResult.Invalid);
    });

    it('refuses another project, another issuer, an expired token and a foreign key', async () => {
        const verifier = new AppCheckVerifier(PROJECT, fixture.keys);
        assert.equal(await verifier.verifyAsync(await sign({ aud: ['projects/999'] })), AppCheckResult.Invalid);
        assert.equal(await verifier.verifyAsync(await sign({ iss: 'https://example.com/123456789' })), AppCheckResult.Invalid);
        assert.equal(await verifier.verifyAsync(await sign({ exp: Math.floor(Date.now() / 1000) - 60 })), AppCheckResult.Invalid);
        assert.equal(await verifier.verifyAsync(await sign({}, fixture.otherKey)), AppCheckResult.Invalid);
    });

    it('reports a deploy without a project number', async () => {
        assert.equal(await new AppCheckVerifier(undefined, fixture.keys).verifyAsync(await sign({})), AppCheckResult.Unconfigured);
        assert.equal(await new AppCheckVerifier('my-project', fixture.keys).verifyAsync(await sign({})), AppCheckResult.Unconfigured);
    });

    it('does not blame the client when the key set cannot be fetched', async () => {
        async function failingAsync(): Promise<never> {
            throw new TypeError('fetch failed');
        }
        assert.equal(await new AppCheckVerifier(PROJECT, failingAsync).verifyAsync(await sign({})), AppCheckResult.Unverifiable);
    });

    it('accepts a valid token, and a request it could not check for lack of keys', () => {
        const verifier = new AppCheckVerifier(PROJECT, fixture.keys);
        assert.equal(verifier.isAccepted(AppCheckResult.Valid), true);
        assert.equal(verifier.isAccepted(AppCheckResult.Unverifiable), true);
        assert.equal(verifier.isAccepted(AppCheckResult.Missing), false);
        assert.equal(verifier.isAccepted(AppCheckResult.Invalid), false);
        assert.equal(verifier.isAccepted(AppCheckResult.Unconfigured), false);
    });
});
