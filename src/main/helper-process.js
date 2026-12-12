// helper-process.js
// -----------------
// Talks to a long-running helper program over its stdin/stdout, one line
// at a time. DeskForge uses it for Now Playing: instead of starting a new
// PowerShell every few seconds (slow, and heavy on the CPU), one PowerShell
// keeps running and answers questions.
//
// The conversation looks like this (one JSON object per line):
//   DeskForge -> helper:  get
//   helper -> DeskForge:  {"ok":true,"value":{"title":"Song","artist":"Band"}}
//
// Safety nets:
//   - Requests are answered in order, one at a time.
//   - A request that takes too long fails with a timeout, and the helper is
//     restarted on the next request.
//   - If the helper keeps crashing, we stop restarting it for a while.
//   - After a quiet spell with no requests, the helper is stopped, so it
//     uses nothing while no widget needs it.
//
// This file has no Windows-specific code, so the tests run it with a small
// Node.js helper instead of PowerShell.

const { spawn } = require('child_process');

function createHelper({
  command,
  args = [],
  timeoutMs = 8000,
  idleMs = 60000,
  maxRestarts = 3,
  restartWindowMs = 60000,
  // Text sent to the helper each time it starts, before any request
  // (window-helper.js sends its C# code this way).
  preamble = '',
  spawnFn = spawn,
} = {}) {
  let child = null;
  let buffer = '';
  let queue = []; // waiting requests: { line, resolve, reject }
  let current = null; // the request the helper is working on now
  let timer = null;
  let idleTimer = null;
  let restarts = []; // times of recent (re)starts

  function start() {
    const now = Date.now();
    restarts = restarts.filter((t) => now - t < restartWindowMs);
    if (restarts.length >= maxRestarts) {
      throw new Error('The helper keeps stopping, so DeskForge is giving it a rest');
    }
    restarts.push(now);
    buffer = '';
    child = spawnFn(command, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', onData);
    const onGone = () => {
      child = null;
      failCurrent(new Error('The helper stopped unexpectedly'));
    };
    child.on('exit', onGone);
    child.on('error', onGone);
    child.stdin.on('error', () => {}); // writing to a stopped helper is handled by 'exit'
    if (preamble) child.stdin.write(preamble);
  }

  function onData(chunk) {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) onLine(line);
    }
  }

  function onLine(line) {
    if (!current) return; // something we didn't ask for; ignore it
    const request = current;
    finish();
    let reply;
    try {
      reply = JSON.parse(line);
    } catch {
      return request.reject(new Error(`The helper sent something odd: ${line.slice(0, 80)}`));
    }
    if (reply.ok) request.resolve(reply.value ?? null);
    else request.reject(new Error(reply.error || 'The helper reported a problem'));
  }

  function finish() {
    clearTimeout(timer);
    current = null;
    setImmediate(next);
  }

  function failCurrent(error) {
    if (!current) return;
    const request = current;
    finish();
    request.reject(error);
  }

  function next() {
    if (current || !queue.length) return;
    current = queue.shift();
    try {
      if (!child) start();
    } catch (err) {
      return failCurrent(err);
    }
    timer = setTimeout(() => {
      // Too slow: give up on this request and restart the helper next time.
      stop();
      failCurrent(new Error('The helper took too long to answer'));
    }, timeoutMs);
    child.stdin.write(`${current.line}\n`);
  }

  function resetIdleTimer() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(stop, idleMs);
    idleTimer.unref?.();
  }

  // Ask the helper something. Returns a Promise with its answer.
  function request(line) {
    resetIdleTimer();
    return new Promise((resolve, reject) => {
      queue.push({ line, resolve, reject });
      next();
    });
  }

  function stop() {
    clearTimeout(idleTimer);
    if (child) {
      const old = child;
      child = null;
      old.removeAllListeners('exit');
      old.removeAllListeners('error');
      try {
        old.stdin.end();
        old.kill();
      } catch {
        // already gone
      }
    }
  }

  return { request, stop, isRunning: () => Boolean(child) };
}

module.exports = { createHelper };
