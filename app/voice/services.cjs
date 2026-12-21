'use strict';
// Shared connected-service command runner for the local voice assistant (Mail, Calendar, Home Assistant).
const { parse, resolveHome } = require('../plugins/plugin-commands.cjs');
const { defuse } = require('../core/untrusted.cjs');

async function runVoicePlugin({ plugins, transcript, access, signal, onConfirm, en = false }) {
  const check = () => {
    if (signal?.aborted) throw Error(en ? 'Voice action cancelled.' : 'Sesli işlem iptal edildi.');
  };
  check();
  let request = parse(
    String(transcript || '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  if (!request) {
    throw Error(
      en
        ? 'Could not understand the service request. Try “Summarize my school emails” or “Show my calendar”.'
        : 'İsteği anlayamadım. “Okul maillerimi özetle” veya “Tavan lambasını kapat” gibi doğrudan söyle.',
    );
  }
  if (request.climate) {
    const { climateAnswer } = require('../plugins/home-climate.cjs');
    return { result: climateAnswer(await plugins.list('home'), request.climate) };
  }
  if (request.homeName) {
    request = resolveHome(request, await plugins.list('home'));
    check();
    if (request.message) return { result: request.message };
  }
  if (request.entity) {
    check();
    if (access !== 'full') {
      return onConfirm(request);
    }
    await plugins.homeAction(request.entity, request.action, signal);
    check();
    return {
      result: en
        ? `Home Assistant accepted: ${request.title || request.entity} · ${request.action}`
        : `Home Assistant komutu kabul etti: ${request.title || request.entity} · ${request.action}`,
    };
  }
  if (request.search) {
    const rows = await plugins.search(request.kind, request.search);
    check();
    return {
      source: request.kind,
      mail: true,
      result: defuse(
        require('../plugins/mail-search.cjs').formatResults(
          rows,
          request,
          false,
          request.kind === 'school' ? plugins.searchLimit || 0 : 0,
        ),
        20000,
      ),
    };
  }
  let rows = await plugins.list(
    request.kind,
    request.latest && request.kind === 'gmail' ? 'in:inbox' : request.query,
  );
  check();
  const isMail = ['gmail', 'outlook', 'school', 'mail'].includes(request.kind);
  if (isMail) {
    rows = rows
      .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
      .slice(0, request.latest ? 1 : 5);
    rows = await Promise.all(rows.map((r) => plugins.read(request.kind, r.id)));
    check();
  }
  return {
    source: request.kind,
    ...(isMail ? { mail: true } : {}),
    items: rows.slice(0, 10).map((r) => ({
      date: defuse(String(r.date || r.start || ''), 100),
      title: defuse(r.title, 300),
      from: defuse(r.from, 300),
      text: defuse(r.text, 10000),
    })),
  };
}

module.exports = { runVoicePlugin };
