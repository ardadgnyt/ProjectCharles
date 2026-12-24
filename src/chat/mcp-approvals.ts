// v1.2.6: Live MCP tool approval cards inside `#requests`.
// Never steals typing focus; dismissing or closing the card immediately cancels the pending call.
import { t } from '../settings/i18n';
import { el, icon } from '../workspace/icons';

export type McpApprovalRequest = {
  callId: string;
  chatId?: string;
  turnId?: string;
  agentRole?: string;
  provider?: string;
  providerLabel?: string;
  serverId: string;
  serverName?: string;
  toolName: string;
  alias?: string;
  sideEffectClass?: string;
  targetSummary?: string;
  target?: string;
  argsSummary?: string;
  summary?: string;
  temporary?: boolean;
  createdAt?: number;
  decisions?: string[];
};

const SIDE_EFFECT_LABELS: Record<string, string> = {
  read: 'Okuma',
  write: 'Yazma',
  delete: 'Silme',
  command: 'Komut',
  network: 'Ağ',
  exfiltrate: 'Dışa aktarım',
};

function isTypingInField(): boolean {
  const active = document.activeElement as HTMLElement | null;
  if (!active) return false;
  const tag = active.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable;
}

export function mcpApprovalsUI(api: any, notice: (s: string) => void) {
  if (!api || typeof api.onMcpApproval !== 'function') return;
  const cards = new Map<string, HTMLElement>();

  function removeCard(callId: string) {
    const existing = cards.get(callId);
    if (!existing) return;
    cards.delete(callId);
    existing.remove();
  }

  function renderCard(req: McpApprovalRequest) {
    if (!req || !req.callId) return;
    removeCard(req.callId);
    const host = document.getElementById('requests');
    if (!host) return;

    const card = document.createElement('article');
    card.className = 'request mcp-approval-card';
    card.dataset.callId = req.callId;
    card.setAttribute('role', 'region');
    card.setAttribute('aria-label', t('Araç onayı gerekli'));

    let settled = false;
    const buttons: HTMLButtonElement[] = [];

    const reply = async (decision: 'once' | 'session' | 'project' | 'deny' | 'block' | 'dismiss') => {
      if (settled) return;
      settled = true;
      for (const b of buttons) b.disabled = true;
      try {
        await api.mcpApprovalReply?.(req.callId, decision);
        removeCard(req.callId);
      } catch (e) {
        settled = false;
        for (const b of buttons) b.disabled = false;
        notice((e as Error)?.message || t('İşlem tamamlanamadı.'));
      }
    };

    const head = el('div', 'mcp-approval-head');
    const titleWrap = el('div', 'mcp-approval-title-wrap');
    titleWrap.append(el('strong', 'mcp-approval-title', t('Araç onayı gerekli')));
    const effectKind = String(req.sideEffectClass || 'network');
    const effect = el('span', 'mcp-badge mcp-effect', t(SIDE_EFFECT_LABELS[effectKind] || effectKind));
    effect.dataset.effect = effectKind;
    titleWrap.append(effect);
    const closeBtn = el('button', 'mcp-btn mcp-btn-small mcp-approval-close', icon('x'));
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', t('Kapat ve reddet'));
    closeBtn.onclick = () => void reply('dismiss');
    buttons.push(closeBtn);
    head.append(titleWrap, closeBtn);
    card.append(head);

    const meta = el('dl', 'mcp-facts mcp-approval-facts');
    const who = [req.agentRole, req.providerLabel || req.provider].filter(Boolean).join(' · ');
    if (who) meta.append(el('dt', '', t('Ajan / Sağlayıcı')), el('dd', '', who));
    meta.append(el('dt', '', t('Kaynak sunucu')), el('dd', '', String(req.serverName || req.serverId)));
    meta.append(el('dt', '', t('Araç')), el('dd', '', String(req.toolName || req.alias || '')));
    const target = String(req.targetSummary || req.target || '').trim();
    if (target) meta.append(el('dt', '', t('Hedef')), el('dd', '', target));
    card.append(meta);

    const summary = String(req.argsSummary || req.summary || '').trim();
    if (summary && summary !== '{}') {
      const pre = el('pre', 'mcp-code mcp-approval-args');
      pre.textContent = summary;
      card.append(pre);
    }

    const allowedDecisions = new Set(Array.isArray(req.decisions) && req.decisions.length ? req.decisions : ['once', 'session', 'project', 'deny', 'block']);
    const actionBar = el('div', 'mcp-approval-actions');
    const spec: [string, 'once' | 'session' | 'project' | 'deny' | 'block', string][] = [
      ['Bir kez izin ver', 'once', 'mcp-btn mcp-btn-primary'],
      ['Bu oturumda izin ver', 'session', 'mcp-btn'],
      ['Bu projede izin ver', 'project', 'mcp-btn'],
      ['Reddet', 'deny', 'mcp-btn'],
      ['Aracı engelle', 'block', 'mcp-btn mcp-btn-danger'],
    ];
    for (const [label, decision, cls] of spec) {
      if (decision === 'project' && req.temporary === true) continue;
      if (!allowedDecisions.has(decision)) continue;
      const b = el('button', cls, t(label));
      b.type = 'button';
      b.onclick = () => void reply(decision);
      buttons.push(b);
      actionBar.append(b);
    }
    card.append(actionBar);

    card.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        void reply('dismiss');
      }
    });

    cards.set(req.callId, card);
    host.append(card);
    if (!isTypingInField()) {
      card.scrollIntoView({ block: 'nearest' });
    }
  }

  api.onMcpApproval((req: McpApprovalRequest) => {
    renderCard(req);
  });
  api.onMcpApprovalResolved?.((ev: { callId?: string }) => {
    if (ev?.callId) removeCard(ev.callId);
  });
  if (typeof api.mcpPendingApprovals === 'function') {
    void Promise.resolve(api.mcpPendingApprovals())
      .then((list) => {
        if (Array.isArray(list)) list.forEach((req) => renderCard(req));
      })
      .catch(() => {});
  }
}
