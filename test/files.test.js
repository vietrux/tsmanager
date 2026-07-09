import assert from 'node:assert/strict';
import test from 'node:test';
import { isImagePreview, isTextPreview } from '../server/file-routes.js';

test('file previews allow common text formats', () => {
  assert.equal(isTextPreview('README.md', 'application/octet-stream'), true);
  assert.equal(isTextPreview('app.js', 'application/javascript'), true);
  assert.equal(isTextPreview('notes.log', 'text/plain'), true);
  assert.equal(isTextPreview('archive.zip', 'application/zip'), false);
});

test('file previews allow browser-displayable images only', () => {
  assert.equal(isImagePreview('image/png'), true);
  assert.equal(isImagePreview('image/jpeg'), true);
  assert.equal(isImagePreview('image/webp'), true);
  assert.equal(isImagePreview('application/pdf'), false);
});
