// v1.3.3: changing a group: leave, invitation link, members, name and description. Only on the user's press.
//
// GOWA v10.9.0: every POST takes group_id; participants: [..], name, topic. A member action answers with one row
// per participant ({ participant, status, message }), so a 200 alone does not say it was done.
// The gateway's own error texts never leave this file.
const { groupDetail, forgetGroup } = require('./whatsapp-group-info.cjs');

const GROUP = /^[\d-]{1,100}@g\.us$/;
const INVITE = 'https://chat.whatsapp.com/';
const MAX_ADD = 20;
const MEMBER_OPS = ['remove', 'promote', 'demote'];
const OPS = ['leave', 'inviteLink', 'resetInvite', 'add', ...MEMBER_OPS, 'name', 'description'];

function fail(message, code) {
  return Object.assign(Error(message), { code });
}
const clean = (value) => String(value ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim();
const done = (row) => String(row?.status || '').toLowerCase() === 'success';

/** What the caller asked for, checked before anything is read or sent. */
function inputOf(op, args) {
  if (op === 'add') {
    const phones = Array.isArray(args.phones) ? [...new Set(args.phones)] : [];
    if (!phones.length || phones.length > MAX_ADD || !phones.every((p) => typeof p === 'string' && /^\d{7,15}$/.test(p)))
      throw fail(`Ülke koduyla, yalnızca rakamlardan oluşan 1–${MAX_ADD} telefon numarası gir.`);
    return phones;
  }
  if (op === 'name' || op === 'description') {
    const text = typeof args.value === 'string' ? clean(args.value) : null;
    if (op === 'name' && (!text || text.length > 25)) throw fail('Grup adı 1–25 karakter olmalı.');
    if (op === 'description' && (text == null || text.length > 2048)) throw fail('Grup açıklaması en fazla 2048 karakter olabilir.');
    return text;
  }
  return null;
}

/** The member the action is about, after the account's own rights were checked. */
function permit(op, detail, args) {
  const admin = detail.mine?.admin === true;
  if ((op === 'resetInvite' || MEMBER_OPS.includes(op)) && !admin) {
    if (!detail.mine) throw fail('Grup üyeliğin doğrulanamadı; biraz sonra yeniden dene.', 'GROUP_INFO');
    throw fail('Bu işlemi yalnızca grup yöneticileri yapabilir.', 'FORBIDDEN');
  }
  if ((op === 'name' || op === 'description') && !admin && detail.locked) throw fail('Grup bilgilerini yalnızca yöneticiler değiştirebilir.', 'FORBIDDEN');
  if (op === 'add' && !detail.canAdd) throw fail('Bu gruba üye ekleme yetkin yok.', 'FORBIDDEN');
  if (!MEMBER_OPS.includes(op)) return null;
  const member = detail.members.find((m) => m.id === args.member);
  if (!member) throw fail('Bu kişi grup üyeleri arasında bulunamadı.', 'NO_MEMBER');
  if (op !== 'promote' && member.me) throw fail('Bu işlem kendi üzerinde yapılamaz.', 'FORBIDDEN');
  if (op !== 'promote' && member.owner) throw fail('Grubun kurucusu üzerinde bu işlem yapılamaz.', 'FORBIDDEN');
  return member;
}

async function request(live, check, method, route, body) {
  check();
  try {
    const r = await live.api(method, route, body, { timeout: 30000 });
    check();
    return r;
  } catch (e) {
    check();
    if (e?.name === 'AbortError' || e?.name === 'TimeoutError' || e?.status === 504)
      throw fail(method === 'GET' ? 'WhatsApp köprüsü zamanında yanıt vermedi.' : 'WhatsApp’tan yanıt gelmedi; işlem yapılmış olabilir. Grubu yenileyip kontrol et.', method === 'GET' ? 'TIMEOUT' : 'UNCERTAIN');
    if (e?.status === 429 || /rate-overlimit|\b429\b/i.test(String(e?.message))) throw fail('WhatsApp şu an çok fazla istek aldı; biraz sonra yeniden dene.', 'BUSY');
    if ((e?.status === 404 || e?.status === 405) && !e.code) throw fail('Kurulu WhatsApp köprüsü bu grup işlemini desteklemiyor; daha yeni bir köprü sürümü gerekiyor.', 'UNSUPPORTED');
    throw fail('Grup işlemi yapılamadı; yetkin olmayabilir ya da artık grubun üyesi değilsin.', 'GROUP_MANAGE');
  }
}

/**
 * One change to a group the panel has resolved (row.jid). check: throws when the session changed.
 * -> { ok: true } | { link } | { results: [{ phone, ok, message }] }
 */
async function groupManage(live, s, row, args, check) {
  const jid = String(row?.jid || '').toLowerCase();
  const op = String(args?.op || '');
  if (!GROUP.test(jid)) throw fail('Grup bulunamadı.', 'NO_CHAT');
  if (!OPS.includes(op)) throw fail('Bilinmeyen grup işlemi.');
  if (row.community) throw fail('Topluluk içinden bir grup seçin.');
  const input = inputOf(op, args);
  // the rights and the member list as they are now; leaving and reading the link need neither
  let detail = null;
  if (op !== 'inviteLink') {
    try {
      detail = await groupDetail(live, s, row, { refresh: true });
    } catch (e) {
      check();
      if (op !== 'leave') throw e; // leaving stays possible when the group cannot be read
    }
    check();
  }
  if (detail?.community) throw fail('Topluluk içinden bir grup seçin.');
  const member = detail && op !== 'leave' ? permit(op, detail, args) : null;

  if (op === 'inviteLink' || op === 'resetInvite') {
    const r = await request(live, check, 'GET', `/group/invite-link?group_id=${encodeURIComponent(jid)}${op === 'resetInvite' ? '&reset=true' : ''}`);
    const link = String(r?.invite_link || '');
    if (!link.startsWith(INVITE) || !/^[\w-]{1,100}$/.test(link.slice(INVITE.length))) throw fail('Davet bağlantısı alınamadı.', 'GROUP_MANAGE');
    return { link };
  }

  let answer;
  try {
    if (op === 'leave') await request(live, check, 'POST', '/group/leave', { group_id: jid });
    else if (op === 'name') await request(live, check, 'POST', '/group/name', { group_id: jid, name: input });
    else if (op === 'description') await request(live, check, 'POST', '/group/topic', { group_id: jid, topic: input });
    else if (op === 'add') {
      const r = await request(live, check, 'POST', '/group/participants', { group_id: jid, participants: input });
      const rows = Array.isArray(r) ? r : [];
      answer = {
        results: input.map((phone) => {
          const hit = rows.find((x) => String(x?.participant || '').split('@')[0].split(':')[0] === phone);
          if (!hit?.status) return { phone, ok: false, message: 'Ekleme sonucu alınamadı.' };
          const ok = done(hit);
          return { phone, ok, message: ok ? 'Eklendi.' : 'Eklenemedi. Gizlilik ayarı izin vermiyor olabilir; davet bağlantısı gönderebilirsin.' };
        }),
      };
    } else {
      // a phone address is sent as its number, a LID as it is
      const participant = member.id.replace(/@s\.whatsapp\.net$/, '');
      const r = await request(live, check, 'POST', '/group/participants/' + op, { group_id: jid, participants: [participant] });
      if (Array.isArray(r) && r.some((x) => x?.status && !done(x))) throw fail('WhatsApp bu üye için işlemi kabul etmedi.', 'GROUP_MANAGE');
    }
  } catch (e) {
    if (e.code === 'UNCERTAIN') forgetGroup(s, jid); // it may have been done
    throw e;
  }
  forgetGroup(s, jid, { left: op === 'leave' });
  return answer || { ok: true };
}

module.exports = { groupManage };
