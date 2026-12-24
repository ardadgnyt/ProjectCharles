// Charles' own questions in the chat (v0.5.3, fixed in v0.5.4).
//
// Calendar suggestions (from the main process) and quota warnings (src/island/quota-watch.ts)
// are written into the chat by Charles himself as a message with a few buttons. While the
// question is open Slime shows the question-mark face for a few seconds.
//
// v0.5.4: the buttons live outside the markdown body (the markdown renderer replaces its
// element's content on the next frame, which used to wipe them), and a typed answer such as
// "evet" / "hayır" / "sadece hatırlat" answers the open question instead of going to the AI.
import { updateMarkdown } from './markdown';
import type * as QuotaView from './quota-card';
import type { LowQuota } from '../island/usage';

export type ProposalAction = {
  id: string;
  label: string;
  primary?: boolean;
  provider?: string;
  short?: string;
  // Local proposals run in the renderer; remote ones are answered through the main process.
  run?: () => string | Promise<string>;
  // v1.2.4: an action beside the question ("İşi aktar"): the question stays open while and after it
  // runs, its button shows `busy` meanwhile, and what it returns stands under the buttons.
  keep?: boolean;
  busy?: string;
};

type Deps = {
  quotaCard: typeof QuotaView.quotaCard;
  quotaActions: typeof QuotaView.quotaActions;
  api: any;
  row: (text: string, className?: string) => HTMLElement;
  ask: () => void; // Slime: question face
  settle: () => void; // back to the normal state
  notice: (text: string) => void;
};

type Open = {
  actions: ProposalAction[];
  choose: (id: string, said?: string) => Promise<string>;
  at: number;
  el: HTMLElement;
};

const OPEN_FOR = 2 * 3600 * 1000;

