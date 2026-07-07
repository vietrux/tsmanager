import assert from 'node:assert/strict';
import test from 'node:test';
import { SAFE_NAME, shellQuote } from '../server/shell.js';
import { isAllowedOrigin } from '../server/security.js';
import { buildTerminalCommand } from '../server/terminal-ws.js';
import { attachPasswordInjection } from '../server/ssh.js';

test('shellQuote protects shell metacharacters in tmux session names', () => {
  assert.equal(shellQuote('alpha'), "'alpha'");
  assert.equal(shellQuote("a'; touch /tmp/pwn"), "'a'\\''; touch /tmp/pwn'");
  assert.equal(buildTerminalCommand('tmux', "a'; touch /tmp/pwn"), "tmux new-session -A -s 'a'\\''; touch /tmp/pwn'");
});

test('strict manager modes still reject unsafe names', () => {
  assert.equal(SAFE_NAME.test('web_1.prod'), true);
  assert.equal(SAFE_NAME.test('bad name'), false);
  assert.equal(buildTerminalCommand('docker-logs', 'web_1.prod'), "docker logs -f --tail 200 'web_1.prod'");
  assert.equal(buildTerminalCommand('docker-logs', 'bad name'), false);
});

test('origin guard allows loopback origins only', () => {
  assert.equal(isAllowedOrigin(undefined), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:7070'), true);
  assert.equal(isAllowedOrigin('http://localhost:7070'), true);
  assert.equal(isAllowedOrigin('https://example.com'), false);
  assert.equal(isAllowedOrigin('not a url'), false);
});

test('password injection writes once and disposes listener', () => {
  let handler = null;
  let disposed = false;
  const writes = [];
  const term = {
    onData(fn) {
      handler = fn;
      return { dispose() { disposed = true; } };
    },
    write(value) {
      writes.push(value);
    },
  };

  attachPasswordInjection(term, { password: 'secret' });
  handler('Password:');
  handler('Password:');
  assert.deepEqual(writes, ['secret\r']);
  assert.equal(disposed, true);
});
