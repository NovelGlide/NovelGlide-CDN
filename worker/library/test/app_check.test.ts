import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey, SignJWT } from 'jose';

import { AppCheckResult, AppCheckVerifier } from '../src/app_check.ts';

const PROJECT = '123456789';
let keys: JWTVerifyGetKey;
let privateKey: CryptoKey;
let otherKey: CryptoKey;

function sign(claims: { iss?: string; aud?: string[]; exp?: number }, key = privateKey) { return new SignJWT({})
        .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'k1' })
        .setIssuer(claims.iss ?? `https://firebaseappcheck.googleapis.com/${PROJECT}`)
        .setAudience(claims.aud ?? [`projects/${PROJECT}`, 'projects/some-id'])
        .setSubject('1:123:android:abc')
        .setExpirationTime(claims.exp ?? Math.floor(Date.now() / 1000) + 3600)
        .sign(key); }

before(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    otherKey = (await generateKeyPair('RS256')).privateKey;
    keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }] });
});

describe('AppCheckVerifier', () => {
    it('accepts a token Firebase would issue', async () => {
        assert.equal(await new AppCheckVerifier(PROJECT, keys).verifyAsync(await sign({})), AppCheckResult.Valid);
    });

    it('tells a missing token from a bad one', async () => {
        const verifier = new AppCheckVerifier(PROJECT, keys);
        assert.equal(await verifier.verifyAsync(null), AppCheckResult.Missing);
        assert.equal(await verifier.verifyAsync('not-a-token'), AppCheckResult.Invalid);
        assert.equal(await verifier.verifyAsync('x'.repeat(5000)), AppCheckResult.Invalid);
    });

    it('refuses another project, another issuer, an expired token and a foreign key', async () => {
        const verifier = new AppCheckVerifier(PROJECT, keys);
        assert.equal(await verifier.verifyAsync(await sign({ aud: ['projects/999'] })), AppCheckResult.Invalid);
        assert.equal(await verifier.verifyAsync(await sign({ iss: 'https://example.com/123456789' })), AppCheckResult.Invalid);
        assert.equal(await verifier.verifyAsync(await sign({ exp: Math.floor(Date.now() / 1000) - 60 })), AppCheckResult.Invalid);
        assert.equal(await verifier.verifyAsync(await sign({}, otherKey)), AppCheckResult.Invalid);
    });

    it('reports a deploy without a project number', async () => {
        assert.equal(await new AppCheckVerifier(undefined, keys).verifyAsync(await sign({})), AppCheckResult.Unconfigured);
        assert.equal(await new AppCheckVerifier('my-project', keys).verifyAsync(await sign({})), AppCheckResult.Unconfigured);
    });

    it('does not blame the client when the key set cannot be fetched', async () => {
        async function failingAsync(): Promise<never> {
            throw new TypeError('fetch failed');
        }
        assert.equal(await new AppCheckVerifier(PROJECT, failingAsync).verifyAsync(await sign({})), AppCheckResult.Unverifiable);
    });
});
