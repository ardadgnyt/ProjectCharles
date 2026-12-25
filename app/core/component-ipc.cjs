// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// v1.3.0: IPC of Ayarlar → "İsteğe bağlı bileşenler" (app/core/component-manager.cjs).
//   components-list                 → { items, totalBytes }
//   components-install  (id)        → the row of the component after the download
//   components-remove   (id, opts)  → the row after removal; opts must be { confirmed: true }
//   event component-progress        { id, stage, percent, message }
// safeHandler(channel, fn) calls fn with the renderer's arguments (without the event) and wraps the result.

const ID_RE = /^[a-z0-9_]{1,40}$/;

function checkId(id) {
  const value = String(id ?? '');
  if (!ID_RE.test(value)) throw Error('Geçersiz bileşen kimliği.');
  return value;
}

/** Returns a function that stops the progress forwarding (for tests and shutdown). */
function registerComponentIpc({ safeHandler, manager, demo = false, send = null } = {}) {
  if (typeof safeHandler !== 'function') throw Error('safeHandler gerekli.');
  if (!manager) throw Error('Bileşen yöneticisi gerekli.');
  const isDemo = () => (typeof demo === 'function' ? !!demo() : !!demo);

  safeHandler('components-list', async () => manager.list());

  safeHandler('components-install', async (id) => {
    const value = checkId(id);
    if (isDemo()) throw Error('Demo modunda bileşen indirilemez.');
    return manager.install(value);
  });

  safeHandler('components-remove', async (id, opts) => {
    const value = checkId(id);
    if (isDemo()) throw Error('Demo modunda bileşen kaldırılamaz.');
    if (!opts || opts.confirmed !== true) throw Error('Kaldırma onayı gerekli.');
    return manager.remove(value);
  });

  if (typeof send !== 'function' || !manager.on) return () => {};
  const forward = (ev) => {
    try {
      send('component-progress', ev);
    } catch {}
  };
  manager.on('progress', forward);
  return () => manager.off('progress', forward);
}

module.exports = { registerComponentIpc, checkId };