const fold = (s: string) =>
  s
    .toLocaleLowerCase('tr-TR')
    .replace(/[.!?,;:…]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Maps a short typed reply to one of the open question's buttons (or null: not an answer).
export function typedChoice(text: string, all: { id: string; primary?: boolean; keep?: boolean }[]) {
  const t = fold(text);
  if (!t || t.length > 40) return null;
  // an action beside the question has its own words and is never what "evet" or "hayır" means
  if (all.some((a) => a.id === 'handoff') && /^(bu )?(işi|isi) (aktar|devret)$/.test(t)) return 'handoff';
  const actions = all.filter((a) => !a.keep);
  const has = (id: string) => actions.some((a) => a.id === id);
  if (has('stay') && t === 'aynı modelle devam') return 'stay';
  const no =
    /^(hayır|hayir|yok|gerek yok|istemiyorum|istemem|kalsın|kalsin|böyle kalsın|boyle kalsin|vazgeç|vazgec|hiç gerek yok|olmaz|no|nope|ekleme|takvime ekleme|hatırlatma kurma|kurma|hatırlatma istemiyorum)( teşekkürler| sağ ol| sagol| teşekkür ederim| lütfen)?$/;
  if (no.test(t)) {
    const negative =
      actions.find((a) => ['no', 'stay'].includes(a.id)) || actions[actions.length - 1];
    return negative?.id || null;
  }
  if (
    has('remind') &&
    /^(sadece |yalnızca |yalnizca )?(hatırlat|hatırlatma kur|hatırlatıcı kur)(sana| bana)?( yeter| yeterli| lütfen)?$/.test(
      t,
    )
  )
    return 'remind';
  const yes =
    /^(evet|olur|tamam|ekle|ekleyebilirsin|ekle lütfen|lütfen ekle|evet ekle|evet lütfen|tabii|tabi|tabiki|tabii ki|elbette|kesinlikle|aynen|hı hı|yes|ok|okey|olur ekle|takvime ekle|geç|geçelim|evet geç)( lütfen)?$/;
  if (yes.test(t)) return (actions.find((a) => a.primary) || actions[0])?.id || null;
  return null;
}

export function proposalsUI({ api, row, ask, settle, notice, quotaCard, quotaActions }: Deps) {
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let open: Open | null = null;

  function show(
    text: string,
    actions: ProposalAction[],
    answer: (id: string, said?: string) => Promise<string>,
    quota?: LowQuota,
  ) {
    const el = row('', quota ? 'quota-row' : 'agent proposal');
    const body = quota ? quotaCard(quota) : document.createElement('div');
    el.append(body);
    if (!quota) {
      body.className = 'proposal-body';
      updateMarkdown(body, text, true);
    }
    const bar = document.createElement('div');
    bar.className = 'proposal-actions';
    const current: Open = {
      actions,
      at: Date.now(), el,
      choose: async (id, userText) => {
        const beside = actions.find((a) => a.id === id && a.keep);
        if (beside) {
          const b = bar.querySelector<HTMLButtonElement>('button[data-kind="' + id + '"]');
          if (b) void aside(beside, b);
          return '';
        }
        if (open === current) open = null;
        said.remove();
        for (const x of bar.querySelectorAll('button')) x.disabled = true;
        const label = actions.find((a) => a.id === id)?.label || '';
        try {
          const reply = await answer(id, userText || label);
          bar.replaceChildren();
          if (quota && !reply) { bar.remove(); return ''; }
          const done = document.createElement('div');
          done.className = 'proposal-reply';
          done.textContent = (reply || 'Tamam.').replace(/\*\*/g, '');
          done.setAttribute('role','status');
          bar.append(done);
          return quota ? '' : reply || 'Tamam.';
        } catch (e) {
          notice((e as Error).message);
          for (const x of bar.querySelectorAll('button')) x.disabled = false;
          if (!open) open = current;
          throw e;
        }
      },
    };
    const aside = async (action: ProposalAction, b: HTMLButtonElement) => {
      if (b.disabled) return '';
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
      if (action.busy) b.textContent = action.busy;
      said.textContent = '';
      try {
        const reply = (await action.run?.()) || '';
        said.textContent = reply;
        if (reply && !said.isConnected) bar.after(said);
        return reply;
      } catch (e) {
        notice((e as Error).message);
        return '';
      } finally {
        b.disabled = false;
        b.removeAttribute('aria-busy');
        b.textContent = action.label;
      }
    };
    const said = document.createElement('div');
    said.className = 'proposal-reply';
    said.setAttribute('role', 'status');
    for (const action of actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = action.short || action.label;
      if (action.keep) {
        b.dataset.kind = action.id;
        b.onclick = () => void aside(action, b);
        bar.append(b);
        continue;
      }
      if (action.short) b.setAttribute('aria-label',action.label);
      if (action.provider) b.dataset.provider = action.provider;
      if (!quota && action.primary) b.className = 'primary';
      b.onclick = () => void current.choose(action.id).catch(() => {});
      bar.append(b);
    }
    if (quota) quotaActions(body,bar,[...bar.querySelectorAll('button')]);
    else el.append(bar);
    open = current;
    el.scrollIntoView({ block: 'end', behavior: 'smooth' });
    clearTimeout(settleTimer);
    ask();
    settleTimer = setTimeout(settle, 6000);
  }

  // From the main process (calendar).
  api.onProposal((p: any) => {
    if (!p?.id || !Array.isArray(p.actions)) return;
    show(String(p.text || ''), p.actions, async (action, said) => {
      const r = await api.proposalAnswer(p.id, action, said || '');
      return r?.reply || '';
    });
  });

  return {
    // From the renderer itself (quota watcher).
    local(text: string, actions: ProposalAction[], quota: LowQuota) {
      show(text, actions, async (id) => {
        const action = actions.find((a) => a.id === id);
        const reply = action?.run ? await action.run() : '';
        // Staying is a dismissal. Do not manufacture a chat turn for it.
        if (reply) void api.chatLocal('', reply, {changed:true}).catch(() => {});
        return reply;
      }, quota);
      void api.chatLocal('', text, quota).catch(() => {});
    },
    // A typed reply ("hayır", "evet", "sadece hatırlat") to the open question.
    // Returns Charles' reply, or null when the text is not an answer to it.
    async typed(text: string): Promise<string | null> {
      if (!open || !open.el.isConnected || Date.now() - open.at > OPEN_FOR) return null;
      const id = typedChoice(text, open.actions);
      if (!id) return null;
      return open.choose(id, text);
    },
  };
}
