import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { createPasskey, assertPasskey, credentialIdToWire } from '@vaulty/core/fido2/authenticator';
import { toB64Url } from '@vaulty/core/b64';

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, extra?: unknown) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}${!c && extra !== undefined ? ' :: ' + String(extra) : ''}`); };

const rpID = 'example.test', origin = 'https://example.test';
const opts = await generateRegistrationOptions({ rpName: 'Example', rpID, userName: 'alice', userDisplayName: 'Alice', attestationType: 'none' });
const { credential, result } = await createPasskey({
  rpId: rpID, rpName: 'Example', origin, challenge: opts.challenge,
  user: { id: opts.user.id, name: 'alice', displayName: 'Alice' }, discoverable: true, userVerified: true,
});

let reg;
try {
  reg = await verifyRegistrationResponse({
    expectedChallenge: opts.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    response: { id: result.credentialId, rawId: result.credentialId, type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: result.clientDataJSON, attestationObject: result.attestationObject, transports: ['internal'] } },
  });
} catch (e) { console.log(String(e)); }
ok(!!reg?.verified, 'independent verifier accepts the registration (attestation "none", UV, ES256)');
ok(reg?.registrationInfo?.credential.id === result.credentialId, 'credential id round-trips');
ok(reg?.registrationInfo?.credentialBackedUp === true && reg?.registrationInfo?.credentialDeviceType === 'multiDevice', 'flagged as a synced (backup-eligible) passkey');
ok(credentialIdToWire(credential.credentialId) === result.credentialId, 'stored GUID maps to the wire credential id');
ok(credential.keyAlgorithm === 'ECDSA' && credential.keyCurve === 'P-256' && credential.keyType === 'public-key', 'stored in the Bitwarden cipher field format');

const aopts = await generateAuthenticationOptions({ rpID, allowCredentials: [{ id: result.credentialId }], userVerification: 'required' });
const a = await assertPasskey({ credential, rpId: rpID, origin, challenge: aopts.challenge, userVerified: true });
let auth;
try {
  auth = await verifyAuthenticationResponse({
    expectedChallenge: aopts.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    credential: { id: reg!.registrationInfo!.credential.id, publicKey: reg!.registrationInfo!.credential.publicKey, counter: 0 },
    response: { id: a.credentialId, rawId: a.credentialId, type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: a.clientDataJSON, authenticatorData: a.authenticatorData, signature: a.signature, userHandle: a.userHandle } },
  });
} catch (e) { console.log(String(e)); }
ok(!!auth?.verified, 'independent verifier accepts the assertion signature (DER ES256)');

// the signature must not verify for a different challenge or origin
let wrong = true;
try {
  await verifyAuthenticationResponse({
    expectedChallenge: toB64Url(crypto.getRandomValues(new Uint8Array(32))), expectedOrigin: origin, expectedRPID: rpID,
    credential: { id: result.credentialId, publicKey: reg!.registrationInfo!.credential.publicKey, counter: 0 },
    response: { id: a.credentialId, rawId: a.credentialId, type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: a.clientDataJSON, authenticatorData: a.authenticatorData, signature: a.signature, userHandle: a.userHandle } },
  });
} catch { wrong = false; }
ok(!wrong, 'a different challenge is rejected');

// many signatures: DER encoding edge cases (leading zeros / high bit) must always verify
let allOk = true;
for (let i = 0; i < 200 && allOk; i++) {
  const o = await generateAuthenticationOptions({ rpID, allowCredentials: [{ id: result.credentialId }] });
  const s = await assertPasskey({ credential, rpId: rpID, origin, challenge: o.challenge, userVerified: true });
  try {
    const v = await verifyAuthenticationResponse({
      expectedChallenge: o.challenge, expectedOrigin: origin, expectedRPID: rpID,
      credential: { id: result.credentialId, publicKey: reg!.registrationInfo!.credential.publicKey, counter: 0 },
      response: { id: s.credentialId, rawId: s.credentialId, type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: s.clientDataJSON, authenticatorData: s.authenticatorData, signature: s.signature, userHandle: s.userHandle } },
    });
    allOk = v.verified;
  } catch { allOk = false; }
}
ok(allOk, '200 consecutive assertions verify (DER integer edge cases)');

console.log(fail ? `FAILED ${pass} passed, ${fail} failed` : `ALL PASSED ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
