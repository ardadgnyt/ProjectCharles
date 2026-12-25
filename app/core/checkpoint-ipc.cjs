// v1.3.0: IPC channels of the Shadow Checkpoints (app/core/checkpoints.cjs). Every input is checked here;
// a restore is refused while the chat is being worked on, so it never races the AI's own writes.
'use strict';
const { ID_RE } = require('./checkpoints.cjs');

const isId = (v) => typeof v === 'string' && ID_RE.test(v);
const isChat = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\0\r\n]/.test(v);

function registerCheckpointIpc({ safeHandler, store, demo = false, isBusy = () => false }) {
  if (typeof safeHandler !== 'function' || !store) throw Error('registerCheckpointIpc: safeHandler ve store gerekli');
  const busy = (chatId) => {
    try {
      return !!isBusy?.(chatId);
    } catch {
      return true;
    }
  };
  safeHandler('checkpoints-list', async (chatId) => {
    if (!isChat(chatId)) throw Error('Geçersiz sohbet kimliği.');
    return store.list(chatId);
  });
  safeHandler('checkpoint-preview', async (id) => {
    if (!isId(id)) throw Error('Geçersiz geri alma noktası.');
    return store.preview(id);
  });
  safeHandler('checkpoint-restore', async (id, opts) => {
    if (!isId(id)) throw Error('Geçersiz geri alma noktası.');
    if (opts !== undefined && opts !== null && (typeof opts !== 'object' || Array.isArray(opts))) throw Error('Geçersiz geri alma seçeneği.');
    if (demo) throw Error('Tanıtım modunda dosyalar geri alınamaz.');
    const info = await store.info(id);
    if (!info) throw Error('Geri alma noktası bulunamadı.');
    if (busy(info.chatId)) throw Error('Bu sohbette şu anda bir yanıt hazırlanıyor. Yanıt bitince geri alabilirsin.');
    return store.restore(id, { force: opts?.force === true });
  });
  safeHandler('checkpoints-usage', async () => store.usage());
  safeHandler('checkpoints-settings', async (value) => {
    if (value === undefined || value === null) return store.getSettings();
    if (typeof value !== 'object' || Array.isArray(value)) throw Error('Geçersiz ayar.');
    const next = {};
    if ('enabled' in value) {
      if (typeof value.enabled !== 'boolean') throw Error('Geçersiz ayar.');
      next.enabled = value.enabled;
    }
    for (const k of ['maxMB', 'maxDays']) {
      if (!(k in value)) continue;
      if (typeof value[k] !== 'number' || !Number.isFinite(value[k])) throw Error('Geçersiz ayar.');
      next[k] = value[k];
    }
    const saved = store.setSettings(next);
    // a smaller limit takes effect at once
    store.prune().catch(() => {});
    return saved;
  });
  safeHandler('checkpoints-clear', async () => {
    if (demo) throw Error('Tanıtım modunda temizleme yapılamaz.');
    return store.clear();
  });
}

module.exports = { registerCheckpointIpc };
