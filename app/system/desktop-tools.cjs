'use strict';
const { open } = require('./helper-hub.cjs');
const { createInterface } = require('node:readline');

// FIFO per native worker. A failed helper is restarted by the hub on the next request.
function worker(name) {
  let channel;
  return (line) => new Promise((resolve) => {
    if (!channel || channel.closed) {
      const c = channel = open(name);
      c.pending = [];
      c.on('error', () => c.kill());
      c.on('exit', () => c.pending.splice(0).forEach(cb => cb(null)));
      createInterface({ input: c.stdout }).on('line', data => {
        const cb = c.pending.shift();
        try { cb?.(JSON.parse(data)); } catch { cb?.(null); }
      });
    }
    const c = channel;
    const timer = setTimeout(() => c.kill(), 2200);
    c.pending.push(value => { clearTimeout(timer); resolve(value); });
    c.stdin.write(line + '\n');
  });
}
const move = worker('panel');
const clipboard = worker('clipboard');
module.exports = {
  clipboard,
  dragHeld: () => move('held'),
  nativeDrag: win => move(win.getNativeWindowHandle().readBigUInt64LE(0) + ' ' + process.pid),
};
