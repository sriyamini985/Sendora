import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  verifyPassword,
} from '../services/cryptoService.js';

test('encryptSecret and decryptSecret roundtrip with AES-256-GCM', () => {
  const token = 'ya29.a0AfH6SMBxExampleRefreshToken_1234567890';
  const encrypted = encryptSecret(token);

  assert.notEqual(encrypted, token);
  assert.equal(encrypted.split('.').length, 3);
  assert.equal(decryptSecret(encrypted), token);
});

test('hashPassword and verifyPassword verify valid and reject invalid passwords', () => {
  const hash = hashPassword('BrainSpine!2026');
  assert.equal(verifyPassword('BrainSpine!2026', hash), true);
  assert.equal(verifyPassword('WrongPassword', hash), false);
});
