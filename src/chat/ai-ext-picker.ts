// v1.1.8: Panel-mode per-chat AI extensions picker placed beside the `@` trigger in the composer.
import { t } from '../settings/i18n';
import { el, icon } from '../workspace/icons';

type PickerItem = {
  id: string;
  category: string;
  name: string;
  shortName: string;
  scope: 'project' | 'all';
  enabled: boolean;
  chatEnabled: boolean;
  hasChatOverride: boolean;
  usable: boolean;
};

export function aiExtPicker(
  api: any,
  notice: (s: string) => void,
  openSettings?: () => void,
) {
  let roomId = '';
  let items: PickerItem[] = [];
  let categories: { id: string; title: string }[] = [];
  let epoch = 0;
  let temporary = false;

  const trigger = el('button', 'ext-trigger', icon('puzzle'));
  trigger.type = 'button';
  trigger.setAttribute('aria-label', t('Bu sohbetin AI eklentileri'));
  trigger.dataset.tip = t('AI Eklentileri');
  const badge = el('span', 'ext-badge');
  badge.hidden = true;
  trigger.append(badge);

  const anchor = document.querySelector('#composer-bar .link-trigger') || document.getElementById('composer-plus');
  anchor?.after(trigger);

  const menu = el('div', 'ext-menu');
  menu.hidden = true;
  document.getElementById('workspace')?.append(menu);

  const close = () => {
    epoch++;
    menu.hidden = true;
    menu.replaceChildren();
  };

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!menu.hidden && !menu.contains(e.target as Node) && !trigger.contains(e.target as Node)) close();
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && !menu.hidden) {
        e.stopPropagation();
        close();
        trigger.focus();
      }
    },
    true,
  );

  // Temporary sessions never expose the persistent project ledger.
  const available = (i: PickerItem) => !(temporary && i.id === 'project_memory');

  function paintTrigger() {
    const activeCount = items.filter((i) => available(i) && i.usable && i.chatEnabled).length;
    trigger.classList.toggle('has-active', activeCount > 0);
    badge.hidden = activeCount === 0;
    badge.textContent = String(activeCount);
    const tip = activeCount
      ? t('AI Eklentileri ({n} etkin)').replace('{n}', String(activeCount))
      : t('AI Eklentileri');
    trigger.dataset.tip = tip;
    trigger.setAttribute('aria-label', tip);
  }

  function renderMenu() {
    const scrollTop = menu.querySelector('.ext-menu-list')?.scrollTop ?? 0;
    const head = el('div', 'ext-menu-head');
    head.append(el('strong', '', t('Bu sohbetin AI eklentileri')));
    if (openSettings) {
      const manage = el('button', 'ext-menu-settings', t('Yönet'));
      manage.type = 'button';
      manage.onclick = () => {
        close();
        openSettings();
      };
      head.append(manage);
    }

    const list = el('div', 'ext-menu-list');
    const visible = items.filter(available);
    const usableItems = visible.filter((i) => i.usable);
    const missingCount = visible.length - usableItems.length;

    for (const cat of categories) {
      const group = usableItems.filter((i) => i.category === cat.id);
      if (!group.length) continue;
      list.append(el('small', '', t(cat.title)));
      for (const item of group) {
        const row = el('button', 'ext-menu-row' + (item.chatEnabled ? ' on' : ''));
        row.type = 'button';
        row.setAttribute('aria-pressed', String(item.chatEnabled));
        const labelWrap = el('span', 'ext-menu-label', t(item.shortName || item.name));
        const check = icon(item.chatEnabled ? 'check' : 'plus');
        row.append(labelWrap, check);
        row.onclick = async () => {
          const owner = roomId;
          try {
            const next = await api.aiExtRoomToggle(owner || null, item.id, !item.chatEnabled);
            if (owner !== roomId) return;
            items = next.items || [];
            categories = next.categories || categories;
            paintTrigger();
            if (!menu.hidden) renderMenu();
          } catch (e) {
            notice((e as Error).message);
          }
        };
        list.append(row);
      }
    }

    const parts: Node[] = [head, list];
    if (missingCount > 0 && openSettings) {
      const foot = el(
        'button',
        'ext-menu-foot',
        t('{n} indirilebilir eklenti daha var · İndirmek için aç').replace('{n}', String(missingCount)),
      );
      foot.type = 'button';
      foot.onclick = () => {
        close();
        openSettings();
      };
      parts.push(foot);
    }
    menu.replaceChildren(...parts);
    list.scrollTop = scrollTop;
  }

  async function sync(targetRoomId = roomId) {
    if (!api.aiExtList) return;
    const owner = targetRoomId;
    try {
      const data = await api.aiExtList(owner || null);
      if (owner !== roomId) return;
      items = data?.items || [];
      categories = data?.categories || [];
      paintTrigger();
      if (!menu.hidden) renderMenu();
    } catch {}
  }

  function positionMenu() {
    if (menu.hidden) return;
    const pos = trigger.getBoundingClientRect();
    if (!pos.width) return close();
    const bottom = Math.min(innerHeight - pos.top + 6, Math.max(8, innerHeight - 208));
    menu.style.maxHeight = Math.min(innerHeight * 0.62, innerHeight - bottom - 8) + 'px';
    menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 10, pos.left)) + 'px';
    menu.style.bottom = bottom + 'px';
  }
  window.addEventListener('resize', positionMenu);
  new ResizeObserver(positionMenu).observe(trigger);

  trigger.onclick = async () => {
    if (!menu.hidden) return close();
    const seq = ++epoch;
    try {
      const data = await api.aiExtList(roomId || null);
      if (seq !== epoch) return;
      items = data?.items || [];
      categories = data?.categories || [];
      paintTrigger();
      renderMenu();
      menu.hidden = false;
      positionMenu();
    } catch (e) {
      notice((e as Error).message);
    }
  };

  api.onAiExtChanged?.((data: any) => {
    if (!data?.items) return;
    if (data.roomId && roomId && data.roomId !== roomId) return;
    items = data.items;
    categories = data.categories || categories;
    paintTrigger();
    if (!menu.hidden) renderMenu();
  });

  document.addEventListener('charles-language', () => {
    paintTrigger();
    if (!menu.hidden) renderMenu();
  });

  return {
    switchTo(r: any) {
      roomId = String(r?.id || '');
      temporary = Boolean(r?.temporary);
      items = [];
      paintTrigger();
      close();
      void sync(roomId);
    },
  };
}
