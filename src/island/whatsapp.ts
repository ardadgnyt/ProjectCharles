// Charles Island — Native Embedded WhatsApp Panel (GOWA single-session, dual-pane & compact)

import { LinkifyIt } from 'linkify-it';
import { videoStill } from './video-still';

const links = new LinkifyIt({ fuzzyEmail: false, fuzzyLink: true });

export type WhatsappPanelControls = {
  back: () => void;
  expand: () => void;
  shrink: () => void;
  openApp: () => void;
  settings: () => void;
};

type ChatItem = {
  chat: string;
  name?: string;
  group?: boolean;
  community?: boolean;
  announcement?: boolean;
  parent?: { chat: string; name: string };
  avatar?: string;
  text?: string;
  at?: number | string;
  unread?: number;
  archived?: boolean;
  pinned?: boolean;
  muted?: boolean;
};

type MessageStatus = 'sent' | 'delivered' | 'read' | 'played';

type MessageItem = {
  id: string;
  text?: string;
  file?: string;
  kind?: string;
  media?: any;
  image?: string;
  at?: number | string;
  mine?: boolean;
  name?: string;
  status?: MessageStatus;
  author?: string;
  pinned?: boolean;
  edited?: boolean;
  times?: Partial<Record<MessageStatus, number>>;
  quote?: { name: string; text: string };
  reactions?: { emoji: string; name: string; mine: boolean }[];
};

type CustomList = { id: string; name: string; chats: string[] };
type LocalPrefs = {
  favorites: string[];
  lists: CustomList[];
  recentEmojis: string[];
  stickers: string[];
};

const MAX_FILE_BYTES = 16 * 1024 * 1024;
const PREFS_KEY = 'charles-wa-panel-prefs-v1';
const REFRESH_MS = 6000;
const RECEIPT_DEBOUNCE_MS = 180;

// What a message on its way shows above its text: [icon, label]
const OUTBOX_KINDS: Record<string, [string, string]> = {
  image: ['photo', 'Fotoğraf'],
  video: ['video', 'Video'],
  file: ['doc', 'Belge'],
  audio: ['audio', 'Ses dosyası'],
  voice: ['mic', 'Sesli mesaj'],
  sticker: ['sticker', 'Çıkartma'],
  contact: ['contact', 'Kişi kartı'],
  poll: ['poll', 'Anket'],
};

type Delivery = {
  chat: string;
  kind: string;
  text?: string;
  send: () => Promise<any>;
  sentToast?: string;
  failToast: string;
  settled?: (ok: boolean) => void;
};

const TICK_META: Record<MessageStatus, { icon: 'check' | 'doubleCheck'; label: string; groupLabel?: string; cls: string }> = {
  sent: { icon: 'check', label: 'Gönderildi', cls: 'is-sent' },
  delivered: { icon: 'doubleCheck', label: 'İletildi', groupLabel: 'Herkese teslim edildi', cls: 'is-delivered' },
  read: { icon: 'doubleCheck', label: 'Okundu', groupLabel: 'Herkes okudu', cls: 'is-read' },
  played: { icon: 'doubleCheck', label: 'Dinlendi', groupLabel: 'Herkes dinledi', cls: 'is-played' },
};

function normalizeStatus(status: unknown): MessageStatus | undefined {
  if (status === 'sent' || status === 'delivered' || status === 'read' || status === 'played') return status;
  return undefined;
}

function buildStatusTick(mine: boolean | undefined, status: unknown, isGroup = false): HTMLElement | null {
  if (!mine) return null;
  const st = normalizeStatus(status);
  if (!st) return null;
  const meta = TICK_META[st];
  const label = isGroup && meta.groupLabel ? meta.groupLabel : meta.label;
  const el = h('span', `wp-msg-tick ${meta.cls}`, svgIcon(meta.icon));
  el.dataset.status = st;
  el.title = label;
  el.setAttribute('aria-label', label);
  el.setAttribute('role', 'img');
  return el;
}

function msgContentSig(msg: MessageItem): string {
  const mediaKey = typeof msg.media === 'string' ? msg.media : msg.media ? 'obj' : '';
  return [
    msg.id || '',
    msg.mine ? '1' : '0',
    msg.kind || '',
    msg.file || '',
    msg.text || '',
    msg.at ?? '',
    msg.name || '',
    msg.image || '',
    msg.author || '', msg.pinned ? 'pin' : '', msg.edited ? 'edit' : '',
    msg.quote?.name || '',
    msg.quote?.text || '',
    JSON.stringify(msg.reactions || []),
    mediaKey,
  ].join('\u0001');
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_PATHS: Record<string, string> = {
  copy: 'M8 8h12v13H8zM16 5V3H4v13h1',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 7.5v.3',
  reply: 'M10 5L3 11l7 6M4 11h9q7 0 8 8',
  forward: 'M14 5l7 6-7 6M20 11h-9q-7 0-8 8',
  edit: 'M5 15L16 4l4 4L9 19l-5 1zM14 6l4 4',
  select: 'M4 4h16v16H4zM8 12l3 3 5-6',
  download: 'M12 3v12M7 10l5 5 5-5M4 16v4h16v-4',
  back: 'M15 6l-6 6 6 6',
  expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  shrink: 'M4 14h6v6M4 20l6-6M20 10h-6V4M20 4l-6 6',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  chat: 'M4 5.5h16v10H10l-4 3.5v-3.5H4z',
  archive: 'M3 5h18v4H3zM5 9v10h14V9M10 13h4',
  search: 'M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5',
  x: 'M6 6l12 12M18 6L6 18',
  refresh: 'M19 12a7 7 0 1 1-2.1-5M19.5 4.5V9H15',
  video: 'M3 7h12v10H3zM15 10l6-3v10l-6-3z',
  clip: 'M21.4 11.1l-9.2 9.2a5.5 5.5 0 0 1-7.8-7.8l9.2-9.2a3.5 3.5 0 0 1 5 5l-9.2 9.2a1.5 1.5 0 0 1-2.1-2.1l8.5-8.5',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 10h.01M15 10h.01M8.5 14.5a4.5 4.5 0 0 0 7 0',
  sticker: 'M15.5 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3zM15 3v6h6',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3',
  send: 'M21 3L3 10.5l7.5 3L13.5 21 21 3zM10.5 13.5L21 3',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h4',
  photo: 'M4 5h16v14H4zM8.5 10a1.5 1.5 0 1 0 0-.01M4 16l4.5-4.5 3.5 3.5 3-3 5 5',
  camera: 'M4 7h4l2-2h4l2 2h4v12H4zM12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  audio: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H4zM17 14h3v5h-3z',
  contact: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0',
  poll: 'M5 7h10M5 12h14M5 17h7',
  stickerPlus: 'M14 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h8l7-7V6a3 3 0 0 0-3-3h-4zM12 8v8M8 12h8',
  mute: 'M11 5L6 9H3v6h3l5 4V5zM22 9l-6 6M16 9l6 6',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15L6 16zM10 20.5a2 2 0 0 0 4 0',
  pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7',
  unread: 'M4 6h16v11H8l-4 3V6zM17 5a2 2 0 1 0 0 .01',
  heart: 'M12 20s-7-4.5-7-10a4.2 4.2 0 0 1 7-3.1A4.2 4.2 0 0 1 19 10c0 5.5-7 10-7 10z',
  list: 'M4 6h16v12H4zM8 10h8M8 14h5',
  block: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM6 6l12 12',
  clear: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12h8',
  trash: 'M5 7h14M10 4h4M7 7l1 13h8l1-13M10 11v6M14 11v6',
  chevronRight: 'M9 6l6 6-6 6',
  chevronUp: 'M6 15l6-6 6 6',
  chevronDown: 'M6 9l6 6 6-6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  doubleCheck: 'M2.5 12.5l4 4L15 8M9.5 16.5l2 2L20.5 9.5',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 5.5v13M15.5 5.5v13',
  plus: 'M12 5v14M5 12h14',
  sending: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2',
  whatsapp: 'M4.6 16.2A8.5 8.5 0 1 1 7.8 19.4L3.5 20.5zM8.9 7.9h1.3c.3 0 .6.2.7.5l.5 1.4c.1.3 0 .6-.2.8l-.8.8q.6 1.7 2.4 2.4l.8-.8c.2-.2.5-.3.8-.2l1.4.5c.3.1.5.4.5.7v1.3c0 .5-.4.9-.9.9q-5.6-.3-7.4-7.4c0-.5.4-.9.9-.9z',
};

const EMOJI_GROUPS: { id: string; icon: string; label: string; items: { e: string; k: string }[] }[] = [
  {
    id: 'faces',
    icon: '😀',
    label: 'Yüzler',
    items: [
      { e: '😀', k: 'gülümse mutlu' }, { e: '😁', k: 'sırıt mutlu' }, { e: '😂', k: 'kahkaha gül' },
      { e: '🤣', k: 'kahkaha gül' }, { e: '😊', k: 'gülümse sıcak' }, { e: '😍', k: 'aşk kalp göz' },
      { e: '🥰', k: 'sevgi kalp' }, { e: '😘', k: 'öpücük' }, { e: '😎', k: 'havalı gözlük' },
      { e: '🤩', k: 'yıldız harika' }, { e: '🤔', k: 'düşün' }, { e: '🤨', k: 'şüphe' },
      { e: '😐', k: 'nötr' }, { e: '🙄', k: 'göz devir' }, { e: '😮', k: 'şaşkın' },
      { e: '😴', k: 'uyku' }, { e: '😢', k: 'üzgün ağla' }, { e: '😭', k: 'ağla' },
      { e: '😤', k: 'sinirli' }, { e: '😡', k: 'kızgın' }, { e: '🤯', k: 'şok kafa' },
      { e: '🥳', k: 'parti kutlama' }, { e: '🥺', k: 'lütfen üzgün' }, { e: '😅', k: 'ter gül' },
    ],
  },
  {
    id: 'hands',
    icon: '👋',
    label: 'Eller',
    items: [
      { e: '👍', k: 'tamam beğen onay' }, { e: '👎', k: 'beğenme hayır' }, { e: '👋', k: 'selam merhaba' },
      { e: '🙏', k: 'teşekkür lütfen' }, { e: '👏', k: 'alkış tebrik' }, { e: '🤝', k: 'anlaşma tokalaş' },
      { e: '👌', k: 'harika tamam' }, { e: '✌️', k: 'barış zafer' }, { e: '🤞', k: 'şans' },
      { e: '💪', k: 'güçlü kas' }, { e: '🫶', k: 'kalp el' }, { e: '🙌', k: 'yaşasın' },
      { e: '👀', k: 'bak göz' }, { e: '🧠', k: 'beyin akıl' }, { e: '🫡', k: 'selam saygı' },
      { e: '🤦', k: 'eyvah' },
    ],
  },
  {
    id: 'hearts',
    icon: '❤️',
    label: 'Kalpler',
    items: [
      { e: '❤️', k: 'kalp aşk kırmızı' }, { e: '🧡', k: 'turuncu kalp' }, { e: '💛', k: 'sarı kalp' },
      { e: '💚', k: 'yeşil kalp' }, { e: '💙', k: 'mavi kalp' }, { e: '💜', k: 'mor kalp' },
      { e: '🖤', k: 'siyah kalp' }, { e: '🤍', k: 'beyaz kalp' }, { e: '💔', k: 'kırık kalp' },
      { e: '🔥', k: 'ateş süper' }, { e: '✨', k: 'parıltı yıldız' }, { e: '⭐', k: 'yıldız' },
      { e: '💯', k: 'yüz tam' }, { e: '🎉', k: 'kutlama konfeti' }, { e: '✅', k: 'onay tamam' },
      { e: '❌', k: 'iptal hayır' },
    ],
  },
  {
    id: 'objects',
    icon: '☕',
    label: 'Nesneler',
    items: [
      { e: '☕', k: 'kahve çay' }, { e: '🍕', k: 'pizza yemek' }, { e: '🍔', k: 'burger' },
      { e: '🎂', k: 'pasta doğum günü' }, { e: '🎵', k: 'müzik' }, { e: '🎧', k: 'kulaklık' },
      { e: '💻', k: 'bilgisayar kod' }, { e: '📱', k: 'telefon' }, { e: '📷', k: 'kamera foto' },
      { e: '🚀', k: 'roket hızlı' }, { e: '⚡', k: 'şimşek enerji' }, { e: '💡', k: 'fikir ampul' },
      { e: '📌', k: 'sabitle iğne' }, { e: '📅', k: 'takvim tarih' }, { e: '⏰', k: 'saat alarm' },
      { e: '🏆', k: 'kupa ödül' },
    ],
  },
];

const AVATAR_COLORS = ['#1d6b57', '#2b5f8a', '#6b4c9a', '#8c5a2b', '#2f6f73', '#8a3d56', '#4a6b35'];
// WCAG AA/AAA (>= 7.2:1) sender name palette on dark incoming bubbles (#1f252a), matching AVATAR_COLORS hues.
const SENDER_COLORS = ['#4ade9e', '#6cc0ff', '#c4a0ff', '#f5b773', '#5cd8e0', '#ff94b6', '#a4e078'];

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const c of children) if (c !== null && c !== undefined && c !== false) node.append(c);
  return node;
}

function svgIcon(name: string, cls = ''): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', ICON_PATHS[name] || '');
  svg.append(p);
  return svg;
}

function iconBtn(name: string, title: string, onClick: (ev: MouseEvent) => void, cls = 'wp-icon-btn'): HTMLButtonElement {
  const b = h('button', cls, svgIcon(name));
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  b.addEventListener('click', onClick);
  return b;
}

function safeImageSrc(src: unknown): string {
  if (typeof src !== 'string') return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(src)) return src;
  if (src.startsWith('blob:')) return src;
  return '';
}

function safeAudioSrc(src: unknown): string {
  if (typeof src !== 'string') return '';
  if (src.startsWith('data:audio/') || src.startsWith('blob:')) return src;
  return '';
}

function toMs(at: number | string | undefined): number {
  if (typeof at === 'number' && Number.isFinite(at)) return at < 1e12 ? at * 1000 : at;
  if (typeof at === 'string' && at) {
    const num = Number(at);
    if (Number.isFinite(num) && num > 0) return num < 1e12 ? num * 1000 : num;
    const parsed = Date.parse(at);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

/** Dates follow the interface language, not Turkish everywhere. */
const dateLocale = () => (document.documentElement?.lang || 'tr').replace(/^en$/, 'en-GB');

function formatClock(at: number | string | undefined): string {
  const ms = toMs(at);
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
}

function formatChatTime(at: number | string | undefined): string {
  const ms = toMs(at);
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return formatClock(ms);
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return 'Dün';
  return d.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit' });
}

function formatDayLabel(at: number | string | undefined): string {
  const ms = toMs(at);
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'BUGÜN';
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return 'DÜN';
  return d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }).toLocaleUpperCase(dateLocale());
}

/** For searching: "İstanbul", "ISTANBUL" and "istanbul" are the same word, whichever keyboard typed them. */
function fold(text: string): string {
  return text.toLowerCase().replace(/\u0307/g, '').replace(/ı/g, 'i');
}

// WhatsApp takes a change for 15 minutes and "delete for everyone" for about two and a half days.
const EDIT_MS = 15 * 60_000;
const REVOKE_MS = 60 * 3_600_000;
function sentWithin(at: number | string | undefined, limit: number): boolean {
  const ms = toMs(at);
  return !ms || Date.now() - ms < limit;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Root mean square per interval, normalized within this recording. Silence stays flat.
function voiceLevels(buffer: AudioBuffer, count = 40): number[] {
  const levels = new Array<number>(count).fill(0);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < count; i++) {
      const start = Math.floor(i * data.length / count);
      const end = Math.floor((i + 1) * data.length / count);
      let energy = 0;
      for (let j = start; j < end; j++) energy += data[j] * data[j];
      levels[i] += energy / Math.max(1, end - start);
    }
  }
  const peak = Math.max(1e-7, ...levels);
  return levels.map((v) => Math.pow(v / peak, 0.3));
}

function initialsOf(name: string): string {
  const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const JID_SUFFIX = /@(?:s\.whatsapp\.net|lid|g\.us|c\.us|broadcast|newsletter)$/i;

function readablePhone(value?: string): string {
  const text = (value || '').trim();
  const match = /^(\d+)(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/i.exec(text);
  return match ? '+' + match[1] : '';
}

function readableLabel(value?: string, fallback = ''): string {
  const text = (value || '').trim();
  if (!text) return fallback;
  const phone = readablePhone(text);
  if (phone) return phone;
  if (/@g\.us$/i.test(text)) return fallback || 'WhatsApp grubu';
  if (JID_SUFFIX.test(text)) return fallback;
  return text;
}

function messageSenderLabel(msg: Pick<MessageItem, 'name' | 'author'>, fallback = 'Kişi'): string {
  return readableLabel(msg.name) || readableLabel(msg.author) || fallback;
}

function colorIndex(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return Math.abs(hash) % AVATAR_COLORS.length;
}

function colorFor(seed: string): string {
  return AVATAR_COLORS[colorIndex(seed)];
}

function senderColorFor(seed: string): string {
  return SENDER_COLORS[colorIndex(seed)];
}

function makeAvatar(chat: ChatItem, small = false): HTMLElement {
  const box = h('div', small ? 'wp-avatar is-sm' : 'wp-avatar');
  const src = safeImageSrc(chat.avatar);
  if (src) {
    const img = h('img');
    img.src = src;
    img.alt = '';
    box.append(img);
  } else {
    box.style.background = colorFor(chat.chat || chat.name || 'wa');
    box.textContent = initialsOf(readableLabel(chat.name) || readableLabel(chat.chat, '?'));
  }
  return box;
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const idx = dataUrl.indexOf(',');
  const header = dataUrl.slice(0, idx);
  const b64 = dataUrl.slice(idx + 1);
  const mime = /^data:([^;]+);/.exec(header)?.[1] || 'image/webp';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, mime };
}

function loadPrefs(): LocalPrefs {
  const fallback: LocalPrefs = { favorites: [], lists: [], recentEmojis: [], stickers: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return {
      favorites: Array.isArray(raw.favorites) ? raw.favorites.filter((x: any) => typeof x === 'string') : [],
      lists: Array.isArray(raw.lists)
        ? raw.lists
            .filter((x: any) => x && typeof x.id === 'string' && typeof x.name === 'string')
            .map((x: any) => ({
              id: x.id,
              name: x.name,
              chats: Array.isArray(x.chats) ? x.chats.filter((c: any) => typeof c === 'string') : [],
            }))
        : [],
      recentEmojis: Array.isArray(raw.recentEmojis) ? raw.recentEmojis.filter((x: any) => typeof x === 'string').slice(0, 24) : [],
      stickers: Array.isArray(raw.stickers) ? raw.stickers.filter((x: any) => Boolean(safeImageSrc(x))).slice(0, 36) : [],
    };
  } catch {
    return fallback;
  }
}

function savePrefs(prefs: LocalPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // If localStorage is full (stickers), trim oldest stickers and retry once.
    try {
      prefs.stickers = prefs.stickers.slice(0, 12);
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {}
  }
}

export function whatsappPanel(api: any, controls: WhatsappPanelControls) {
  const root = h('div', 'wp-root');
  root.dataset.compact = '0';
  root.dataset.view = 'list';

  // State
  let opened = false;
  let compactMode = false;
  let connected = true;
  let showArchived = false;
  let activeFilter = 'all'; // 'all' | 'unread' | 'groups' | 'favorites' | 'list:<id>'
  let searchQuery = '';
  let inChatSearchOpen = false;
  let inChatQuery = '';
  let inChatMatches: HTMLElement[] = [];
  let inChatMatchIndex = -1;
  let chats: ChatItem[] = [];
  let selectedChat: string | null = null;
  let activeMessages: MessageItem[] = [];
  let activePreview: ChatItem | null = null;
  let prefs: LocalPrefs = loadPrefs();
  let refreshTimer = 0;
  let receiptTimer = 0;
  let changeTimer = 0;
  let unsubChanges: (() => void) | undefined;
  let unsubReceipt: (() => void) | null = null;
  let listReq = 0;
  let convReq = 0;
  let toastTimer = 0;
  let listState: 'loading' | 'ready' | 'error' = 'loading';
  let conversationLoaded = false;

  type RenderedMsg = {
    sig: string;
    status: MessageStatus | undefined;
    mine: boolean;
    group: boolean;
    row: HTMLElement;
    foot: HTMLElement;
    tickEl: HTMLElement | null;
    micEl: HTMLElement | null;
    voice?: { el: HTMLElement; micEl: HTMLElement };
    day: string;
  };
  let renderedItems: RenderedMsg[] = [];

  // Media / Recorder / Audio / Camera resources to clean up on close()
  let activeAudio: HTMLAudioElement | null = null;
  let activeAudioBtn: HTMLButtonElement | null = null;
  const audioCache = new Map<string, string>();
  const listened = new Set<string>();
  let audioRequest = 0;
  let audioObserver: IntersectionObserver | undefined;
  const voicePreviews = new WeakMap<Element, () => Promise<void>>();
  let previewQueue = Promise.resolve();
  // Photos (and stills of videos) the backend has not sent along: loaded when they come into sight, at most two at a time. Each is
  // tried once by itself; after a failure only its button asks again. Everything here is for the open chat.
  const PHOTO_CACHE = 40;
  const photoCache = new Map<string, string>();
  const photoFailed = new Set<string>();
  const photoBusy = new Set<string>();
  const photoQueue = new Set<string>();
  const photoSlots = new Map<string, { video?: boolean; wait: (on: boolean) => void; show: (img: HTMLImageElement, src: string) => void }>();
  let photoFetching = 0;
  let stillFetching = false;
  let photoObserver: IntersectionObserver | undefined;
  let mediaRecorder: MediaRecorder | null = null;
  let micStream: MediaStream | null = null;
  let micAudioCtx: AudioContext | null = null;
  let recTimer = 0;
  let recRaf = 0;
  let recStartedAt = 0;
  let recSession = 0;
  let recActiveSession = 0;
  let recSendApprovedSession = 0;
  let recChatTarget: string | null = null;
  let recHold = false;
  let camHold = false;
  let camSession = 0;
  let mediaShelfHeld = false;
  let cameraStream: MediaStream | null = null;

  function syncMediaShelfHold() {
    const want = recHold || camHold;
    if (want === mediaShelfHeld) return;
    mediaShelfHeld = want;
    void Promise.resolve(api.shelfHold?.(want)).catch(() => {});
  }

  // Messages the backend has not answered for yet, and text that came back unsent (memory only, per chat)
  const outbox: { chat: string; row: HTMLElement }[] = [];
  const unsentText = new Map<string, string>();

  // Picker state
  let stickerScroll: IntersectionObserver | undefined;
  let pickerTab: 'emoji' | 'sticker' = 'emoji';
  let emojiCat = 'faces';
  let pickerQuery = '';

  // Hidden file inputs
  const fileInput = h('input');
  fileInput.type = 'file';
  fileInput.hidden = true;
  let pendingFileKind: 'file' | 'media' | 'audio' = 'file';
  let pendingFileChat: string | null = null;

  // Toast
  const toastEl = h('div', 'wp-toast');
  toastEl.hidden = true;

  function showToast(msg: string, type: 'error' | 'ok' | 'info' = 'info') {
    window.clearTimeout(toastTimer);
    toastEl.className = 'wp-toast' + (type === 'error' ? ' is-error' : type === 'ok' ? ' is-ok' : '');
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, type === 'error' ? 4200 : 2600);
  }
  toastEl.addEventListener('click', () => {
    toastEl.hidden = true;
  });

  async function callBackend(action: string, args: Record<string, any> = {}): Promise<any> {
    if (!api || typeof api.whatsappPanel !== 'function') {
      throw new Error('WhatsApp arka ucu kullanılamıyor.');
    }
    const res = await api.whatsappPanel(action, args);
    if (res && typeof res === 'object' && res.error) {
      throw new Error(String(res.error));
    }
    return res;
  }

  function rememberSticker(dataUrl: string) {
    const safe = safeImageSrc(dataUrl);
    if (!safe) return;
    if (prefs.stickers.includes(safe)) return;
    prefs.stickers = [safe, ...prefs.stickers].slice(0, 36);
    savePrefs(prefs);
  }

  // ── Left Rail (Normal Mode) ──
  const railUnreadBadge = h('span', 'wp-rail-badge');
  railUnreadBadge.hidden = true;

  const railBackBtn = iconBtn('back', 'Geri', () => controls.back());
  const railRefreshBtn = iconBtn('refresh', 'Yenile', () => void refreshAll(true));
  const railShrinkBtn = iconBtn('shrink', 'Paneli küçült', () => controls.shrink());
  const railAppBtn = iconBtn('whatsapp', 'WhatsApp uygulamasında aç', () => controls.openApp());
  const railChatsBtn = iconBtn('chat', 'Sohbetler', () => {
    showArchived = false;
    updateArchiveButtons();
    renderChatList();
  });
  railChatsBtn.append(railUnreadBadge);
  railChatsBtn.classList.add('is-active');

  const railArchiveBtn = iconBtn('archive', 'Arşivlenmiş sohbetler', () => {
    showArchived = !showArchived;
    updateArchiveButtons();
    renderChatList();
  });
  const railSettingsBtn = iconBtn('settings', 'WhatsApp Ayarları', () => controls.settings());

  const rail = h(
    'aside',
    'wp-rail',
    h('div', 'wp-rail-group', railBackBtn, railRefreshBtn, railShrinkBtn, railAppBtn),
    h('div', 'wp-rail-group', railChatsBtn, railArchiveBtn, railSettingsBtn),
  );

  // ── Sidebar (Chat List) ──
  const sideTitle = h('h2', 'wp-side-title', 'Sohbetler');
  const compactBackBtn = iconBtn('back', 'Geri', () => controls.back(), 'wp-icon-btn wp-only-compact');
  const sideRefreshBtn = iconBtn('refresh', 'Yenile', () => void refreshAll(true));
  const compactArchiveBtn = iconBtn(
    'archive',
    'Arşiv',
    () => {
      showArchived = !showArchived;
      updateArchiveButtons();
      renderChatList();
    },
    'wp-icon-btn wp-only-compact',
  );
  const compactExpandBtn = iconBtn('expand', 'Tam WhatsApp paneline geç', () => controls.expand(), 'wp-icon-btn wp-only-compact');
  const compactSettingsBtn = iconBtn('settings', 'Ayarlar', () => controls.settings(), 'wp-icon-btn wp-only-compact');

  const sideHead = h(
    'div',
    'wp-side-head',
    h('div', 'wp-side-title-wrap', compactBackBtn, sideTitle),
    h('div', 'wp-side-actions', sideRefreshBtn, compactArchiveBtn, compactExpandBtn, compactSettingsBtn),
  );

  const searchInput = h('input', 'wp-search-input');
  searchInput.type = 'text';
  searchInput.placeholder = 'Ara';
  searchInput.setAttribute('aria-label', 'Sohbet ara');

  const searchClear = h('button', 'wp-search-clear', svgIcon('x'));
  searchClear.type = 'button';
  searchClear.hidden = true;
  searchClear.title = 'Temizle';
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    searchQuery = '';
    searchClear.hidden = true;
    renderChatList();
  });

  searchInput.addEventListener('input', () => {
    searchQuery = fold(searchInput.value.trim());
    searchClear.hidden = !searchQuery;
    renderChatList();
  });

  const searchBox = h('div', 'wp-search-box', svgIcon('search'), searchInput, searchClear);
  const chipsRow = h('div', 'wp-chips');
  const chatListEl = h('div', 'wp-chat-list wp-scroll');

  const sidebar = h('section', 'wp-sidebar', sideHead, searchBox, chipsRow, chatListEl);

  function updateArchiveButtons() {
    sideTitle.textContent = showArchived ? 'Arşiv' : 'Sohbetler';
    railArchiveBtn.classList.toggle('is-active', showArchived);
    railChatsBtn.classList.toggle('is-active', !showArchived);
    compactArchiveBtn.classList.toggle('is-active', showArchived);
  }

  function renderChips() {
    chipsRow.replaceChildren();
    const base: { id: string; label: string }[] = [
      { id: 'all', label: 'Tümü' },
      { id: 'unread', label: 'Okunmamış' },
      { id: 'groups', label: 'Gruplar' },
      { id: 'favorites', label: 'Favoriler' },
      { id: 'communities', label: 'Topluluklar' },
    ];
    for (const l of prefs.lists) base.push({ id: `list:${l.id}`, label: l.name });

    if (!base.some((x) => x.id === activeFilter)) activeFilter = 'all';

    for (const item of base) {
      const btn = h('button', 'wp-chip' + (activeFilter === item.id ? ' is-active' : ''), item.label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        activeFilter = item.id;
        renderChips();
        renderChatList();
        if (activeFilter === 'groups' || activeFilter === 'communities') void refreshList(true);
      });
      chipsRow.append(btn);
    }
  }

  function filteredChats(): ChatItem[] {
    let list = chats.filter((c) => Boolean(c.archived) === showArchived);
    if (activeFilter === 'unread') list = list.filter((c) => (c.unread || 0) > 0);
    else if (activeFilter === 'groups') list = list.filter((c) => Boolean(c.group));
    else if (activeFilter === 'communities') list = list.filter((c) => c.community || c.parent || c.announcement);
    else if (activeFilter === 'favorites') list = list.filter((c) => prefs.favorites.includes(c.chat));
    else if (activeFilter.startsWith('list:')) {
      const id = activeFilter.slice(5);
      const found = prefs.lists.find((l) => l.id === id);
      list = found ? list.filter((c) => found.chats.includes(c.chat)) : [];
    }
    if (searchQuery) {
      list = list.filter((c) => {
        const hay = fold(`${c.name || ''} ${c.chat || ''} ${c.parent?.name || ''} ${c.text || ''}`);
        return hay.includes(searchQuery);
      });
    }
    if (activeFilter === 'communities') {
      const parent = (c: ChatItem) => c.parent?.name || c.name || c.chat;
      return list.sort((a,b) => parent(a).localeCompare(parent(b), 'tr') ||
        Number(!!b.community) - Number(!!a.community) || Number(!!b.announcement) - Number(!!a.announcement));
    }
    return [...list].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return toMs(b.at) - toMs(a.at);
    });
  }

  function renderChatList() {
    const totalUnread = chats.filter((c) => !c.archived).reduce((acc, c) => acc + (c.unread || 0), 0);
    railUnreadBadge.textContent = totalUnread > 99 ? '99+' : String(totalUnread);
    railUnreadBadge.hidden = totalUnread <= 0;

    const visible = filteredChats();
    const previousSize = chatListEl.childElementCount || 0;
    // the list is drawn again every few seconds: the keyboard stays on the same chat
    const at = document.activeElement as HTMLElement | null;
    const focusedChat = at?.dataset?.chat && chatListEl.contains(at) ? at.dataset.chat : '';
    chatListEl.onscroll = null;
    chatListEl.replaceChildren();
    if (!visible.length) {
      chatListEl.append(
        h('div', 'wp-empty-list', listState === 'loading' ? 'Sohbetler yükleniyor…' : listState === 'error' ? 'Sohbetler yüklenemedi.' : showArchived ? 'Arşivlenmiş sohbet yok.' : searchQuery ? 'Eşleşen sohbet bulunamadı.' : 'Henüz sohbet yok.'),
      );
      return;
    }

    // Keep very large synced address books out of the DOM until scrolled into view.
    const appendPage = () => {
      for (const item of visible.splice(0, 60)) appendChat(item);
    };
    do { appendPage(); } while (visible.length && chatListEl.childElementCount < previousSize);
    if (focusedChat) {
      (Array.from(chatListEl.children) as HTMLElement[]).find((row) => row.dataset.chat === focusedChat)?.focus({ preventScroll: true });
    }
    chatListEl.onscroll = () => {
      if (visible.length && chatListEl.scrollHeight - chatListEl.scrollTop - chatListEl.clientHeight < 320) appendPage();
    };

    function appendChat(item: ChatItem) {
      const row = h('button', 'wp-chat-row' + (item.chat === selectedChat ? ' is-selected' : ''));
      row.type = 'button';
      row.dataset.chat = item.chat;

      const nameEl = h('span', 'wp-chat-name', readableLabel(item.name) || readableLabel(item.chat, item.group ? 'WhatsApp grubu' : 'WhatsApp kişisi'));
      const timeEl = h('span', 'wp-chat-time' + ((item.unread || 0) > 0 ? ' has-unread' : ''), formatChatTime(item.at));
      const top = h('div', 'wp-chat-top', nameEl, timeEl);

      const parentLabel = readableLabel(item.parent?.name);
      const previewEl = h(
        'span',
        'wp-chat-preview',
        item.community
          ? 'Topluluk · Grupları gör'
          : parentLabel && (activeFilter === 'communities' || !item.text)
            ? (item.announcement ? 'Duyurular · ' : '') + parentLabel
            : item.text || (item.group ? 'Grup sohbeti' : ''),
      );
      // what people wrote is not interface text: the language setting must not change it
      nameEl.translate = !readableLabel(item.name);
      if (!item.community && item.text) previewEl.translate = false;
      const meta = h('span', 'wp-chat-meta');
      if (prefs.favorites.includes(item.chat)) meta.append(h('span', 'wp-meta-icon is-fav', svgIcon('heart')));
      if (item.muted) meta.append(h('span', 'wp-meta-icon', svgIcon('mute')));
      if (item.pinned) meta.append(h('span', 'wp-meta-icon', svgIcon('pin')));
      if ((item.unread || 0) > 0) meta.append(h('span', 'wp-unread-pill', String(item.unread)));

      const bottom = h('div', 'wp-chat-bottom', previewEl, meta);
      const avatar = makeAvatar(item);
      if (item.group) {
        avatar.title = item.community ? 'Topluluk bilgisi' : 'Grup bilgisi';
        avatar.addEventListener('click', (ev) => {
          ev.stopPropagation();
          void openGroup(item.chat);
        });
      }
      row.append(avatar, h('div', 'wp-chat-body', top, bottom));

      row.addEventListener('click', () => {
        closePopovers();
        if (item.community) void openGroup(item.chat);
        else void selectChat(item.chat);
      });
      row.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        openContextMenu(item, ev.clientX, ev.clientY);
      });
      chatListEl.append(row);
    }
  }

  // ── Main Conversation Pane ──
  const chatBackBtn = iconBtn(
    'back',
    'Sohbet listesi',
    () => {
      closePopovers();
      stopVoiceRecording(true); // the recording bar is hidden in the list: never keep the microphone open there
      root.dataset.view = 'list';
    },
    'wp-icon-btn wp-only-compact',
  );
  const headAvatarSlot = h('div');
  const headName = h('div', 'wp-chat-head-name');
  const headSub = h('div', 'wp-chat-head-sub');
  const headLeft = h('div', 'wp-chat-head-left', chatBackBtn, headAvatarSlot, h('div', 'wp-chat-head-info', headName, headSub));

  /** The kind of information window a chat has: a group's, a person's, or none (channels and the like). */
  function infoKind(chat: string | null, group?: boolean): 'group' | 'contact' | '' {
    if (!chat) return '';
    if (group || /@g\.us$/i.test(chat)) return 'group';
    return /@(s\.whatsapp\.net|c\.us|lid)$/i.test(chat) ? 'contact' : '';
  }

  /** The information window of a group, or of the person in a one-to-one chat. */
  async function openGroup(chat: string) {
    const contact = infoKind(chat, chats.find((c) => c.chat === chat)?.group) === 'contact';
    closePopovers();
    const epoch = chatEpoch;
    rememberFocus();
    const { showGroupInfo } = await import('./whatsapp-groups');
    if (!opened || epoch !== chatEpoch) return;
    const archive = new Map<string, MessageItem>();
    const escape = showGroupInfo({
      chat, contact, backdrop: modalBackdrop, close: closeModal,
      load: (id, opts) => callBackend(contact ? 'contactInfo' : 'groupInfo', { chat: id, refresh: Boolean(opts?.refresh) }),
      manage: contact ? undefined : async (id, op, args) => {
        const result = await callBackend('groupManage', { ...args, chat: id, op });
        if (op === 'leave' || op === 'name') void refreshList(false);
        return result;
      },
      message: contact ? undefined : async (id, member) => {
        const at = chatEpoch;
        const person = await callBackend('messageAction', { chat: id, op: 'private', member });
        if (!opened || at !== chatEpoch || modalEscape !== escape) return;
        if (!person?.chat) throw new Error('Özel sohbet açılamadı.');
        closeModal();
        startDirectChat(person);
        composerInput.focus();
      },
      block: contact ? async (id, on) => {
        const result = await callBackend('chatAction', { chat: id, op: on ? 'block' : 'unblock' });
        if (!result?.cancelled) void refreshList(false);
        return result;
      } : undefined,
      people: () => chats.flatMap((c) => {
        const phone = c.group ? '' : readablePhone(c.chat);
        return phone ? [{ name: readableLabel(c.name), phone }] : [];
      }),
      copy: async (text) => {
        try { await api.copy(text); } catch { throw new Error('Kopyalanamadı.'); }
      },
      notify: showToast,
      library: async (id, cursor) => {
        const result = await callBackend('groupLibrary', { chat: id, cursor });
        if (Array.isArray(result?.messages)) {
          for (const msg of result.messages) {
            if (msg?.id) archive.set(id + '\n' + msg.id, msg);
          }
        }
        return result;
      },
      links: webLinks,
      linked: linkedText,
      openLink: openWebLink,
      thumbnail: (id, message, video) => video ? videoImage(id, message) : callBackend('originalImage', { chat: id, id: message, thumbnail: true }),
      saveMenu: attachmentMenu,
      playVideo,
      preview: (id, message) => callBackend('originalImage', { chat: id, id: message }),
      locate: async (id, message) => {
        closeModal();
        if (selectedChat !== id || root.dataset.view !== 'chat') await selectChat(id);
        if (!opened || selectedChat !== id) return;
        const row = renderedItems.find((item) => item.row.dataset.msgId === message)?.row;
        if (row) {
          row.scrollIntoView({ block: 'center' });
          row.animate([{ opacity: .4 }, { opacity: 1 }], { duration: 500 });
        } else {
          const msg = archive.get(id + '\n' + message);
          if (!msg) return showToast('Mesaj artık bulunamıyor.', 'error');
          const { body, button } = messageDialog(contact ? 'Sohbet arşivi' : 'Grup arşivi');
          body.append(h('strong', '', msg.mine ? 'Siz' : messageSenderLabel(msg, contact ? 'WhatsApp kişisi' : 'Grup üyesi')),
            linkedText(describe(msg)), h('span', '', formatDayLabel(msg.at) + ' · ' + formatClock(msg.at)));
          button(contact ? 'Kişi bilgisi' : 'Grup bilgisi', () => void openGroup(id));
        }
      },
      select: (id) => { closeModal(); void selectChat(id); },
    });
    modalEscape = escape;
  }
  headLeft.addEventListener('click', (ev) => {
    if (selectedChat && infoKind(selectedChat, activePreview?.group) && !chatBackBtn.contains(ev.target as Node)) void openGroup(selectedChat);
  });
  headLeft.addEventListener('keydown', (ev) => {
    if (ev.target === headLeft && selectedChat && infoKind(selectedChat, activePreview?.group) && ['Enter', ' '].includes(ev.key)) {
      ev.preventDefault();
      void openGroup(selectedChat);
    }
  });

  const inChatSearchBtn = iconBtn('search', 'Sohbette ara', () => {
    inChatSearchOpen = !inChatSearchOpen;
    inChatSearchBar.hidden = !inChatSearchOpen;
    if (inChatSearchOpen) {
      inChatSearchInput.focus();
    } else {
      clearInChatSearch(true);
    }
  });
  const headExpandBtn = iconBtn('expand', 'Tam WhatsApp paneline geç', () => controls.expand(), 'wp-icon-btn wp-only-compact');

  const chatHead = h(
    'div',
    'wp-chat-head',
    headLeft,
    h('div', 'wp-chat-head-actions', inChatSearchBtn, headExpandBtn),
  );
  chatHead.hidden = true;

  const inChatSearchInput = h('input');
  inChatSearchInput.type = 'text';
  inChatSearchInput.placeholder = 'Mesajlarda ara...';
  const inChatCount = h('span', 'wp-inchat-count', '');
  const inChatPrevBtn = iconBtn('chevronUp', 'Önceki eşleşme', () => stepInChatMatch(-1));
  const inChatNextBtn = iconBtn('chevronDown', 'Sonraki eşleşme', () => stepInChatMatch(1));
  inChatPrevBtn.disabled = true;
  inChatNextBtn.disabled = true;
  const inChatCloseBtn = iconBtn('x', 'Aramayı kapat', () => clearInChatSearch(true));

  function syncInChatMatchHighlight(scrollToActive: boolean) {
    for (let i = 0; i < inChatMatches.length; i++) {
      inChatMatches[i].classList.toggle('is-current-match', i === inChatMatchIndex);
    }
    inChatCount.textContent = inChatQuery
      ? inChatMatches.length
        ? `${inChatMatchIndex + 1}/${inChatMatches.length}`
        : '0 eşleşme'
      : '';
    const noMatches = inChatMatches.length === 0;
    inChatPrevBtn.disabled = noMatches;
    inChatNextBtn.disabled = noMatches;
    if (scrollToActive && inChatMatchIndex >= 0 && inChatMatches[inChatMatchIndex]) {
      inChatMatches[inChatMatchIndex].scrollIntoView({ block: 'center' });
    }
  }

  function stepInChatMatch(delta: number) {
    if (!inChatMatches.length) return;
    const base = inChatMatchIndex < 0 ? 0 : inChatMatchIndex;
    inChatMatchIndex = (base + delta + inChatMatches.length) % inChatMatches.length;
    syncInChatMatchHighlight(true);
  }

  function clearInChatSearch(rerender: boolean) {
    inChatSearchOpen = false;
    inChatQuery = '';
    inChatMatches = [];
    inChatMatchIndex = -1;
    inChatSearchInput.value = '';
    inChatCount.textContent = '';
    inChatPrevBtn.disabled = true;
    inChatNextBtn.disabled = true;
    inChatSearchBar.hidden = true;
    if (rerender) renderMessages(false);
  }

  inChatSearchInput.addEventListener('input', () => {
    inChatQuery = fold(inChatSearchInput.value.trim());
    renderMessages(false, true);
  });
  inChatSearchInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && inChatMatches.length) {
      ev.preventDefault();
      stepInChatMatch(ev.shiftKey ? -1 : 1);
    }
  });
  const inChatSearchBar = h('div', 'wp-inchat-search', inChatSearchInput, inChatCount, inChatPrevBtn, inChatNextBtn, inChatCloseBtn);
  inChatSearchBar.hidden = true;

  const messagesEl = h('div', 'wp-messages wp-scroll');
  messagesEl.hidden = true;

  const placeholderEl = h(
    'div',
    'wp-placeholder',
    h('div', 'wp-placeholder-icon', svgIcon('whatsapp')),
    h('h3', '', 'WhatsApp'),
    h('p', '', 'Mesajlaşmak için soldan bir sohbet seçin. Mevcut Charles oturumunuzla doğrudan çalışır.'),
  );

  // ── Composer Bar ──
  const attachBtn = iconBtn('clip', 'Ekle', (ev) => {
    ev.stopPropagation();
    const willOpen = attachMenu.hidden;
    closePopovers();
    attachMenu.hidden = !willOpen;
  });

  const emojiBtn = iconBtn('smile', 'Emoji ve Çıkartma', (ev) => {
    ev.stopPropagation();
    const willOpen = pickerEl.hidden;
    closePopovers();
    if (willOpen) {
      pickerEl.hidden = false;
      renderPicker();
    }
  });

  const composerInput = h('textarea', 'wp-input');
  composerInput.rows = 1;
  composerInput.placeholder = 'Bir mesaj yazın';
  composerInput.setAttribute('aria-label', 'Mesaj yaz');

  const sendOrMicBtn = h('button', 'wp-send-btn', svgIcon('mic'));
  sendOrMicBtn.type = 'button';
  sendOrMicBtn.title = 'Sesli mesaj kaydet';
  sendOrMicBtn.setAttribute('aria-label', 'Sesli mesaj kaydet');

  const sendingPhotos = new Set<File>();
  let pastedPhoto: File | null = null;
  let photoUrl = '';
  const photoPreview = h('img');
  photoPreview.alt = 'Fotoğraf önizlemesi';
  const photoName = h('span');
  photoName.translate = false;
  const removePhoto = iconBtn('x', 'Fotoğrafı kaldır', () => {
    setPhoto(null);
    composerInput.focus();
  });
  const photoBar = h('div', 'wp-photo-draft', photoName, removePhoto);
  photoBar.hidden = true;

  function setPhoto(file: File | null) {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    pastedPhoto = file;
    photoUrl = file ? URL.createObjectURL(file) : '';
    photoBar.hidden = !file;
    if (file) {
      photoPreview.src = photoUrl;
      photoBar.replaceChildren(photoPreview, photoName, removePhoto);
    } else {
      photoPreview.removeAttribute('src');
      photoPreview.remove();
    }
    photoName.textContent = file ? file.name || 'Fotoğraf' : '';
    composerInput.placeholder = file ? 'Açıklama ekleyin' : 'Bir mesaj yazın';
    attachBtn.disabled = !!file;
    syncComposerButton();
  }

  function sendComposer() {
    if (pastedPhoto) void sendFilePayload(pastedPhoto, 'image');
    else if (composerInput.value.trim()) void sendTextMessage();
  }

  function syncComposerButton() {
    const hasText = !!pastedPhoto || composerInput.value.trim().length > 0;
    sendOrMicBtn.disabled = !hasText && sendingPhotos.size > 0;
    sendOrMicBtn.classList.toggle('is-ready', hasText);
    sendOrMicBtn.replaceChildren(svgIcon(hasText ? 'send' : 'mic'));
    sendOrMicBtn.title = hasText ? 'Gönder' : 'Sesli mesaj kaydet';
    sendOrMicBtn.setAttribute('aria-label', sendOrMicBtn.title);
  }

  function resizeInput() {
    composerInput.style.height = 'auto';
    composerInput.style.height = Math.min(composerInput.scrollHeight, 86) + 'px';
  }

  function saveCurrentDraft(chat = selectedChat) {
    if (!chat) return;
    if (composerInput.value.trim()) {
      unsentText.delete(chat);
      unsentText.set(chat, composerInput.value);
      while (unsentText.size > 100) {
        const oldest = unsentText.keys().next().value;
        if (oldest === undefined) break;
        unsentText.delete(oldest);
      }
    } else {
      unsentText.delete(chat);
    }
  }

  composerInput.addEventListener('input', () => {
    saveCurrentDraft();
    resizeInput();
    syncComposerButton();
  });

  composerInput.addEventListener('keydown', (ev) => {
    // isComposing: this Enter only picks a word in a Chinese/Japanese keyboard
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      sendComposer();
    }
  });

  function pastePhoto(ev: ClipboardEvent) {
    const items = ev.clipboardData?.items;
    if (!items || !selectedChat) return;
    for (const it of Array.from(items)) {
      if (it.type.startsWith('image/')) {
        const file = it.getAsFile();
        if (file) {
          ev.preventDefault();
          ev.stopPropagation();
          if (file.size > MAX_FILE_BYTES) return showToast('Dosya boyutu 16 MB sınırını aşıyor.', 'error');
          if (!/^image\/(png|jpeg|webp|gif|bmp)$/i.test(file.type)) return showToast('Bu dosya türü gönderilemiyor.', 'error');
          closePopovers();
          setPhoto(file);
          composerInput.focus();
          return;
        }
      }
    }
  }
  composerInput.addEventListener('paste', pastePhoto);
  /** A picture pasted right after opening a chat, before the box was clicked. Text boxes keep their own paste. */
  function onPaste(ev: ClipboardEvent) {
    if (ev.defaultPrevented || !opened || !selectedChat || composerWrap.hidden || !recBar.hidden || !modalBackdrop.hidden || !disconnectedEl.hidden) return;
    if (root.dataset.compact === '1' && root.dataset.view !== 'chat') return;
    const at = document.activeElement;
    if (at && at !== document.body && !root.contains(at)) return;
    if ([at, ev.target as Element | null].some((el) => el?.closest?.('input, textarea, select, [contenteditable]'))) return;
    pastePhoto(ev);
  }

  sendOrMicBtn.addEventListener('click', () => {
    if (!selectedChat) return;
    if (pastedPhoto || composerInput.value.trim()) sendComposer();
    else void startVoiceRecording();
  });

  const composerBar = h('div', 'wp-composer', attachBtn, emojiBtn, composerInput, sendOrMicBtn);

  // Voice recording bar
  const recTimeEl = h('span', 'wp-rec-time', '0:00');
  const recBarsEl = h('div', 'wp-rec-bars');
  for (let i = 0; i < 18; i++) recBarsEl.append(h('span'));
  const recCancelBtn = iconBtn('trash', 'Kaydı iptal et', () => stopVoiceRecording(true), 'wp-icon-btn wp-rec-cancel');
  const recSendBtn = h('button', 'wp-send-btn is-ready', svgIcon('check'));
  recSendBtn.type = 'button';
  recSendBtn.title = 'Sesli mesajı gönder';
  recSendBtn.addEventListener('click', () => stopVoiceRecording(false));
  const recBar = h('div', 'wp-rec-bar', recCancelBtn, h('span', 'wp-rec-dot'), recTimeEl, recBarsEl, recSendBtn);
  recBar.hidden = true;

  // ── Attachment Menu (Reference 1) ──
  const attachMenu = h('div', 'wp-popover wp-attach-menu wp-scroll');
  attachMenu.hidden = true;

  const attachItems: { label: string; icon: string; color: string; action: () => void }[] = [
    { label: 'Belge', icon: 'doc', color: 'c-doc', action: () => triggerFilePick('file', '*/*') },
    { label: 'Fotoğraflar ve Videolar', icon: 'photo', color: 'c-media', action: () => triggerFilePick('media', 'image/*,video/*') },
    { label: 'Kamera', icon: 'camera', color: 'c-cam', action: () => void openCameraModal() },
    { label: 'Ses', icon: 'audio', color: 'c-audio', action: () => triggerFilePick('audio', 'audio/*') },
    { label: 'Kişi', icon: 'contact', color: 'c-contact', action: () => openContactModal() },
    { label: 'Anket', icon: 'poll', color: 'c-poll', action: () => openPollModal() },
    { label: 'Yeni Çıkartma', icon: 'stickerPlus', color: 'c-sticker', action: () => openStickerModal() },
  ];

  for (const item of attachItems) {
    const btn = h('button', 'wp-attach-item', h('span', 'wp-attach-ico ' + item.color, svgIcon(item.icon)), h('span', '', item.label));
    btn.type = 'button';
    btn.addEventListener('click', () => {
      attachMenu.hidden = true;
      attachBtn.focus({ preventScroll: true }); // a window opened here gives the focus back to it
      item.action();
    });
    attachMenu.append(btn);
  }

  function triggerFilePick(kind: 'file' | 'media' | 'audio', accept: string) {
    pendingFileKind = kind;
    pendingFileChat = selectedChat;
    fileInput.value = '';
    fileInput.accept = accept;
    fileInput.click();
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file || !selectedChat) return;
    // a message card can switch the chat while the file window is open
    if (selectedChat !== pendingFileChat) return showToast('Sohbet değişti. Dosyayı yeniden seçin.', 'error');
    let kind: 'image' | 'video' | 'file' | 'audio' = 'file';
    if (pendingFileKind === 'audio') kind = 'audio';
    else if (pendingFileKind === 'media') kind = file.type.startsWith('video/') ? 'video' : 'image';
    void sendFilePayload(file, kind);
  });

  // ── Emoji & Sticker Picker (Reference 2) ──
  const pickerCats = h('div', 'wp-picker-cats');
  const pickerSearch = h('input', 'wp-picker-search');
  pickerSearch.type = 'text';
  pickerSearch.placeholder = 'Emoji ara';
  pickerSearch.addEventListener('input', () => {
    pickerQuery = pickerSearch.value.trim().toLowerCase();
    renderPickerBody();
  });

  const pickerBody = h('div', 'wp-picker-body wp-scroll');
  const tabEmojiBtn = h('button', 'wp-picker-tab is-active', svgIcon('smile'), 'Emoji');
  tabEmojiBtn.type = 'button';
  tabEmojiBtn.addEventListener('click', () => {
    pickerTab = 'emoji';
    pickerQuery = '';
    pickerSearch.value = '';
    renderPicker();
  });

  const tabStickerBtn = h('button', 'wp-picker-tab', svgIcon('sticker'), 'Çıkartma');
  tabStickerBtn.type = 'button';
  tabStickerBtn.addEventListener('click', () => {
    pickerTab = 'sticker';
    pickerQuery = '';
    pickerSearch.value = '';
    renderPicker();
  });

  const pickerEl = h('div', 'wp-popover wp-picker', pickerCats, pickerSearch, pickerBody, h('div', 'wp-picker-tabs', tabEmojiBtn, tabStickerBtn));
  pickerEl.hidden = true;
  pickerEl.addEventListener('click', (ev) => ev.stopPropagation());

  function renderPicker() {
    tabEmojiBtn.classList.toggle('is-active', pickerTab === 'emoji');
    tabStickerBtn.classList.toggle('is-active', pickerTab === 'sticker');
    pickerCats.hidden = pickerTab !== 'emoji';
    pickerSearch.hidden = pickerTab !== 'emoji';
    pickerSearch.placeholder = 'Emoji ara';

    if (pickerTab === 'emoji') {
      pickerCats.replaceChildren();
      const cats = [
        ...(prefs.recentEmojis.length ? [{ id: 'recent', icon: '🕒', label: 'Son' }] : []),
        ...EMOJI_GROUPS.map((g) => ({ id: g.id, icon: g.icon, label: g.label })),
      ];
      if (!cats.some((c) => c.id === emojiCat)) emojiCat = cats[0].id;
      for (const c of cats) {
        const b = h('button', 'wp-picker-cat' + (emojiCat === c.id ? ' is-active' : ''), c.icon);
        b.type = 'button';
        b.title = c.label;
        b.addEventListener('click', () => {
          emojiCat = c.id;
          renderPicker();
        });
        pickerCats.append(b);
      }
    }
    renderPickerBody();
  }

  function insertEmoji(emoji: string) {
    const start = composerInput.selectionStart ?? composerInput.value.length;
    const end = composerInput.selectionEnd ?? composerInput.value.length;
    composerInput.value = composerInput.value.slice(0, start) + emoji + composerInput.value.slice(end);
    const pos = start + emoji.length;
    composerInput.setSelectionRange(pos, pos);
    composerInput.focus();
    saveCurrentDraft();
    resizeInput();
    syncComposerButton();
    prefs.recentEmojis = [emoji, ...prefs.recentEmojis.filter((x) => x !== emoji)].slice(0, 24);
    savePrefs(prefs);
  }

  function renderPickerBody() {
    stickerScroll?.disconnect();
    pickerBody.replaceChildren();
    if (pickerTab === 'emoji') {
      const grid = h('div', 'wp-emoji-grid');
      let list: string[] = [];
      if (pickerQuery) {
        for (const g of EMOJI_GROUPS) {
          for (const it of g.items) if (it.k.includes(pickerQuery) || it.e === pickerQuery) list.push(it.e);
        }
      } else if (emojiCat === 'recent') {
        list = prefs.recentEmojis;
      } else {
        list = (EMOJI_GROUPS.find((g) => g.id === emojiCat) || EMOJI_GROUPS[0]).items.map((x) => x.e);
      }
      if (!list.length) {
        pickerBody.append(h('div', 'wp-empty-list', 'Emoji bulunamadı.'));
        return;
      }
      for (const emoji of list) {
        const b = h('button', 'wp-emoji-btn', emoji);
        b.type = 'button';
        b.addEventListener('click', () => insertEmoji(emoji));
        grid.append(b);
      }
      pickerBody.append(grid);
      return;
    }

    // Sticker tab
    const grid = h('div', 'wp-sticker-grid');
    const createTile = h('button', 'wp-sticker-tile', svgIcon('plus'), h('span', '', 'Oluştur'));
    createTile.type = 'button';
    createTile.addEventListener('click', () => {
      pickerEl.hidden = true;
      openStickerModal();
    });
    grid.append(createTile);

    const seen = new Set<string>();
    function addSticker(dataUrl: string) {
      const safe = safeImageSrc(dataUrl);
      if (!safe || seen.has(safe)) return;
      seen.add(safe);
      const img = h('img');
      img.src = safe;
      img.alt = 'Çıkartma';
      const tile = h('button', 'wp-sticker-tile', img);
      tile.type = 'button';
      tile.title = 'Çıkartma gönder';
      tile.addEventListener('click', () => {
        pickerEl.hidden = true;
        void sendStickerDataUrl(safe);
      });
      grid.append(tile);
    }
    prefs.stickers.forEach(addSticker);
    const status = h('span');
    status.setAttribute('role', 'status');
    const more = h('button', 'wp-picker-tab');
    more.type = 'button';
    const footer = h('div', 'wp-sticker-status', status, more);
    const sentinel = h('div');
    sentinel.style.height = '1px';
    pickerBody.append(footer, grid, sentinel);
    pickerBody.scrollTop = 0;
    let offset = 0;
    let failed = 0;
    async function loadPage() {
      if (more.disabled || pickerEl.hidden || !pickerBody.contains(grid)) return;
      stickerScroll?.disconnect();
      more.disabled = true;
      more.hidden = true;
      status.textContent = 'Sohbet geçmişi yükleniyor…';
      try {
        const page = await callBackend('stickers', { offset });
        if (!opened || !pickerBody.contains(grid) || pickerEl.hidden) return;
        page.images.forEach(addSticker);
        offset = page.next;
        failed += page.failed;
        status.textContent = page.total ? 'Geçmiş ' + offset + ' / ' + page.total + (failed ? ' · ' + failed + ' yüklenemedi' : '') : 'Geçmişte çıkartma bulunamadı.';
        more.hidden = offset >= page.total && !failed;
        more.textContent = offset < page.total ? 'Daha fazla' : 'Tekrar dene';
        if (offset >= page.total) { offset = 0; failed = 0; }
        else if (page.images.length && typeof IntersectionObserver !== 'undefined' && grid.scrollHeight > pickerBody.clientHeight) {
          stickerScroll = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) void loadPage();
          }, { root: pickerBody });
          stickerScroll.observe(sentinel);
        }
      } catch {
        status.textContent = 'Geçmiş yüklenemedi.';
        more.hidden = false;
        more.textContent = 'Tekrar dene';
      } finally {
        more.disabled = false;
      }
    }
    more.addEventListener('click', () => void loadPage());
    void loadPage();
  }

  type ReplyTarget = { msg: MessageItem; source: string };
  let reply: ReplyTarget | undefined;
  const replyBar = h('div', 'wp-reply-bar');
  replyBar.hidden = true;
  const selection = new Set<string>();
  let selectionMode = false;
  const selectionBar = h('div', 'wp-selection');
  selectionBar.hidden = true;
  const composerWrap = h('div', 'wp-composer-wrap', replyBar, photoBar, composerBar, recBar);
  composerWrap.hidden = true;

  // Its own layer under the messages, so redrawing the conversation never touches it
  const outboxEl = h('div', 'wp-outbox wp-scroll');
  outboxEl.hidden = true;

  const mainPane = h('section', 'wp-main', chatHead, inChatSearchBar, placeholderEl, messagesEl, outboxEl, attachMenu, pickerEl, composerWrap, selectionBar);

  // ── Context Menu (Reference 3) ──
  const ctxMenu = h('div', 'wp-ctx wp-scroll');
  ctxMenu.hidden = true;
  ctxMenu.addEventListener('click', (ev) => ev.stopPropagation());
  ctxMenu.addEventListener('keydown', (ev) => {
    const at = ev.target as HTMLElement;
    const step = ({ ArrowDown: 1, ArrowUp: -1, ArrowRight: 1, ArrowLeft: -1, Home: 0, End: 0 } as Record<string, number>)[ev.key];
    if (step === undefined || at.tagName !== 'BUTTON') return;
    const emoji = Boolean(at.closest('.wp-react-quick, .wp-emoji-grid'));
    const vertical = ev.key === 'ArrowDown' || ev.key === 'ArrowUp';
    if (step && !vertical && !emoji) return;
    ev.preventDefault();
    const all = Array.from(ctxMenu.querySelectorAll('button')).filter((b) => !b.closest('[hidden]'));
    const i = all.indexOf(at as HTMLButtonElement);
    let next = i + step;
    if (!step) next = ev.key === 'Home' ? 0 : all.length - 1;
    else if (vertical && at.closest('.wp-emoji-grid')) next = Math.min(Math.max(i + step * 7, 0), all.length - 1);
    else if (ev.key === 'ArrowDown' && emoji) next = 7; // from the quick reactions to the first action
    all[(next + all.length) % all.length]?.focus();
  });
  // A menu or dialog takes the focus and gives it back, so the keyboard never ends up on a hidden button.
  let focusBack: HTMLElement | null = null;
  let modalEscape: (() => boolean) | undefined;
  function rememberFocus() {
    const at = document.activeElement as HTMLElement | null;
    if (at && at !== document.body && root.contains(at)) focusBack = at;
    else focusBack = null;
  }
  function returnFocus(from: HTMLElement) {
    const at = document.activeElement;
    if (!opened || !at || (at !== document.body && !from.contains(at))) return;
    const back = focusBack?.isConnected ? focusBack : composerInput;
    focusBack = null;
    back.focus({ preventScroll: true });
  }
  function focusMenu() {
    if (!document.activeElement) return;
    (ctxMenu.querySelector<HTMLElement>('.wp-ctx-item') || ctxMenu.querySelector('button'))?.focus({ preventScroll: true });
  }
  // Keeps the whole menu inside the panel, also after one of its submenus made it taller.
  let ctxAt = { x: 0, y: 0 };
  function placeContextMenu() {
    if (ctxMenu.hidden) return;
    const rect = root.getBoundingClientRect();
    const zoom = rect.width / root.offsetWidth || 1; // the small island is drawn with CSS zoom
    const x = Math.min((ctxAt.x - rect.left) / zoom, root.clientWidth - ctxMenu.offsetWidth - 8);
    const y = Math.min((ctxAt.y - rect.top) / zoom, root.clientHeight - ctxMenu.offsetHeight - 8);
    ctxMenu.style.left = `${Math.max(8, x)}px`;
    ctxMenu.style.top = `${Math.max(8, y)}px`;
  }
  function openContextMenu(chat: ChatItem, clientX: number, clientY: number) {
    closePopovers();
    rememberFocus();
    ctxMenu.replaceChildren();

    const addItem = (iconName: string, label: string, onClick: () => void, opts?: { danger?: boolean; arrow?: boolean }) => {
      const btn = h(
        'button',
        'wp-ctx-item' + (opts?.danger ? ' is-danger' : ''),
        h('span', 'wp-ctx-left', svgIcon(iconName), h('span', '', label)),
        opts?.arrow ? svgIcon('chevronRight') : null,
      );
      btn.type = 'button';
      btn.addEventListener('click', onClick);
      ctxMenu.append(btn);
      return btn;
    };

    const runAction = async (op: string, duration?: string) => {
      closePopovers();
      try {
        const payload: Record<string, any> = { chat: chat.chat, op };
        if (duration !== undefined) payload.duration = duration;
        const res = await callBackend('chatAction', payload);
        if (res && res.cancelled) return;
        await refreshList(true);
        if (selectedChat === chat.chat && (op === 'clear' || op === 'delete')) {
          if (op === 'delete') {
            if (pastedPhoto) setPhoto(null);
            chatEpoch++;
            convReq++;
            endSelection();
            setReply();
            clearInChatSearch(false);
            window.clearTimeout(receiptTimer);
            receiptTimer = 0;
            stopVoiceRecording(true);
            stopActiveAudio();
            audioObserver?.disconnect();
            releasePhotos();
            closeModal();
            unsentText.delete(chat.chat);
            composerInput.value = '';
            resizeInput();
            syncComposerButton();
            selectedChat = null;
            activePreview = null;
            activeMessages = [];
            renderedItems = [];
            messagesEl.replaceChildren();
            renderConversationShell();
          } else {
            await loadConversation(chat.chat, true);
          }
        }
      } catch (err: any) {
        showToast(err?.message || 'İşlem başarısız oldu.', 'error');
      }
    };

    // 1. Archive / Unarchive
    addItem('archive', chat.archived ? 'Arşivden çıkar' : 'Sohbeti arşivle', () => void runAction(chat.archived ? 'unarchive' : 'archive'));

    // 2. Mute / Unmute with duration submenu
    const muteSub = h('div', 'wp-ctx-sub');
    muteSub.hidden = true;
    const muteDurations: { label: string; val: '8h' | '1w' | 'always' }[] = [
      { label: '8 saat', val: '8h' },
      { label: '1 hafta', val: '1w' },
      { label: 'Her zaman', val: 'always' },
    ];
    for (const d of muteDurations) {
      const sb = h('button', 'wp-ctx-sub-btn', d.label);
      sb.type = 'button';
      sb.addEventListener('click', () => void runAction('mute', d.val));
      muteSub.append(sb);
    }

    if (chat.muted) {
      addItem('bell', 'Bildirimleri aç', () => void runAction('unmute'));
    } else {
      addItem('mute', 'Bildirimleri sessize al', () => {
        muteSub.hidden = !muteSub.hidden;
        listSub.hidden = true;
        placeContextMenu();
      }, { arrow: true });
      ctxMenu.append(muteSub);
    }

    // 3. Pin / Unpin
    addItem('pin', chat.pinned ? 'Sabitlemeyi kaldır' : 'Sohbeti sabitle', () => void runAction(chat.pinned ? 'unpin' : 'pin'));

    // 4. Unread / Read
    const isUnread = (chat.unread || 0) > 0;
    addItem('unread', isUnread ? 'Okundu olarak işaretle' : 'Okunmadı olarak işaretle', () => void runAction(isUnread ? 'read' : 'unread'));

    // 5. Favorites (local)
    const isFav = prefs.favorites.includes(chat.chat);
    addItem('heart', isFav ? "Favoriler'den çıkar" : "Favoriler'e ekle", () => {
      if (isFav) prefs.favorites = prefs.favorites.filter((x) => x !== chat.chat);
      else prefs.favorites = [...prefs.favorites, chat.chat];
      savePrefs(prefs);
      closePopovers();
      renderChatList();
    });

    // 6. Add to list (local)
    const listSub = h('div', 'wp-ctx-sub');
    listSub.hidden = true;

    function rebuildListSub() {
      listSub.replaceChildren();
      for (const l of prefs.lists) {
        const has = l.chats.includes(chat.chat);
        const sb = h('button', 'wp-ctx-sub-btn' + (has ? ' is-checked' : ''), h('span', '', l.name), has ? h('span', '', '✓') : null);
        sb.type = 'button';
        sb.addEventListener('click', () => {
          l.chats = has ? l.chats.filter((x) => x !== chat.chat) : [...l.chats, chat.chat];
          savePrefs(prefs);
          rebuildListSub();
          renderChatList();
        });
        listSub.append(sb);
      }
      const newInput = h('input');
      newInput.type = 'text';
      newInput.placeholder = 'Yeni liste adı...';
      const addBtn = h('button', 'wp-btn wp-btn-primary', '+');
      addBtn.type = 'button';
      addBtn.style.height = '24px';
      addBtn.style.padding = '0 8px';
      const createList = () => {
        const name = newInput.value.trim().slice(0, 24);
        if (!name) return;
        prefs.lists.push({ id: String(Date.now()), name, chats: [chat.chat] });
        savePrefs(prefs);
        renderChips();
        rebuildListSub();
        renderChatList();
      };
      addBtn.addEventListener('click', createList);
      newInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.isComposing) createList();
      });
      listSub.append(h('div', 'wp-ctx-newlist', newInput, addBtn));
      placeContextMenu();
    }
    rebuildListSub();

    addItem('list', 'Listeye ekle', () => {
      listSub.hidden = !listSub.hidden;
      muteSub.hidden = true;
      placeContextMenu();
    }, { arrow: true });
    ctxMenu.append(listSub);

    ctxMenu.append(h('div', 'wp-ctx-sep'));

    // Block & Delete (confirmation handled in main; 'clear' is not supported by GOWA)
    addItem('block', 'Engelle', () => void runAction('block'), { danger: true });
    addItem('trash', 'Sohbeti sil', () => void runAction('delete'), { danger: true });

    ctxMenu.hidden = false;
    ctxAt = { x: clientX, y: clientY };
    placeContextMenu();
    focusMenu();
  }

  // ── Modal Layer (Camera, Sticker Maker, Poll, Contact, Lightbox) ──
  const modalBackdrop = h('div', 'wp-modal-backdrop');
  modalBackdrop.hidden = true;
  modalBackdrop.tabIndex = -1;
  modalBackdrop.addEventListener('click', (ev) => {
    if (ev.target === modalBackdrop) closeModal();
  });

  function stopCamera() {
    camSession++;
    if (cameraStream) {
      for (const t of cameraStream.getTracks()) t.stop();
      cameraStream = null;
    }
    camHold = false;
    syncMediaShelfHold();
  }

  let stopVideo: (() => void) | undefined;
  function closeModal() {
    stopVideo?.();
    stopVideo = undefined;
    const wasOpen = !modalBackdrop.hidden;
    stopCamera();
    modalEscape = undefined;
    if (wasOpen) returnFocus(modalBackdrop);
    modalBackdrop.hidden = true;
    modalBackdrop.replaceChildren();
  }

  /** The form steps aside while its message is on the way; a failure brings it back filled in. */
  function parkModal(chat: string): (ok: boolean) => void {
    const form = modalBackdrop.firstChild;
    modalBackdrop.hidden = true;
    return (ok) => {
      const ours = modalBackdrop.firstChild === form;
      if (ok) {
        if (ours) closeModal();
      } else if (form && opened && selectedChat === chat && modalBackdrop.hidden) {
        if (!ours) modalBackdrop.replaceChildren(form);
        modalBackdrop.hidden = false;
      }
    };
  }

  async function attachmentMenu(chat: string, id: string, photo = true) {
    try { await callBackend('saveMenu', { chat, id, photo }); }
    catch (err: any) { showToast(err?.message || 'Ek kaydedilemedi.', 'error'); }
  }

  function playVideo(stage: HTMLElement, chat: string, id: string) {
    stopVideo?.();
    stopActiveAudio();
    const video = h('video', 'wp-video-player');
    video.controls = true;
    video.playsInline = true;
    video.disablePictureInPicture = true;
    video.setAttribute('aria-label', 'Video');
    const status = h('span', 'wp-video-status', 'Video yükleniyor…');
    stage.replaceChildren(status);
    let url = '';
    const stop = () => {
      if (stopVideo !== stop) return;
      stopVideo = undefined;
      if (url) {
        video.pause();
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(url);
      }
    };
    stopVideo = stop;
    const failed = () => {
      if (stopVideo !== stop) return;
      stop();
      status.textContent = 'Video oynatılamadı. Sağ tıklayıp farklı kaydedebilirsiniz.';
      stage.replaceChildren(status);
    };
    video.addEventListener('error', failed, { once: true });
    // it plays, so a still that could not be loaded before can come now
    video.addEventListener('loadeddata', () => {
      if (chat !== selectedChat || !photoSlots.get(id)?.video || photoBusy.has(id)) return;
      photoFailed.delete(id);
      void loadPhoto(id, false);
    }, { once: true });
    void callBackend('playVideo', { chat, id }).then(({ bytes, type }) => {
      if (stopVideo !== stop || !stage.isConnected) return;
      if (!bytes?.length || !type?.startsWith('video/')) return failed();
      url = URL.createObjectURL(new Blob([bytes], { type }));
      video.src = url;
      stage.replaceChildren(video);
      void video.play().catch(err => { if (err.name !== 'NotAllowedError') failed(); });
    }).catch(failed);
    return stop;
  }

  function openVideo(chat: string, id: string) {
    const stage = h('div', 'wp-video-stage');
    stage.addEventListener('contextmenu', ev => {
      ev.preventDefault();
      void attachmentMenu(chat, id, false);
    });
    rememberFocus();
    const close = iconBtn('x', 'Kapat', closeModal);
    modalBackdrop.replaceChildren(h('div', 'wp-modal wp-video-modal',
      h('div', 'wp-modal-head', h('span', '', 'Video'), close), stage));
    modalBackdrop.hidden = false;
    close.focus({ preventScroll: true });
    playVideo(stage, chat, id);
  }

  function openLightbox(src: string, messageId?: string) {
    const safe = safeImageSrc(src);
    if (!safe) return;
    const img = h('img', 'wp-lightbox-img');
    img.src = safe;
    img.alt = 'Görsel önizleme';
    const chat = selectedChat;
    if (messageId && chat) img.addEventListener('contextmenu', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      void attachmentMenu(chat, messageId);
    });
    rememberFocus();
    modalBackdrop.replaceChildren(img);
    modalBackdrop.hidden = false;
    modalBackdrop.focus({ preventScroll: true });
  }

  async function openCameraModal() {
    if (!opened || !selectedChat) return;
    const chatTarget = selectedChat;
    stopCamera();
    const session = ++camSession;
    camHold = true;
    syncMediaShelfHold();
    const video = h('video');
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;

    const canvas = h('canvas');
    canvas.hidden = true;

    const captionInput = h('input');
    captionInput.type = 'text';
    captionInput.placeholder = 'Açıklama (isteğe bağlı)';
    captionInput.maxLength = 1000;

    let capturedBytes: Uint8Array | null = null;
    const snapBtn = h('button', 'wp-btn wp-btn-primary', 'Çek');
    snapBtn.type = 'button';
    const retakeBtn = h('button', 'wp-btn wp-btn-ghost', 'Tekrar');
    retakeBtn.type = 'button';
    retakeBtn.hidden = true;
    const sendBtn = h('button', 'wp-btn wp-btn-primary', 'Gönder');
    sendBtn.type = 'button';
    sendBtn.hidden = true;

    const stage = h('div', 'wp-cam-stage', video, canvas);
    const body = h('div', 'wp-modal-body', stage, h('div', 'wp-field', captionInput));
    const head = h('div', 'wp-modal-head', h('span', '', 'Kamera'), iconBtn('x', 'Kapat', closeModal));
    const foot = h('div', 'wp-modal-foot', retakeBtn, snapBtn, sendBtn);
    const form = h('div', 'wp-modal', head, body, foot);
    rememberFocus();
    modalBackdrop.replaceChildren(form);
    modalBackdrop.hidden = false;
    modalBackdrop.focus({ preventScroll: true });

    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kamera erişimi desteklenmiyor.');
      await api.whatsappDevice('video');
      if (!opened || modalBackdrop.hidden || selectedChat !== chatTarget || camSession !== session) {
        if (camSession === session) stopCamera();
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      if (!opened || modalBackdrop.hidden || selectedChat !== chatTarget || camSession !== session) {
        stream.getTracks().forEach((t) => t.stop());
        if (camSession === session) stopCamera();
        return;
      }
      cameraStream = stream;
      video.srcObject = cameraStream;
    } catch (err: any) {
      if (camSession !== session) return;
      closeModal();
      showToast(err?.message || 'Kamera açılamadı.', 'error');
      return;
    }

    snapBtn.addEventListener('click', () => {
      const w = video.videoWidth || 640;
      const hgt = video.videoHeight || 480;
      canvas.width = w;
      canvas.height = hgt;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, w, hgt);
      canvas.toBlob(
        async (blob) => {
          if (!blob) return;
          if (blob.size > MAX_FILE_BYTES) {
            showToast('Fotoğraf 16 MB sınırını aşıyor.', 'error');
            return;
          }
          capturedBytes = new Uint8Array(await blob.arrayBuffer());
          video.hidden = true;
          canvas.hidden = false;
          snapBtn.hidden = true;
          retakeBtn.hidden = false;
          sendBtn.hidden = false;
        },
        'image/jpeg',
        0.9,
      );
    });

    retakeBtn.addEventListener('click', () => {
      capturedBytes = null;
      canvas.hidden = true;
      video.hidden = false;
      snapBtn.hidden = false;
      retakeBtn.hidden = true;
      sendBtn.hidden = true;
    });

    sendBtn.addEventListener('click', async () => {
      if (!capturedBytes || !opened || selectedChat !== chatTarget) return;
      const bytes = capturedBytes;
      const caption = captionInput.value.trim();
      const settle = parkModal(chatTarget);
      sendBtn.disabled = true;
      await deliver({
        chat: chatTarget,
        kind: 'image',
        text: caption,
        send: () =>
          callBackend('media', {
            chat: chatTarget,
            kind: 'image',
            bytes,
            mime: 'image/jpeg',
            filename: `kamera-${Date.now()}.jpg`,
            caption,
          }),
        sentToast: 'Fotoğraf gönderildi.',
        failToast: 'Fotoğraf gönderilemedi.',
        settled: (ok) => {
          sendBtn.disabled = false;
          settle(ok);
          // another window took the form's place: nothing is left to close this camera
          if (camSession === session && modalBackdrop.firstChild !== form) stopCamera();
        },
      });
    });
  }

  function openStickerModal() {
    if (!selectedChat) return;
    const canvas = h('canvas', 'wp-sticker-canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let strokeColor = '#25d366';
    let drawing = false;
    let lastX = 0;
    let lastY = 0;

    const getPos = (ev: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: ((ev.clientX - r.left) / r.width) * canvas.width,
        y: ((ev.clientY - r.top) / r.height) * canvas.height,
      };
    };

    canvas.addEventListener('pointerdown', (ev) => {
      drawing = true;
      canvas.setPointerCapture(ev.pointerId);
      const p = getPos(ev);
      lastX = p.x;
      lastY = p.y;
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (!drawing) return;
      const p = getPos(ev);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(lastX, lastY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      lastX = p.x;
      lastY = p.y;
    });
    const endDraw = () => {
      drawing = false;
    };
    canvas.addEventListener('pointerup', endDraw);
    canvas.addEventListener('pointercancel', endDraw);

    const imgPick = h('input');
    imgPick.type = 'file';
    imgPick.accept = 'image/*';
    imgPick.hidden = true;
    imgPick.addEventListener('change', () => {
      const file = imgPick.files?.[0];
      if (!file) return;
      if (file.size > MAX_FILE_BYTES) {
        showToast('Görsel 16 MB sınırını aşıyor.', 'error');
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, 512, 512);
        const scale = Math.min(512 / img.width, 512 / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, (512 - dw) / 2, (512 - dh) / 2, dw, dh);
        URL.revokeObjectURL(url);
      };
      img.onerror = () => URL.revokeObjectURL(url);
      img.src = url;
    });

    const pickBtn = h('button', 'wp-btn wp-btn-ghost', 'Görsel Seç');
    pickBtn.type = 'button';
    pickBtn.addEventListener('click', () => imgPick.click());

    const clearBtn = h('button', 'wp-btn wp-btn-ghost', 'Temizle');
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', () => ctx.clearRect(0, 0, 512, 512));

    const swatches = h('div', 'wp-swatches');
    for (const color of ['#25d366', '#ffffff', '#ff4d6d', '#ffd166', '#38bdf8', '#111111']) {
      const sw = h('button', 'wp-swatch' + (color === strokeColor ? ' is-active' : ''));
      sw.type = 'button';
      sw.style.background = color;
      sw.addEventListener('click', () => {
        strokeColor = color;
        for (const el of Array.from(swatches.children)) el.classList.remove('is-active');
        sw.classList.add('is-active');
      });
      swatches.append(sw);
    }

    const textInput = h('input');
    textInput.type = 'text';
    textInput.placeholder = 'Üzerine yazı ekle (Enter)';
    textInput.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      const txt = textInput.value.trim();
      if (!txt) return;
      ctx.font = 'bold 54px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#000000';
      ctx.fillStyle = strokeColor;
      ctx.strokeText(txt, 256, 456, 480);
      ctx.fillText(txt, 256, 456, 480);
      textInput.value = '';
    });

    const sendBtn = h('button', 'wp-btn wp-btn-primary', 'Çıkartma Gönder');
    sendBtn.type = 'button';
    sendBtn.addEventListener('click', async () => {
      if (!selectedChat) return;
      sendBtn.disabled = true;
      try {
        const dataUrl = canvas.toDataURL('image/webp', 0.9);
        rememberSticker(dataUrl);
        const settle = parkModal(selectedChat);
        await sendStickerDataUrl(dataUrl, (ok) => {
          sendBtn.disabled = false;
          settle(ok);
        });
      } catch (err: any) {
        sendBtn.disabled = false;
        modalBackdrop.hidden = false;
        showToast(err?.message || 'Çıkartma gönderilemedi.', 'error');
      }
    });

    const head = h('div', 'wp-modal-head', h('span', '', 'Yeni Çıkartma'), iconBtn('x', 'Kapat', closeModal));
    const tools = h('div', 'wp-sticker-tools', swatches, h('div', 'wp-side-actions', pickBtn, clearBtn));
    const body = h('div', 'wp-modal-body', imgPick, canvas, tools, h('div', 'wp-field', textInput));
    const foot = h('div', 'wp-modal-foot', h('button', 'wp-btn wp-btn-ghost', 'İptal'), sendBtn);
    (foot.firstChild as HTMLButtonElement).type = 'button';
    (foot.firstChild as HTMLButtonElement).addEventListener('click', closeModal);

    rememberFocus();
    modalBackdrop.replaceChildren(h('div', 'wp-modal', head, body, foot));
    modalBackdrop.hidden = false;
    modalBackdrop.focus({ preventScroll: true });
  }

  function openContactModal() {
    if (!selectedChat) return;
    const nameInput = h('input');
    nameInput.type = 'text';
    nameInput.placeholder = 'Ad Soyad';
    const phoneInput = h('input');
    phoneInput.type = 'tel';
    phoneInput.placeholder = '+90 5xx xxx xx xx';

    const sendBtn = h('button', 'wp-btn wp-btn-primary', 'Gönder');
    sendBtn.type = 'button';
    sendBtn.addEventListener('click', async () => {
      const name = nameInput.value.trim();
      const phone = phoneInput.value.trim();
      if (!name || !phone) {
        showToast('Ad ve telefon numarası gerekli.', 'error');
        return;
      }
      const chat = selectedChat;
      if (!chat) return;
      const settle = parkModal(chat);
      sendBtn.disabled = true;
      await deliver({
        chat,
        kind: 'contact',
        text: name,
        send: () => callBackend('contact', { chat, name, phone }),
        sentToast: 'Kişi gönderildi.',
        failToast: 'Kişi gönderilemedi.',
        settled: (ok) => {
          sendBtn.disabled = false;
          settle(ok);
        },
      });
    });

    const cancelBtn = h('button', 'wp-btn wp-btn-ghost', 'İptal');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeModal);

    const head = h('div', 'wp-modal-head', h('span', '', 'Kişi Gönder'), iconBtn('x', 'Kapat', closeModal));
    const body = h(
      'div',
      'wp-modal-body',
      h('div', 'wp-field', h('label', '', 'Ad'), nameInput),
      h('div', 'wp-field', h('label', '', 'Telefon'), phoneInput),
    );
    const foot = h('div', 'wp-modal-foot', cancelBtn, sendBtn);
    rememberFocus();
    modalBackdrop.replaceChildren(h('div', 'wp-modal', head, body, foot));
    modalBackdrop.hidden = false;
    nameInput.focus();
  }

  function openPollModal() {
    if (!selectedChat) return;
    const qInput = h('input');
    qInput.type = 'text';
    qInput.placeholder = 'Soru sorun...';

    const optsWrap = h('div', 'wp-field');
    const optInputs: HTMLInputElement[] = [];

    const addOptionRow = (placeholder: string) => {
      if (optInputs.length >= 12) return;
      const inp = h('input');
      inp.type = 'text';
      inp.placeholder = placeholder;
      optInputs.push(inp);
      const row = h('div', 'wp-poll-opt-row', inp);
      if (optInputs.length > 2) {
        row.append(
          iconBtn('x', 'Seçeneği kaldır', () => {
            const idx = optInputs.indexOf(inp);
            if (idx >= 0) optInputs.splice(idx, 1);
            row.remove();
          }),
        );
      }
      optsWrap.append(row);
    };

    optsWrap.append(h('label', '', 'Seçenekler'));
    addOptionRow('Seçenek 1');
    addOptionRow('Seçenek 2');

    const addMoreBtn = h('button', 'wp-btn wp-btn-ghost', '+ Seçenek ekle');
    addMoreBtn.type = 'button';
    addMoreBtn.addEventListener('click', () => addOptionRow(`Seçenek ${optInputs.length + 1}`));

    const sendBtn = h('button', 'wp-btn wp-btn-primary', 'Anketi Gönder');
    sendBtn.type = 'button';
    sendBtn.addEventListener('click', async () => {
      const question = qInput.value.trim();
      const options = Array.from(new Set(optInputs.map((i) => i.value.trim()).filter(Boolean)));
      if (!question || options.length < 2) {
        showToast('Soru ve en az 2 benzersiz seçenek girin.', 'error');
        return;
      }
      const chat = selectedChat;
      if (!chat) return;
      const settle = parkModal(chat);
      sendBtn.disabled = true;
      await deliver({
        chat,
        kind: 'poll',
        text: question,
        send: () => callBackend('poll', { chat, question, options }),
        sentToast: 'Anket gönderildi.',
        failToast: 'Anket gönderilemedi.',
        settled: (ok) => {
          sendBtn.disabled = false;
          settle(ok);
        },
      });
    });

    const cancelBtn = h('button', 'wp-btn wp-btn-ghost', 'İptal');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeModal);

    const head = h('div', 'wp-modal-head', h('span', '', 'Anket Oluştur'), iconBtn('x', 'Kapat', closeModal));
    const body = h('div', 'wp-modal-body', h('div', 'wp-field', h('label', '', 'Soru'), qInput), optsWrap, addMoreBtn);
    const foot = h('div', 'wp-modal-foot', cancelBtn, sendBtn);
    rememberFocus();
    modalBackdrop.replaceChildren(h('div', 'wp-modal', head, body, foot));
    modalBackdrop.hidden = false;
    qInput.focus();
  }

  // ── Disconnected Overlay (No QR!) ──
  const discSettingsBtn = h('button', 'wp-btn wp-btn-primary', 'Ayarlara Git');
  discSettingsBtn.type = 'button';
  discSettingsBtn.addEventListener('click', () => controls.settings());

  const discRetryBtn = h('button', 'wp-btn wp-btn-ghost', 'Yeniden Dene');
  discRetryBtn.type = 'button';
  discRetryBtn.addEventListener('click', () => void refreshAll(true));

  const discBackBtn = h('button', 'wp-btn wp-btn-ghost', 'Geri');
  discBackBtn.type = 'button';
  discBackBtn.addEventListener('click', () => controls.back());

  const disconnectedEl = h(
    'div',
    'wp-disconnected',
    h('div', 'wp-placeholder-icon', svgIcon('whatsapp')),
    h('h3', '', 'WhatsApp oturumu bağlı değil'),
    h('p', '', 'Bu panel mevcut Charles WhatsApp oturumunu kullanır. QR kod ile bağlanmak için ayarlara gidin.'),
    h('div', 'wp-disconnected-actions', discBackBtn, discRetryBtn, discSettingsBtn),
  );
  disconnectedEl.hidden = true;

  // ── Audio Playback ──
  function stopActiveAudio() {
    audioRequest++;
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.src = '';
      activeAudio = null;
    }
    if (activeAudioBtn) {
      activeAudioBtn.replaceChildren(svgIcon('play'));
      activeAudioBtn.title = 'Dinle';
      activeAudioBtn = null;
    }
  }

  function isGroupChat(): boolean {
    return Boolean(activePreview?.group || selectedChat?.endsWith('@g.us'));
  }

  function applyVoiceMicState(micEl: HTMLElement, mine: boolean | undefined, status: unknown, isGroup = false) {
    const played = Boolean(mine) && normalizeStatus(status) === 'played';
    const label = played ? (isGroup ? 'Herkes dinledi' : 'Sesli mesaj dinlendi') : 'Sesli mesaj';
    micEl.classList.toggle('is-played', played);
    micEl.dataset.played = played ? '1' : '0';
    micEl.title = label;
    micEl.setAttribute('aria-label', label);
    micEl.setAttribute('role', 'img');
  }

  function buildAudioPlayer(chatId: string, msg: MessageItem): { el: HTMLElement; micEl: HTMLElement } {
    const playBtn = h('button', 'wp-audio-play', svgIcon('play'));
    playBtn.type = 'button';
    playBtn.title = 'Dinle';

    const micEl = h('span', 'wp-audio-mic', svgIcon('mic'));
    applyVoiceMicState(micEl, msg.mine, msg.status, isGroupChat());

    const range = h('input', 'wp-audio-range');
    range.type = 'range';
    range.min = '0';
    range.max = '100';
    range.value = '0';

    range.step = '0.1';
    range.setAttribute('aria-label', 'Sesli mesajda ilerle');
    const clock = h('span', 'wp-audio-time', '0:00');
    const bars = h('div', 'wp-wave-bars');
    const wave = h('div', 'wp-wave', bars, range);
    const key = chatId + ':' + msg.id;
    const author = msg.mine ? { chat: 'me', name: 'Siz' } :
      isGroupChat() ? { chat: msg.name || chatId, name: messageSenderLabel(msg, 'Kişi') } : activePreview || { chat: chatId };
    const avatar = makeAvatar(author);
    if (msg.mine) avatar.replaceChildren(svgIcon('contact'));
    const face = h('div', 'wp-voice-face', avatar, micEl);
    const el = h('div', 'wp-audio-box', playBtn, h('div', 'wp-audio-track', wave, clock), face);
    function markListened() {
      applyVoiceMicState(micEl, true, 'played');
      micEl.title = 'Dinlediniz';
      micEl.setAttribute('aria-label', micEl.title);
    }
    if (!msg.mine && listened.has(key)) markListened();
    let audioEl: HTMLAudioElement | null = null;
    let source: Promise<string> | undefined;
    let decodedOnce = false;
    let duration = 0;
    let seek = 0;
    let told = false;
    function progress(percent: number) {
      range.value = String(percent);
      wave.style.setProperty('--progress', percent + '%');
    }
    async function prepareVoice() {
      const src = audioCache.get(key) || safeAudioSrc(msg.media) || await callBackend('audio', { chat: chatId, id: msg.id })
        .then((res) => safeAudioSrc(typeof res === 'string' ? res : res?.data || res?.audio || res?.url));
      if (!src) throw new Error('Ses verisi alınamadı.');
      if (!opened || selectedChat !== chatId || el.isConnected === false) return '';
      audioCache.set(key, src);
      while (audioCache.size > 12) audioCache.delete(audioCache.keys().next().value!);
      // Offline decoding never starts playback or sends a played receipt.
      if (!decodedOnce && typeof OfflineAudioContext !== 'undefined' && src.startsWith('data:')) {
        decodedOnce = true;
        voicePreviews.delete(el);
        audioObserver?.unobserve(el);
        try {
          const context = new OfflineAudioContext(1, 1, 12000);
          const decoded = await context.decodeAudioData(dataUrlToBytes(src).bytes.buffer as ArrayBuffer);
          duration = decoded.duration;
          clock.textContent = formatDuration(duration);
          for (const level of voiceLevels(decoded)) {
            const bar = h('i');
            bar.style.height = (3 + 16 * level) + 'px';
            bars.append(bar);
          }
        } catch { /* Chromium can sometimes play files the offline decoder rejects. */ }
      }
      return src;
    }
    function getSource() {
      return source ||= prepareVoice().finally(() => { source = undefined; });
    }
    if (typeof IntersectionObserver !== 'undefined') {
      audioObserver ||= new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          audioObserver?.unobserve(entry.target);
          const preview = voicePreviews.get(entry.target);
          if (preview) previewQueue = previewQueue.then(preview).catch(() => {});
        }
      }, { root: messagesEl });
      voicePreviews.set(el, async () => {
        if (!decodedOnce && el.isConnected && opened && selectedChat === chatId) await getSource();
      });
      audioObserver.observe(el);
    }
    range.addEventListener('input', () => {
      seek = Number(range.value) / 100;
      progress(seek * 100);
      if (duration) clock.textContent = formatDuration(duration * seek);
      if (audioEl && activeAudio === audioEl && duration) audioEl.currentTime = seek * duration;
    });
    playBtn.addEventListener('click', async () => {
      if (playBtn.disabled) return;
      if (audioEl && activeAudio === audioEl && !audioEl.paused) {
        audioEl.pause();
        playBtn.replaceChildren(svgIcon('play'));
        playBtn.title = 'Devam et';
        return;
      }
      if (!audioEl || activeAudio !== audioEl) {
        stopActiveAudio();
        const request = audioRequest;
        playBtn.disabled = true;
        playBtn.title = 'Yükleniyor…';
        let src;
        try {
          src = await getSource();
        } catch (err: any) {
          if (request === audioRequest) showToast(err?.message || 'Ses yüklenemedi.', 'error');
          return;
        } finally {
          playBtn.disabled = false;
          playBtn.title = 'Dinle';
        }
        if (!src || request !== audioRequest || !opened || selectedChat !== chatId || el.isConnected === false) return;
        const player = new Audio(src);
        activeAudio = audioEl = player;
        activeAudioBtn = playBtn;
        player.addEventListener('loadedmetadata', () => {
          if (player !== activeAudio || !Number.isFinite(player.duration)) return;
          duration = player.duration;
          if (seek) player.currentTime = seek * duration;
          clock.textContent = formatDuration(seek ? player.currentTime : duration);
        });
        player.addEventListener('timeupdate', () => {
          if (player !== activeAudio || !duration || player.ended) return;
          clock.textContent = formatDuration(player.currentTime);
          seek = player.currentTime / duration;
          progress(seek * 100);
        });
        player.addEventListener('playing', () => {
          if (told || msg.mine || !msg.id || player.paused || activeAudio !== player) return;
          told = true;
          listened.add(key);
          markListened();
          callBackend('played', { chat: chatId, id: msg.id }).catch(() => {});
        });
        player.addEventListener('ended', () => {
          if (player !== activeAudio) return;
          playBtn.replaceChildren(svgIcon('play'));
          playBtn.title = 'Dinle';
          seek = 0;
          progress(0);
          clock.textContent = formatDuration(duration);
        });
      }
      playBtn.replaceChildren(svgIcon('pause'));
      playBtn.title = 'Duraklat';
      const playing = audioEl;
      playing.play().catch(() => {
        if (activeAudio !== playing) return;
        showToast('Ses oynatılamadı.', 'error');
        stopActiveAudio();
      });
    });
    return { el, micEl };
  }

  // ── Voice Recording (MediaRecorder) ──
  function cleanupMicResources(expectedSession?: number) {
    if (expectedSession !== undefined && recActiveSession !== expectedSession) return;
    window.clearInterval(recTimer);
    window.cancelAnimationFrame(recRaf);
    recTimer = 0;
    recRaf = 0;
    recActiveSession = 0;
    recSendApprovedSession = 0;
    recChatTarget = null;
    if (micStream) {
      for (const t of micStream.getTracks()) t.stop();
      micStream = null;
    }
    if (micAudioCtx) {
      void micAudioCtx.close().catch(() => {});
      micAudioCtx = null;
    }
    mediaRecorder = null;
    recHold = false;
    syncMediaShelfHold();
    recBar.hidden = true;
    composerBar.hidden = false;
  }

  async function startVoiceRecording() {
    if (!opened || !selectedChat || mediaRecorder || recActiveSession) return;
    const chatTarget = selectedChat;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Mikrofon kaydı desteklenmiyor.', 'error');
      return;
    }
    const session = ++recSession;
    recActiveSession = session;
    recSendApprovedSession = 0;
    recChatTarget = chatTarget;
    recHold = true;
    syncMediaShelfHold();

    try {
      await api.whatsappDevice('audio');
      if (!opened || chatTarget !== selectedChat || recActiveSession !== session) {
        cleanupMicResources(session);
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!opened || chatTarget !== selectedChat || recActiveSession !== session || mediaRecorder) {
        stream.getTracks().forEach((t) => t.stop());
        cleanupMicResources(session);
        return;
      }
      micStream = stream;
    } catch (err: any) {
      if (recActiveSession === session) {
        cleanupMicResources(session);
        showToast(err?.message || 'Mikrofon izni alınamadı.', 'error');
      }
      return;
    }

    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
        ? 'audio/ogg;codecs=opus'
        : 'audio/webm';

    const chunks: Blob[] = [];
    try {
      const recorder = new MediaRecorder(micStream, MediaRecorder.isTypeSupported(mime) ? { mimeType: mime } : undefined);
      mediaRecorder = recorder;

      for (const track of micStream.getTracks()) {
        track.addEventListener?.('ended', () => {
          if (recActiveSession === session && recSendApprovedSession !== session) {
            stopVoiceRecording(true);
          }
        });
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onerror = () => {
        if (recActiveSession === session) stopVoiceRecording(true);
      };

      recorder.onstop = async () => {
        const shouldSend =
          recSendApprovedSession === session &&
          recActiveSession === session &&
          opened &&
          selectedChat === chatTarget;
        const actualMime = recorder.mimeType || mime;
        cleanupMicResources(session);
        if (!shouldSend || !chunks.length) return;

        const blob = new Blob(chunks, { type: actualMime });
        if (blob.size > MAX_FILE_BYTES) {
          showToast('Ses kaydı 16 MB sınırını aşıyor.', 'error');
          return;
        }
        try {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          if (!opened || selectedChat !== chatTarget || recSession !== session) return;
          const ext = actualMime.includes('ogg') ? 'ogg' : 'webm';
          const target = reply;
          const quote = takeReply();
          await deliver({
            chat: chatTarget,
            kind: 'voice',
            send: () =>
              callBackend('media', {
                chat: chatTarget,
                ...quote,
                kind: 'voice',
                bytes,
                mime: actualMime.split(';')[0],
                filename: `ses-${Date.now()}.${ext}`,
                caption: '',
              }),
            sentToast: 'Sesli mesaj gönderildi.',
            failToast: 'Sesli mesaj gönderilemedi.',
            settled: (ok) => {
              if (!ok) restoreReply(chatTarget, target);
            },
          });
        } catch (err: any) {
          showToast(err?.message || 'Sesli mesaj gönderilemedi.', 'error');
        }
      };

      composerBar.hidden = true;
      recBar.hidden = false;
      recStartedAt = Date.now();
      recTimeEl.textContent = '0:00';
      recTimer = window.setInterval(() => {
        recTimeEl.textContent = formatDuration((Date.now() - recStartedAt) / 1000);
      }, 250);

      // Live audio level bars
      try {
        micAudioCtx = new AudioContext();
        const src = micAudioCtx.createMediaStreamSource(micStream);
        const analyser = micAudioCtx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const spans = Array.from(recBarsEl.children) as HTMLElement[];
        const drawBars = () => {
          if (recActiveSession !== session || !mediaRecorder) return;
          analyser.getByteFrequencyData(data);
          for (let i = 0; i < spans.length; i++) {
            const v = data[i % data.length] || 0;
            spans[i].style.height = `${Math.max(18, Math.round((v / 255) * 100))}%`;
          }
          recRaf = window.requestAnimationFrame(drawBars);
        };
        recRaf = window.requestAnimationFrame(drawBars);
      } catch {}

      recorder.start(200);
    } catch (err: any) {
      cleanupMicResources(session);
      showToast(err?.message || 'Ses kaydı başlatılamadı.', 'error');
    }
  }

  function stopVoiceRecording(cancel: boolean) {
    if (!cancel) {
      if (
        !opened ||
        !recActiveSession ||
        !mediaRecorder ||
        mediaRecorder.state === 'inactive' ||
        !recChatTarget ||
        selectedChat !== recChatTarget
      ) {
        stopVoiceRecording(true);
        return;
      }
      if (recSendApprovedSession === recActiveSession) return;
      recSendApprovedSession = recActiveSession;
      try {
        mediaRecorder.stop();
      } catch {
        stopVoiceRecording(true);
      }
      return;
    }

    recSession++;
    recSendApprovedSession = 0;
    const mr = mediaRecorder;
    cleanupMicResources();
    if (mr && mr.state !== 'inactive') {
      try {
        mr.stop();
      } catch {}
    }
  }

  const onMicPrivacyOff = () => {
    if (recActiveSession || mediaRecorder || micStream) stopVoiceRecording(true);
  };

  // ── Sending Helpers ──
  function renderOutbox(scroll = false) {
    const rows = outbox.filter((o) => opened && o.chat === selectedChat).map((o) => o.row);
    outboxEl.hidden = !rows.length;
    if (rows.length !== outboxEl.children.length || rows.some((row, i) => outboxEl.children[i] !== row)) outboxEl.replaceChildren(...rows);
    if (!scroll || !rows.length) return;
    outboxEl.scrollTop = outboxEl.scrollHeight;
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function outboxRow(kind: string, text: string): HTMLElement {
    const card = OUTBOX_KINDS[kind];
    const foot = h('div', 'wp-msg-foot', h('span', '', formatClock(Date.now())), svgIcon('sending', 'wp-sending'));
    foot.title = 'Gönderiliyor';
    foot.setAttribute('role', 'img');
    foot.setAttribute('aria-label', 'Gönderiliyor');
    return h(
      'div',
      'wp-msg-row is-mine',
      h(
        'div',
        'wp-bubble',
        card ? h('div', 'wp-msg-card', svgIcon(card[0]), h('span', '', card[1])) : null,
        text ? h('div', 'wp-msg-text', linkedText(text)) : null,
        foot,
      ),
    );
  }

  /** Every message leaves through here: a clock until the backend answers, then the real message or an error. Never retries. */
  async function deliver(job: Delivery): Promise<void> {
    const { chat } = job;
    const item = { chat, row: outboxRow(job.kind, job.text || '') };
    outbox.push(item);
    renderOutbox(true);
    try {
      try {
        await job.send();
      } catch (err: any) {
        job.settled?.(false);
        showToast(err?.message || job.failToast, 'error');
        return;
      }
      job.settled?.(true);
      if (job.sentToast) showToast(job.sentToast, 'ok');
      // the clock goes in the same frame the real message comes
      if (opened && selectedChat === chat) await loadConversation(chat, true);
      if (opened) void refreshList(false);
    } finally {
      outbox.splice(outbox.indexOf(item), 1);
      renderOutbox();
    }
  }

  function takeDraft(chat: string): string {
    const text = composerInput.value.trim();
    composerInput.value = '';
    unsentText.delete(chat);
    resizeInput();
    syncComposerButton();
    return text;
  }

  /** Unsent text goes back to its own chat: into the box now, or when that chat is opened again. */
  function returnDraft(chat: string, text: string) {
    if (!text) return;
    const here = opened && selectedChat === chat;
    const newer = here ? composerInput.value : unsentText.get(chat) || '';
    const draft = newer.trim() ? `${text}\n${newer}` : text;
    unsentText.set(chat, draft);
    if (!here) return;
    composerInput.value = draft;
    resizeInput();
    syncComposerButton();
  }

  function takeReply() {
    const target = reply;
    if (target) setReply();
    return target ? { replyId: target.msg.id, replyChat: target.source } : {};
  }

  function restoreReply(chat: string, target?: ReplyTarget) {
    if (opened && selectedChat === chat && target && !reply) setReply(target);
  }

  async function sendTextMessage() {
    const chat = selectedChat;
    if (!chat || !composerInput.value.trim()) return;
    const text = takeDraft(chat);
    const target = reply;
    const quote = takeReply();
    await deliver({
      chat,
      kind: 'text',
      text,
      send: () => callBackend('send', { chat, text, ...quote }),
      failToast: 'Mesaj gönderilemedi.',
      settled: (ok) => {
        if (!ok) {
          returnDraft(chat, text);
          restoreReply(chat, target);
        }
      },
    });
  }

  async function clipboardPhoto(file: File) {
    if (file.type === 'image/png' || file.type === 'image/jpeg') return file;
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = h('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
      const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!png) throw new Error('Fotoğraf hazırlanamadı.');
      return new File([png], 'foto.png', { type: 'image/png' });
    } finally { bitmap.close(); }
  }

  async function sendFilePayload(file: File, kind: 'image' | 'video' | 'file' | 'audio') {
    const chat = selectedChat;
    if (!chat) return;
    if (file.size > MAX_FILE_BYTES) {
      showToast('Dosya boyutu 16 MB sınırını aşıyor.', 'error');
      return;
    }
    const pasted = file === pastedPhoto;
    const epoch = chatEpoch;
    const captioned = kind !== 'audio'; // audio goes out without a caption: the text stays in the box
    if (captioned && composerInput.value.trim().length > 1000) return showToast('Açıklama en fazla 1000 karakter olabilir.', 'error');
    if (pasted) {
      sendingPhotos.add(file);
      setPhoto(null);
    }
    const caption = captioned ? takeDraft(chat) : '';
    const target = reply;
    const quote = takeReply();
    await deliver({
      chat,
      kind,
      text: caption || (kind === 'file' ? file.name : ''),
      send: async () => {
        const payload = pasted ? await clipboardPhoto(file) : file;
        return callBackend('media', {
          chat,
          kind,
          bytes: new Uint8Array(await payload.arrayBuffer()),
          mime: payload.type || 'application/octet-stream',
          filename: payload.name || `dosya-${Date.now()}`,
          caption,
          ...quote,
        });
      },
      sentToast: 'Medya gönderildi.',
      failToast: 'Medya gönderilemedi.',
      settled: (ok) => {
        if (pasted) { sendingPhotos.delete(file); syncComposerButton(); }
        if (!ok) {
          if (pasted && opened && chat === selectedChat && epoch === chatEpoch && !pastedPhoto) setPhoto(file);
          returnDraft(chat, caption);
          restoreReply(chat, target);
        }
      },
    });
  }

  async function sendStickerDataUrl(dataUrl: string, settled?: (ok: boolean) => void) {
    const chat = selectedChat;
    if (!chat) return;
    const { bytes, mime } = dataUrlToBytes(dataUrl);
    if (bytes.byteLength > MAX_FILE_BYTES) {
      settled?.(false);
      showToast('Çıkartma 16 MB sınırını aşıyor.', 'error');
      return;
    }
    const target = reply;
    const quote = takeReply();
    await deliver({
      chat,
      kind: 'sticker',
      send: () =>
        callBackend('media', {
          chat,
          kind: 'sticker',
          ...quote,
          bytes,
          mime,
          filename: `cikartma-${Date.now()}.${mime.includes('png') ? 'png' : 'webp'}`,
          caption: '',
        }),
      failToast: 'Çıkartma gönderilemedi.',
      settled: (ok) => {
        if (!ok) restoreReply(chat, target);
        settled?.(ok);
      },
    });
  }

  // ── Rendering Conversation ──
  function renderConversationShell() {
    const hasChat = Boolean(selectedChat);
    chatHead.hidden = !hasChat;
    messagesEl.hidden = !hasChat;
    composerWrap.hidden = !hasChat || selectionMode;
    placeholderEl.hidden = hasChat;
    renderOutbox();
    if (!hasChat) {
      inChatSearchBar.hidden = true;
      inChatSearchOpen = false;
      root.dataset.view = 'list';
      return;
    }

    const meta = activePreview || chats.find((c) => c.chat === selectedChat) || { chat: selectedChat! };
    headAvatarSlot.replaceChildren(makeAvatar(meta, true));
    headName.translate = !readableLabel(meta.name);
    headName.textContent = readableLabel(meta.name) || readableLabel(meta.chat, meta.group ? 'WhatsApp grubu' : 'WhatsApp kişisi');
    const kind = infoKind(meta.chat, meta.group);
    headLeft.tabIndex = kind ? 0 : -1;
    headLeft.title = kind === 'group' ? 'Grup bilgisi' : kind ? 'Kişi bilgisi' : '';
    headLeft.classList.toggle('has-info', Boolean(kind));
    headLeft.setAttribute('role', kind ? 'button' : 'group');
    const subs: string[] = [];
    if (meta.group) subs.push(meta.announcement ? 'Duyurular' : 'Grup');
    const parentName = readableLabel(meta.parent?.name);
    if (parentName) subs.push(parentName);
    if (meta.muted) subs.push('Sessizde');
    if (!subs.length) {
      const phone = readablePhone(meta.chat);
      if (phone) subs.push(phone);
    }
    headSub.textContent = subs.join(' · ');
  }

  const pendingReactions = new Set<string>();
  async function react(chat: string, id: string, emoji: string) {
    const key = chat + '\n' + id;
    closePopovers();
    if (chat !== selectedChat || !opened || pendingReactions.has(key)) return;
    pendingReactions.add(key);
    try {
      await callBackend('react', { chat, id, emoji });
      if (opened && selectedChat === chat) await loadConversation(chat, false, true);
    } catch (err: any) {
      if (opened && selectedChat === chat) showToast(err?.message || 'Tepki gönderilemedi.', 'error');
    } finally {
      pendingReactions.delete(key);
    }
  }

  function webLinks(text: string) {
    const safe: { raw: string; href: string; index: number; lastIndex: number }[] = [];
    for (const match of links.match(text) || []) {
      if (!['', 'http:', 'https:'].includes(match.schema)) continue;
      let url: URL;
      try { url = new URL(match.schema ? match.url : 'https://' + match.raw); } catch { continue; }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.href.length > 10000) continue;
      // A credentialed URL can be split by the tokenizer just before ":password@".
      if (/^:[^\s/@]*@/.test(text.slice(match.lastIndex))) continue;
      safe.push({ raw: match.raw, href: url.href, index: match.index, lastIndex: match.lastIndex });
    }
    return safe;
  }

  function openWebLink(href: string) {
    void api.openLink(href).catch(() => showToast('Bağlantı açılamadı.', 'error'));
  }

  function linkedText(text: string, cls = '') {
    const node = h('span', cls);
    node.translate = false; // written by people: never put into the interface language
    let pos = 0;
    for (const match of webLinks(text)) {
      const link = h('a', 'wp-link', match.raw);
      link.href = link.title = match.href;
      link.draggable = false;
      const openLink = (ev: MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.button === 0 || ev.button === 1)
          openWebLink(match.href);
      };
      link.addEventListener('click', openLink);
      link.addEventListener('auxclick', openLink);
      node.append(text.slice(pos, match.index), link);
      pos = match.lastIndex;
    }
    node.append(text.slice(pos));
    return node;
  }

  function describe(msg: MessageItem) {
    return msg.text || msg.file || (typeof msg.media === 'string' && !msg.media.startsWith('data:') ? msg.media : '') ||
      ({ image: 'Fotoğraf', sticker: 'Çıkartma', audio: 'Sesli mesaj', ptt: 'Sesli mesaj', video: 'Video' } as Record<string,string>)[msg.kind || ''] || 'Mesaj';
  }

  function setReply(target?: ReplyTarget) {
    reply = target;
    replyBar.hidden = !target;
    replyBar.replaceChildren();
    if (!target) return;
    const { msg, source } = target;
    const name = msg.mine ? 'Siz' : messageSenderLabel(msg, readableLabel(activePreview?.name, 'Yanıt'));
    const quoted = h('span', '', describe(msg));
    quoted.translate = !msg.text;
    replyBar.append(h('div', 'wp-quote', h('strong', '', name + (source !== selectedChat ? ' · Özel yanıt' : '')), quoted),
      iconBtn('x', 'Yanıtı iptal et', () => setReply()));
    composerInput.focus();
  }

  function messageDialog(title: string) {
    closePopovers();
    rememberFocus();
    const body = h('div', 'wp-modal-body wp-scroll');
    const footer = h('div', 'wp-modal-foot');
    const closeBtn = iconBtn('x', 'Kapat', closeModal);
    const card = h('div', 'wp-modal wp-message-dialog', h('div', 'wp-modal-head', title, closeBtn), body, footer);
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', title);
    modalBackdrop.replaceChildren(card);
    modalBackdrop.hidden = false;
    closeBtn.focus();
    const button = (label: string, fn: () => void, cls = '') => {
      const b = h('button', 'wp-dialog-btn ' + cls, label);
      b.type = 'button';
      b.addEventListener('click', fn);
      footer.append(b);
      return b;
    };
    return { body, footer, button };
  }

  function messageInfo(msg: MessageItem) {
    const { body, footer } = messageDialog('Mesaj bilgisi');
    footer.hidden = true;
    const date = (at?: number | string) => toMs(at) ? formatDayLabel(at) + ', ' + formatClock(at) : 'Saat bilgisi yok';
    body.append(h('div', 'wp-info-sample', linkedText(describe(msg)), h('div', 'wp-msg-foot', date(msg.at), buildStatusTick(true, msg.status, isGroupChat()))));
    const steps = ['sent', 'delivered', 'read', 'played'];
    const add = (step: 'played' | 'read' | 'delivered', label: string) => {
      const known = steps.indexOf(msg.status || '') >= steps.indexOf(step);
      body.append(h('div', 'wp-info-row' + (known ? ' is-known' : ''),
        svgIcon(step === 'played' ? 'mic' : 'doubleCheck', known && step !== 'delivered' ? 'wp-info-blue' : ''),
        h('div', '', h('strong', '', label), h('div', '', known ? date(msg.times?.[step]) : 'Alındı bilgisi yok'))));
    };
    if (['audio', 'ptt', 'voice'].includes(msg.kind || '')) add('played', 'Oynatıldı');
    add('read', 'Okundu');
    add('delivered', 'Teslim edildi');
  }

  async function copyMessages(items: MessageItem[]) {
    try {
      await api.copy(items.map(describe).join('\n'));
      showToast('Kopyalandı.', 'ok');
    } catch { showToast('Kopyalanamadı.', 'error'); }
  }

  let chatEpoch = 0;
  const busyMessages = new Set<string>();
  async function perform(items: MessageItem[], op: string, extra: Record<string, unknown> = {}) {
    const chat = selectedChat;
    if (!chat || !items.length || busyMessages.has(chat)) return;
    const epoch = chatEpoch;
    busyMessages.add(chat);
    let done = 0;
    try {
      for (const { id } of items) {
        if (epoch !== chatEpoch || !opened || selectedChat !== chat) break;
        await callBackend('messageAction', { chat, id, op, ...extra });
        if (epoch !== chatEpoch) return;
        done++;
        selection.delete(id);
        if (['delete', 'revoke'].includes(op) && reply?.msg.id === id && reply.source === chat) setReply();
      }
      if (opened && selectedChat === chat) {
        if (op === 'forward') showToast(done + ' mesaj iletildi.', 'ok');
        if (selectionMode && !selection.size) endSelection();
      }
    } catch (err: any) {
      if (opened && selectedChat === chat) showToast((done ? done + '/' + items.length + ' tamamlandı. ' : '') +
        (err?.message || 'İşlem tamamlanamadı.'), 'error');
    } finally {
      busyMessages.delete(chat);
      if (opened && selectedChat === chat) {
        if (selectionMode) syncSelection();
        await loadConversation(chat, false);
        void refreshList(false);
      }
    }
  }

  function confirmDelete(items: MessageItem[]) {
    const { footer, button } = messageDialog(items.length === 1 ? 'Mesaj silinsin mi?' : items.length + ' mesaj silinsin mi?');
    footer.classList.add('wp-delete-options');
    const remove = (op: string) => { closeModal(); void perform(items, op); };
    if (items.every((m) => m.mine && sentWithin(m.at, REVOKE_MS))) button('Herkesten sil', () => remove('revoke'), 'is-danger');
    button('Benden sil', () => remove('delete'));
    button('İptal', closeModal).focus();
  }

  function pinMessage(msg: MessageItem) {
    const { body, button } = messageDialog('Sabitleme süresi');
    body.append(h('span', '', 'İstediğiniz zaman sabitlemeyi kaldırabilirsiniz.'));
    let duration = 604800;
    for (const [seconds, label] of [[86400, '24 saat'], [604800, '7 gün'], [2592000, '30 gün']] as const) {
      const radio = h('input');
      radio.type = 'radio';
      radio.name = 'wp-pin-time';
      radio.checked = seconds === duration;
      radio.addEventListener('change', () => { duration = seconds; });
      body.append(h('label', 'wp-pin-choice', radio, label));
    }
    button('İptal', closeModal);
    button('Sabitle', () => { closeModal(); void perform([msg], 'pin', { duration }); }, 'is-primary');
  }

  function editMessage(msg: MessageItem) {
    const { body, button } = messageDialog('Mesajı düzenle');
    const input = h('textarea', 'wp-action-input');
    input.value = msg.text || '';
    input.maxLength = !msg.kind || msg.kind === 'text' ? 4000 : 1000;
    input.setAttribute('aria-label', 'Yeni mesaj metni');
    body.append(input);
    button('İptal', closeModal);
    const save = button('Kaydet', () => {
      closeModal();
      void perform([msg], 'update', { text: input.value });
    }, 'is-primary');
    save.disabled = true;
    input.addEventListener('input', () => { save.disabled = !input.value.trim() || input.value.trim() === msg.text; });
    input.focus();
  }

  function forwardMessages(items: MessageItem[]) {
    const { body, button } = messageDialog('Mesaj ilet');
    const search = h('input', 'wp-action-input');
    search.placeholder = 'Sohbet ara';
    search.setAttribute('aria-label', search.placeholder);
    const list = h('div', 'wp-forward-list wp-scroll');
    body.append(search, list);
    let to = '';
    button('İptal', closeModal);
    const send = button('İlet', () => {
      if (!to) return;
      closeModal();
      void perform(items, 'forward', { to });
    }, 'is-primary');
    const filter = () => {
      to = '';
      send.disabled = true;
      list.replaceChildren();
      const query = fold(search.value.trim());
      for (const c of chats) {
        const chatLabel = readableLabel(c.name) || readableLabel(c.chat, c.group ? 'WhatsApp grubu' : 'WhatsApp kişisi');
        if (c.community || !fold(chatLabel).includes(query)) continue;
        const btn = h('button', 'wp-forward-item', makeAvatar(c, true), h('span', '', chatLabel));
        btn.addEventListener('click', () => {
          for (const row of Array.from(list.children)) row.classList.remove('is-chosen');
          btn.classList.add('is-chosen');
          to = c.chat;
          send.disabled = false;
        });
        list.append(btn);
      }
      if (!list.firstChild) list.append(h('div', 'wp-empty-list', 'Eşleşen sohbet yok.'));
    };
    search.addEventListener('input', filter);
    filter();
    search.focus();
  }

  function startDirectChat(person: ChatItem) {
    if (!chats.some((c) => c.chat === person.chat)) chats.push(person);
    void selectChat(person.chat);
  }

  async function directMessage(msg: MessageItem, source: string, quote: boolean) {
    try {
      const person = await callBackend('messageAction', { chat: source, id: msg.id, op: 'private' });
      if (!opened || selectedChat !== source || !person?.chat) return;
      startDirectChat(person);
      if (quote) setReply({ msg, source });
      else composerInput.focus();
    } catch (err: any) { showToast(err?.message || 'Özel sohbet açılamadı.', 'error'); }
  }

  function endSelection() {
    selection.clear();
    selectionMode = false;
    selectionBar.hidden = true;
    root.classList.remove('wp-selecting');
    composerWrap.hidden = !selectedChat;
    for (const { row } of renderedItems) row.classList.remove('is-chosen');
  }

  function toggleSelection(id: string) {
    if (selection.has(id)) selection.delete(id);
    else selection.add(id);
    if (!selection.size) endSelection();
    else syncSelection();
  }

  function syncSelection() {
    const items = activeMessages.filter((m) => selection.has(m.id));
    if (!items.length) return endSelection();
    selectionMode = true;
    root.classList.add('wp-selecting');
    composerWrap.hidden = true;
    selectionBar.hidden = false;
    selectionBar.replaceChildren(iconBtn('x', 'Seçimi kapat', endSelection), h('span', '', items.length + ' mesaj seçildi'));
    const action = (icon: string, label: string, fn: () => void, disabled = false) => {
      const btn = iconBtn(icon, label, fn);
      btn.disabled = disabled;
      selectionBar.append(btn);
    };
    action('copy', 'Kopyala', () => void copyMessages(items.filter((m) => m.text)), !items.some((m) => m.text));
    action('trash', 'Sil', () => confirmDelete(items));
    action('forward', 'İlet', () => forwardMessages(items), !items.every(forwardable));
    action('download', 'Farklı kaydet…', () => void saveAttachments(items), !items.every(canSave));
    for (const { row } of renderedItems) {
      const chosen = selection.has(row.dataset.msgId || '');
      row.classList.toggle('is-chosen', chosen);
      row.querySelector('.wp-select-box')?.setAttribute('aria-pressed', String(chosen));
    }
  }

  function canSave(m: MessageItem) {
    return !!m.id && !m.id.startsWith('me-') && ['image','sticker','video','video_note','file','document','audio','ptt','voice'].includes(m.kind || '');
  }

  async function saveAttachments(items: MessageItem[]) {
    const chat = selectedChat;
    try {
      for (const msg of items) {
        if (!opened || selectedChat !== chat || !canSave(msg)) break;
        if (!await callBackend('saveMedia', { chat, id: msg.id })) break;
      }
    } catch (err: any) { showToast(err?.message || 'Ek kaydedilemedi.', 'error'); }
  }

  function forwardable(m: MessageItem) {
    return !m.kind || ['text', 'image', 'sticker', 'file', 'document', 'video', 'video_note', 'audio', 'voice', 'ptt'].includes(m.kind);
  }

  function messageOptions(msg: MessageItem, chat: string) {
    const list = h('div', 'wp-message-actions wp-scroll');
    const add = (icon: string, label: string, run: () => void) => {
      const b = h('button', 'wp-ctx-item', h('span', 'wp-ctx-left', svgIcon(icon), h('span', '', label)));
      b.type = 'button';
      b.addEventListener('click', () => {
        closePopovers();
        if (opened && selectedChat === chat) run();
      });
      list.append(b);
    };
    const items = [msg];
    if (msg.mine) add('info', 'Mesaj bilgisi', () => messageInfo(activeMessages.find((m) => m.id === msg.id) || msg));
    if (!msg.id || msg.id.startsWith('me-')) {
      if (msg.text) add('copy', 'Kopyala', () => void copyMessages(items));
      list.append(h('div', 'wp-empty-list', 'WhatsApp mesaj kimliği bekleniyor.'));
      ctxMenu.append(list);
      return;
    }
    add('reply', 'Cevapla', () => setReply({ msg, source: chat }));
    if (!msg.mine && msg.author && isGroupChat()) {
      add('contact', 'Özel olarak cevapla', () => void directMessage(msg, chat, true));
      add('chat', 'Mesaj gönder: ' + messageSenderLabel(msg), () => void directMessage(msg, chat, false));
    }
    if (msg.text) add('copy', 'Kopyala', () => void copyMessages(items));
    if (forwardable(msg)) add('forward', 'İlet', () => forwardMessages(items));
    add('pin', msg.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle', () => msg.pinned ? void perform(items, 'unpin') : pinMessage(msg));
    if (msg.mine && (!msg.kind || ['text', 'image', 'document'].includes(msg.kind)) && sentWithin(msg.at, EDIT_MS)) add('edit', 'Düzenle', () => editMessage(msg));
    list.append(h('div', 'wp-ctx-sep'));
    add('select', 'Seç', () => toggleSelection(msg.id));
    if (canSave(msg)) {
      const photo = msg.kind === 'image' || msg.kind === 'sticker';
      if (photo) add('copy', 'Görüntüyü kopyala', () => {
        void callBackend('copyImage', { chat, id: msg.id })
          .then(() => showToast('Görüntü kopyalandı.', 'ok'))
          .catch(err => showToast(err?.message || 'Görsel kopyalanamadı.', 'error'));
      });
      add('download', photo ? 'Görüntüyü farklı kaydet…' : 'Farklı kaydet…', () => void saveAttachments(items));
    }
    list.append(h('div', 'wp-ctx-sep'));
    add('trash', 'Sil', () => confirmDelete(items));
    ctxMenu.append(list);
  }

  function attachReactions(row: HTMLElement, msg: MessageItem, chat: string) {
    if (msg.kind === 'call') return;
    const local = !msg.id || msg.id.startsWith('me-');
    const box = iconBtn('check', 'Mesajı seç', () => {}, 'wp-select-box');
    if (!local) row.append(box);
    row.addEventListener('click', (ev) => {
      if (local || !selectionMode) return;
      ev.preventDefault();
      ev.stopPropagation();
      toggleSelection(msg.id);
    }, true);
    const reactions = msg.reactions || [];
    const own = reactions.find((item) => item.mine)?.emoji;
    const trigger = h('button', 'wp-react-trigger', svgIcon('smile'));
    trigger.type = 'button';
    trigger.title = 'Tepki ver';
    trigger.setAttribute('aria-label', trigger.title);
    const menu = (ev: MouseEvent, details = false, full = false) => {
      ev.preventDefault();
      ev.stopPropagation();
      closePopovers();
      ctxMenu.replaceChildren();
      if (selectionMode) return;
      rememberFocus();
      ctxMenu.scrollTop = 0;
      ctxMenu.classList.add('wp-reactions');
      ctxMenu.classList.toggle('wp-full-menu', full);
      ctxMenu.hidden = false;
      const rect = row.getBoundingClientRect();
      const zoom = root.getBoundingClientRect().width / root.offsetWidth || 1;
      const position = () => {
        const height = ctxMenu.offsetHeight * zoom;
        const width = ctxMenu.offsetWidth * zoom;
        const panel = root.getBoundingClientRect();
        let x = msg.mine ? rect.right - width : rect.left;
        if (full && (msg.kind === 'image' || msg.kind === 'sticker')) {
          const media = row.firstElementChild?.getBoundingClientRect();
          if (media && media.right + width + 16 <= panel.right) x = media.right + 8;
          else if (media && media.left - width - 16 >= panel.left) x = media.left - width - 8;
        }
        ctxAt = {
          x,
          y: rect.top - height > root.getBoundingClientRect().top + 8 ? rect.top - height - 4 : rect.bottom + 4,
        };
        placeContextMenu();
      };
      const choice = (emoji: string) => {
        const b = h('button', 'wp-emoji-btn', emoji);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(emoji === own));
        if (emoji === own) b.title = 'Tepkiyi kaldır';
        b.addEventListener('click', () => void react(chat, msg.id, emoji === own ? '' : emoji));
        return b;
      };
      const more = h('button', 'wp-emoji-btn', '+');
      more.type = 'button';
      more.setAttribute('aria-label', 'Diğer emojiler');
      const quick = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
      if (!local) ctxMenu.append(h('div', 'wp-react-quick', ...quick.map(choice), more));
      if (full) messageOptions(msg, chat);
      if (details) {
        const people = h('div', 'wp-react-people wp-scroll');
        for (const item of reactions) {
          if (item.mine) {
            const remove = h('button', '', h('span', '', 'Siz · Tepkiyi kaldır'), item.emoji);
            remove.type = 'button';
            remove.addEventListener('click', () => void react(chat, msg.id, ''));
            people.append(remove);
          } else {
            people.append(h('div', '', h('span', '', readableLabel(item.name, 'Kişi')), item.emoji));
          }
        }
        ctxMenu.append(people);
      }
      more.addEventListener('click', () => {
        const emojis = new Set([...quick, '🫶', ...EMOJI_GROUPS.flatMap((g) => g.items.map((item) => item.e))]);
        const grid = h('div', 'wp-emoji-grid wp-scroll', ...Array.from(emojis, choice));
        ctxMenu.classList.remove('wp-full-menu');
        ctxMenu.replaceChildren(grid);
        position();
        (grid.firstElementChild as HTMLButtonElement | null)?.focus();
      });
      position();
      focusMenu();
    };
    trigger.addEventListener('click', (ev) => menu(ev));
    row.addEventListener('contextmenu', (ev) => menu(ev, false, true));
    if (!local) row.append(trigger);
    if (local || !reactions.length) return;
    const emojis = Array.from(new Set(reactions.map((item) => item.emoji))).slice(0, 3);
    const badge = h('button', 'wp-react-badge', emojis.join(''), reactions.length > 1 ? h('span', '', String(reactions.length)) : null);
    badge.type = 'button';
    badge.setAttribute('aria-label', 'Tepkileri gör (' + reactions.length + ')');
    badge.addEventListener('click', (ev) => menu(ev, true));
    row.append(badge);
  }

  function releasePhotos() {
    photoObserver?.disconnect();
    photoSlots.clear();
    photoQueue.clear();
    photoBusy.clear();
    photoFailed.clear();
    photoCache.clear();
  }

  function drainPhotos() {
    while (photoFetching < 2) {
      // one video at a time: the photos do not wait behind two of them
      const id = [...photoQueue].find((x) => !stillFetching || !photoSlots.get(x)?.video);
      if (!id) return;
      const video = Boolean(photoSlots.get(id)?.video);
      photoQueue.delete(id);
      photoFetching++;
      if (video) stillFetching = true;
      void loadPhoto(id, false).finally(() => {
        photoFetching--;
        if (video) stillFetching = false;
        drainPhotos();
      });
    }
  }

  function watchPhoto(row: HTMLElement) {
    if (typeof IntersectionObserver === 'undefined') return;
    photoObserver ||= new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        photoObserver?.unobserve(target);
        const id = (target as HTMLElement).dataset.msgId;
        if (id && !photoFailed.has(id) && !photoBusy.has(id)) photoQueue.add(id);
      }
      drainPhotos();
    }, { root: messagesEl });
    photoObserver.observe(row);
  }

  /** The still picture of a video. The backend keeps it for the session, so the video is fetched once. */
  async function videoImage(chat: string, id: string): Promise<string | null> {
    const found = await callBackend('videoImage', { chat, id });
    if (!found || found.image) return found?.image || null;
    const image = await videoStill(found.bytes, found.type);
    void callBackend('videoImage', { chat, id, image }).catch(() => {});
    return image || null;
  }

  async function loadPhoto(id: string, manual: boolean) {
    const chat = selectedChat;
    const epoch = chatEpoch;
    if (!chat || photoBusy.has(id)) return;
    photoQueue.delete(id);
    photoBusy.add(id);
    photoSlots.get(id)?.wait(true);
    const img = h('img');
    let src = '';
    try {
      src = safeImageSrc(await (photoSlots.get(id)?.video ? videoImage(chat, id) : callBackend('originalImage', manual ? { chat, id } : { chat, id, thumbnail: true })));
      // Its size must be known before it goes into the list, or the list would jump.
      if (src) await new Promise((done, failed) => { img.onload = done; img.onerror = failed; img.src = src; });
    } catch { src = ''; }
    if (!opened || epoch !== chatEpoch || chat !== selectedChat) return;
    photoBusy.delete(id);
    // the list can have been drawn again meanwhile: the photo goes to the row that is there now
    const slot = photoSlots.get(id);
    if (!src) {
      photoFailed.add(id);
      slot?.wait(false);
      if (manual) showToast('Fotoğraf alınamadı. Telefonda kullanılabilirliğini kontrol edin.', 'error');
      return;
    }
    photoFailed.delete(id);
    // A very large original is not kept; the backend has its small version for the next drawing.
    if (src.length < 3e6) {
      photoCache.set(id, src);
      while (photoCache.size > PHOTO_CACHE) photoCache.delete(photoCache.keys().next().value!);
    }
    if (slot) {
      photoSlots.delete(id);
      const atBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 64;
      slot.show(img, src);
      if (atBottom && !inChatQuery) messagesEl.scrollTop = messagesEl.scrollHeight;
      // The next refresh brings the same small photo with the message: nothing to draw again then.
      const msg = activeMessages.find((m) => m.id === id);
      const item = renderedItems.find(({ row }) => row.dataset.msgId === id);
      if (!manual && msg && item) {
        msg.image = src;
        item.sig = msgContentSig(msg);
      }
    }
    if (manual) openLightbox(src, id);
  }

  function appendMessageRow(msg: MessageItem, lastDay: string, existing?: RenderedMsg['voice']): { day: string; isMatch: boolean; row: HTMLElement } {
    const day = formatDayLabel(msg.at);
    let nextDay = lastDay;
    if (day && day !== lastDay) {
      nextDay = day;
      messagesEl.append(h('div', 'wp-day-pill', day));
    }

    const kind = (msg.kind || 'text').toLowerCase();
    const isSticker = kind === 'sticker';
    const isVideo = kind === 'video' || kind === 'video_note';
    const imgSrc = safeImageSrc(msg.image) || (kind === 'image' || isSticker || isVideo ? safeImageSrc(msg.media) || photoCache.get(msg.id) || '' : '');
    if (isSticker && imgSrc) rememberSticker(imgSrc);

    const isMatch = Boolean(inChatQuery && fold([msg.file, msg.text].filter(Boolean).join(' ')).includes(inChatQuery));

    const row = h('div', 'wp-msg-row' + (msg.mine ? ' is-mine' : '') + (isMatch ? ' is-match' : ''));
    if (msg.id) row.dataset.msgId = msg.id;
    const bubble = h('div', 'wp-bubble' + (isSticker ? ' is-sticker' : ''));

    if (!msg.mine && activePreview?.group && !isSticker) {
      const senderLabel = messageSenderLabel(msg, '');
      if (senderLabel) {
        const senderEl = h('div', 'wp-msg-sender', senderLabel);
        senderEl.style.color = senderColorFor(senderLabel);
        senderEl.translate = false;
        bubble.append(senderEl);
      }
    }

    if (msg.quote) {
      bubble.append(h('div', 'wp-quote', h('strong', '', readableLabel(msg.quote.name, 'Yanıt')), linkedText(msg.quote.text)));
    }
    let voice: RenderedMsg['voice'];
    let micEl: HTMLElement | null = null;
    if (isSticker && imgSrc) {
      const img = h('img', 'wp-msg-sticker');
      img.src = imgSrc;
      img.alt = 'Çıkartma';
      bubble.append(img);
    } else if (kind === 'image' && imgSrc) {
      const img = h('img', 'wp-msg-img');
      img.src = imgSrc;
      img.alt = 'Görsel';
      img.addEventListener('click', () => openLightbox(imgSrc, msg.id));
      bubble.append(img);
    } else if (kind === 'image' || isSticker) {
      const label = h('span', '', 'Fotoğrafı yükle');
      const retry = h('button', 'wp-msg-card wp-load-photo', svgIcon('photo'), label);
      retry.type = 'button';
      const wait = (on: boolean) => {
        retry.disabled = on;
        label.textContent = on ? 'Fotoğraf yükleniyor…' : 'Fotoğrafı yükle';
      };
      const chat = selectedChat;
      retry.addEventListener('click', () => {
        if (!retry.disabled && chat && chat === selectedChat) void loadPhoto(msg.id, true);
      });
      bubble.append(retry);
      photoSlots.set(msg.id, {
        wait,
        show: (img, src) => {
          img.className = isSticker ? 'wp-msg-sticker' : 'wp-msg-img';
          img.alt = isSticker ? 'Çıkartma' : 'Görsel';
          img.addEventListener('click', () => openLightbox(src, msg.id));
          bubble.replaceChild(img, retry);
        },
      });
      if (photoBusy.has(msg.id)) wait(true);
      else if (msg.id && !msg.id.startsWith('me-') && !photoFailed.has(msg.id)) watchPhoto(row);
    } else if (kind === 'audio' || kind === 'voice' || kind === 'ptt') {
      bubble.classList.add('is-voice');
      voice = existing || buildAudioPlayer(selectedChat!, msg);
      micEl = voice.micEl;
      if (existing) {
        if (msg.mine) applyVoiceMicState(micEl, true, msg.status, isGroupChat());
        if (voicePreviews.has(existing.el)) audioObserver?.observe(existing.el);
      }
      bubble.append(voice.el);
    } else if (isVideo) {
      const chat = selectedChat;
      // a frame with a play sign from the start; the still picture goes into it when it is there
      const play = h('button', 'wp-play-video', svgIcon('play'));
      play.type = 'button';
      play.setAttribute('aria-label', 'Videoyu oynat');
      play.disabled = !msg.id || msg.id.startsWith('me-');
      play.addEventListener('click', () => {
        if (chat && chat === selectedChat && msg.id) openVideo(chat, msg.id);
      });
      const show = (img: HTMLImageElement) => {
        img.className = 'wp-video-still';
        img.alt = '';
        play.className = 'wp-play-video has-still';
        play.replaceChildren(img, svgIcon('play'));
      };
      if (imgSrc) {
        const img = h('img');
        img.src = imgSrc;
        show(img);
      } else if (!play.disabled) {
        const wait = (on: boolean) => { play.classList.toggle('is-loading', on); };
        photoSlots.set(msg.id, { video: true, wait, show });
        if (photoBusy.has(msg.id)) wait(true);
        else if (!photoFailed.has(msg.id)) watchPhoto(row);
      }
      bubble.append(play);
      if (msg.text) bubble.append(h('div', 'wp-msg-text', linkedText(msg.text)));
    } else if (kind === 'file' || kind === 'document') {
      const filename = h('span', 'wp-document-name', msg.file || msg.text || 'Belge');
      if (msg.file || msg.text) filename.setAttribute('translate', 'no');
      filename.dir = 'auto';
      bubble.append(h('div', 'wp-msg-card', svgIcon('doc'), filename));
      if (msg.file && msg.text && msg.text !== msg.file && msg.text !== msg.media)
        bubble.append(h('div', 'wp-msg-text', linkedText(msg.text)));
    } else if (kind === 'poll') {
      bubble.append(h('div', 'wp-msg-card', svgIcon('poll'), msg.text ? linkedText(msg.text) : h('span', '', 'Anket')));
    } else if (kind === 'contact') {
      bubble.append(h('div', 'wp-msg-card', svgIcon('contact'), msg.text ? linkedText(msg.text) : h('span', '', 'Kişi kartı')));
    } else if (kind === 'location') {
      bubble.append(h('div', 'wp-msg-card', svgIcon('chat'), msg.text ? linkedText(msg.text) : h('span', '', 'Konum')));
    } else if (kind === 'call') {
      bubble.append(h('div', 'wp-msg-card', svgIcon('chat'), h('span', '', msg.text || 'Arama')));
    }

    const cardKinds = ['video', 'video_note', 'file', 'document', 'poll', 'contact', 'location', 'call'];
    if (msg.text && !cardKinds.includes(kind)) {
      bubble.append(h('div', 'wp-msg-text', linkedText(msg.text)));
    } else if (!msg.text && !imgSrc && !isSticker && kind !== 'image' && !['audio', 'voice', 'ptt', ...cardKinds].includes(kind)) {
      bubble.append(h('div', 'wp-msg-text', `[${kind}]`));
    }

    const isGroup = isGroupChat();
    const st = normalizeStatus(msg.status);
    const tickEl = buildStatusTick(msg.mine, st, isGroup);
    const foot = h('div', 'wp-msg-foot', msg.pinned && svgIcon('pin'),
      msg.edited && h('span', 'wp-msg-edited', 'düzenlendi'), h('span', '', formatClock(msg.at)), tickEl);
    if (micEl && !msg.text) bubble.classList.add('voice-foot');
    bubble.append(foot);
    row.append(bubble);
    attachReactions(row, msg, selectedChat!);
    messagesEl.append(row);

    renderedItems.push({
      sig: msgContentSig(msg),
      status: st,
      mine: Boolean(msg.mine),
      group: isGroup,
      row,
      foot,
      tickEl,
      micEl,
      voice,
      day: nextDay,
    });

    return { day: nextDay, isMatch, row };
  }

  function syncTickInPlace(item: RenderedMsg, msg: MessageItem) {
    const nextStatus = normalizeStatus(msg.status);
    const nextMine = Boolean(msg.mine);
    const nextGroup = isGroupChat();
    if (nextStatus === item.status && nextMine === item.mine && nextGroup === item.group) return;
    item.status = nextStatus;
    item.mine = nextMine;
    item.group = nextGroup;
    const nextTick = buildStatusTick(msg.mine, nextStatus, nextGroup);
    if (item.tickEl && item.tickEl.parentNode === item.foot) {
      item.foot.removeChild(item.tickEl);
    }
    if (nextTick) item.foot.append(nextTick);
    item.tickEl = nextTick;
    if (item.micEl) applyVoiceMicState(item.micEl, nextMine, nextStatus, nextGroup);
  }

  function renderMessages(scrollToBottom: boolean, scrollToMatch = false) {
    const prevScrollTop = messagesEl.scrollTop;
    const wasNearBottom = messagesEl.scrollHeight - prevScrollTop - messagesEl.clientHeight < 64;
    // Messages that slid out of the window move the rest: keep the one being read where it is.
    const topOf = (row: HTMLElement) => row.offsetTop - messagesEl.offsetTop;
    const inSight = renderedItems.filter(({ row }) => topOf(row) + row.offsetHeight > prevScrollTop)
      .map(({ row }) => ({ id: row.dataset.msgId, top: topOf(row) }));
    const activeMatchId = !scrollToMatch && inChatMatchIndex >= 0 ? inChatMatches[inChatMatchIndex]?.dataset.msgId : undefined;
    // Sliding the 60-message window must not detach a playing voice note's controls.
    const voices = new Map(renderedItems.filter((item) => item.voice).map((item) => [item.row.dataset.msgId, item.voice]));
    audioObserver?.disconnect();
    photoObserver?.disconnect();
    photoSlots.clear();
    photoQueue.clear();
    renderedItems = [];
    inChatMatches = [];
    messagesEl.replaceChildren();

    if (activeAudioBtn?.isConnected === false && !activeMessages.some((msg) => voices.get(msg.id)?.el.contains(activeAudioBtn))) stopActiveAudio();
    if (!activeMessages.length) {
      messagesEl.append(h('div', 'wp-empty-list', 'Bu sohbette henüz mesaj yok.'));
      inChatMatchIndex = -1;
      syncInChatMatchHighlight(false);
      return;
    }

    let lastDay = '';

    for (const msg of activeMessages) {
      const res = appendMessageRow(msg, lastDay, voices.get(msg.id));
      lastDay = res.day;
      if (res.isMatch) inChatMatches.push(res.row);
    }

    if (!inChatQuery || !inChatMatches.length) {
      inChatMatchIndex = -1;
    } else if (scrollToMatch) {
      inChatMatchIndex = 0;
    } else {
      const kept = activeMatchId ? inChatMatches.findIndex((r) => r.dataset.msgId === activeMatchId) : -1;
      inChatMatchIndex = kept >= 0 ? kept : Math.min(Math.max(inChatMatchIndex, 0), inChatMatches.length - 1);
    }

    syncInChatMatchHighlight(scrollToMatch);
    if (!scrollToMatch || inChatMatchIndex < 0) {
      if (scrollToBottom || (!inChatQuery && wasNearBottom)) messagesEl.scrollTop = messagesEl.scrollHeight;
      else {
        const rows = new Map(renderedItems.map(({ row }) => [row.dataset.msgId, row]));
        const anchor = inSight.find(({ id }) => id && rows.has(id));
        messagesEl.scrollTop = prevScrollTop + (anchor ? topOf(rows.get(anchor.id)!) - anchor.top : 0);
      }
    }
  }

  function applyMessages(nextMessages: MessageItem[], scrollToBottom: boolean) {
    if (!inChatQuery && renderedItems.length > 0 && nextMessages.length >= renderedItems.length) {
      let prefixMatches = true;
      for (let i = 0; i < renderedItems.length; i++) {
        if (msgContentSig(nextMessages[i]) !== renderedItems[i].sig) {
          prefixMatches = false;
          break;
        }
      }
      if (prefixMatches) {
        const prevScrollTop = messagesEl.scrollTop;
        const wasNearBottom = messagesEl.scrollHeight - prevScrollTop - messagesEl.clientHeight < 64;
        for (let i = 0; i < renderedItems.length; i++) {
          syncTickInPlace(renderedItems[i], nextMessages[i]);
        }
        const hadNew = nextMessages.length > renderedItems.length;
        if (hadNew) {
          let lastDay = renderedItems[renderedItems.length - 1]?.day || '';
          for (let i = renderedItems.length; i < nextMessages.length; i++) {
            const res = appendMessageRow(nextMessages[i], lastDay);
            lastDay = res.day;
          }
        }
        activeMessages = nextMessages;
        if (hadNew) {
          if (scrollToBottom || wasNearBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
          else messagesEl.scrollTop = prevScrollTop;
        } else if (scrollToBottom) {
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
        return;
      }
    }

    activeMessages = nextMessages;
    renderMessages(scrollToBottom);
  }

  // ── Data Loading ──
  async function refreshList(showErrors: boolean) {
    const req = ++listReq;
    try {
      const directoryFilter = activeFilter === 'communities' || activeFilter === 'groups';
      if (directoryFilter && showErrors && !filteredChats().length) {
        chatListEl.replaceChildren(h('div', 'wp-empty-list', 'Gruplar yükleniyor…'));
      }
      const res = await callBackend('list', { directory: true });
      if (req !== listReq || !opened) return;
      if (showErrors && directoryFilter && res?.directoryUnavailable) {
        showToast('Topluluk bilgileri alınamadı. Bilinen sohbetler gösteriliyor.', 'error');
      }
      const wasConnected = connected;
      if (res?.connected === false) {
        let transient = Boolean(res?.reconnecting);
        if (!transient && typeof api?.whatsappLiveState === 'function') {
          try {
            const st = await api.whatsappLiveState();
            if (req !== listReq || !opened) return;
            if (st && ['connecting', 'starting', 'error'].includes(st.link)) transient = true;
          } catch {}
        }
        connected = false;
        if (transient) {
          saveCurrentDraft();
          if (!selectedChat && !chats.length) disconnectedEl.hidden = false;
          else if (wasConnected || showErrors) showToast('WhatsApp bağlantısı geçici olarak kesildi, yeniden bağlanılıyor…', 'error');
        } else {
          resetChat();
          disconnectedEl.hidden = false;
        }
        return;
      }
      connected = true;
      disconnectedEl.hidden = true;
      chats = Array.isArray(res?.chats) ? res.chats : [];
      listState = 'ready';
      renderChatList();
      if (selectedChat) {
        const updated = chats.find((c) => c.chat === selectedChat);
        if (updated) activePreview = { ...activePreview, ...updated };
        renderConversationShell();
        if (!wasConnected) void loadConversation(selectedChat, false);
      }
    } catch (err: any) {
      if (req !== listReq || !opened) return;
      if (listState !== 'ready') listState = 'error';
      renderChatList();
      if (showErrors) showToast(err?.message || 'Sohbet listesi yüklenemedi.', 'error');
    }
  }

  async function loadConversation(chat: string, scrollBottom: boolean, fast = false) {
    const req = ++convReq;
    try {
      const res = await callBackend('conversation', fast ? { chat, fast } : { chat });
      if (req !== convReq || !opened || selectedChat !== chat) return;
      const { messages, ...preview } = res || {};
      activePreview = { ...(chats.find((c) => c.chat === chat) || { chat }), ...preview, chat };
      const nextMessages = Array.isArray(messages) ? messages : [];
      conversationLoaded = true;
      renderConversationShell();
      applyMessages(nextMessages, scrollBottom);
      if (selectionMode) {
        for (const id of selection) if (!nextMessages.some((m: MessageItem) => m.id === id)) selection.delete(id);
        syncSelection();
      }
    } catch (err: any) {
      if (req !== convReq || !opened) return;
      showToast(err?.message || 'Sohbet yüklenemedi.', 'error');
      if (conversationLoaded || selectedChat !== chat) return;
      const retry = h('button', 'wp-dialog-btn', 'Tekrar dene');
      retry.type = 'button';
      retry.addEventListener('click', () => {
        showConversationLoading();
        void loadConversation(chat, true);
      });
      messagesEl.replaceChildren(h('div', 'wp-empty-list', h('div', '', 'Mesajlar yüklenemedi.'), retry));
    }
  }
  function showConversationLoading() {
    conversationLoaded = false;
    messagesEl.replaceChildren(h('div', 'wp-empty-list', 'Mesajlar yükleniyor…'));
  }

  // Throttle without resetting the timer on every message in a busy group.
  function scheduleChatRefresh() {
    if (!opened || changeTimer) return;
    changeTimer = window.setTimeout(() => {
      changeTimer = 0;
      if (!opened) return;
      if (selectedChat) void loadConversation(selectedChat, false, true);
      void refreshList(false);
    }, 90);
  }

  function scheduleReceiptRefresh() {
    if (!opened || !connected || !selectedChat) return;
    const targetChat = selectedChat;
    window.clearTimeout(receiptTimer);
    receiptTimer = window.setTimeout(() => {
      receiptTimer = 0;
      if (opened && connected && selectedChat === targetChat) {
        void loadConversation(targetChat, false);
      }
    }, RECEIPT_DEBOUNCE_MS);
  }

  async function selectChat(chat: string) {
    if (chat !== selectedChat) {
      saveCurrentDraft();
      if (pastedPhoto) setPhoto(null);
      chatEpoch++;
      endSelection();
      setReply();
      clearInChatSearch(false);
      closePopovers();
      window.clearTimeout(receiptTimer);
      receiptTimer = 0;
      stopVoiceRecording(true);
      stopActiveAudio();
      audioObserver?.disconnect();
      releasePhotos();
      closeModal();
      composerInput.value = unsentText.get(chat) || '';
      resizeInput();
      syncComposerButton();
      activeMessages = [];
      renderedItems = [];
      showConversationLoading();
    }
    selectedChat = chat;
    activePreview = chats.find((c) => c.chat === chat) || { chat };
    root.dataset.view = 'chat';
    renderChatList();
    renderConversationShell();
    await loadConversation(chat, true);
    if (!opened || !connected || selectedChat !== chat) return;
    void callBackend('read', { chat })
      .then(() => {
        const target = chats.find((c) => c.chat === chat);
        if (target && target.unread) {
          target.unread = 0;
          renderChatList();
        }
      })
      .catch(() => {});
  }

  async function refreshAll(showErrors: boolean) {
    await Promise.all([
      refreshList(showErrors),
      connected && selectedChat ? loadConversation(selectedChat, false) : undefined,
    ]);
  }

  function closePopovers() {
    stickerScroll?.disconnect();
    attachMenu.hidden = true;
    pickerEl.hidden = true;
    if (!ctxMenu.hidden) returnFocus(ctxMenu);
    ctxMenu.hidden = true;
    ctxMenu.classList.remove('wp-reactions');
    ctxMenu.classList.remove('wp-full-menu');
  }

  root.addEventListener('click', () => closePopovers());
  // On the document and before the page's own Escape: that one closes the whole island, and a click on
  // plain text leaves the focus outside the panel.
  /** Tab goes round inside the open window, never to the panel behind it. */
  function keepTabInside(ev: KeyboardEvent) {
    const all = Array.from(modalBackdrop.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, video[controls], [tabindex]'))
      .filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') && el.getClientRects().length > 0);
    const at = all.indexOf(document.activeElement as HTMLElement);
    const inside = modalBackdrop.contains(document.activeElement);
    if (all.length && inside && at !== (ev.shiftKey ? 0 : all.length - 1) && (at >= 0 || document.activeElement !== modalBackdrop)) return;
    ev.preventDefault();
    (all[ev.shiftKey ? all.length - 1 : 0] || modalBackdrop).focus();
  }

  function onEscape(ev: KeyboardEvent) {
    if (!['Escape', 'Tab'].includes(ev.key) || ev.isComposing) return;
    const at = document.activeElement;
    if (at && at !== document.body && !root.contains(at)) return;
    if (ev.key === 'Tab') {
      if (!modalBackdrop.hidden) keepTabInside(ev);
      return;
    }
    if (!modalBackdrop.hidden) {
      if (!modalEscape?.()) closeModal();
    } else if (!ctxMenu.hidden || !pickerEl.hidden || !attachMenu.hidden) closePopovers();
    else if (selectionMode) endSelection();
    else if (pastedPhoto) { setPhoto(null); composerInput.focus(); }
    else if (reply) setReply();
    else if (inChatSearchOpen) {
      clearInChatSearch(true);
      inChatSearchBtn.focus();
    } else return;
    ev.preventDefault();
    ev.stopPropagation();
  }

  // Responsive compact detection when compact arg isn't forced
  let forcedCompact: boolean | undefined;
  const resizeObserver = new ResizeObserver(() => {
    if (!opened || forcedCompact !== undefined) return;
    const w = root.clientWidth;
    if (w > 0) {
      const next = w < 620;
      if (next !== compactMode) {
        compactMode = next;
        root.dataset.compact = compactMode ? '1' : '0';
      }
    }
  });

  root.append(rail, sidebar, mainPane, ctxMenu, modalBackdrop, disconnectedEl, toastEl, fileInput);

  function open(chat?: string, compact?: boolean) {
    opened = true;
    forcedCompact = compact;
    compactMode = compact !== undefined ? compact : root.clientWidth > 0 && root.clientWidth < 620;
    root.dataset.compact = compactMode ? '1' : '0';
    prefs = loadPrefs();
    renderChips();
    updateArchiveButtons();
    resizeObserver.observe(root);
    document.removeEventListener('mic-privacy-off', onMicPrivacyOff);
    document.addEventListener('mic-privacy-off', onMicPrivacyOff);
    document.addEventListener('keydown', onEscape, true);
    document.addEventListener('paste', onPaste);

    if (unsubReceipt) {
      try {
        unsubReceipt();
      } catch {}
      unsubReceipt = null;
    }
    unsubChanges?.();
    unsubChanges = api?.onWhatsappChatChange?.(scheduleChatRefresh);
    if (typeof api?.onWhatsappReceipt === 'function') {
      const unsub = api.onWhatsappReceipt(() => {
        scheduleReceiptRefresh();
      });
      if (typeof unsub === 'function') unsubReceipt = unsub;
    }

    window.clearInterval(refreshTimer);
    refreshTimer = window.setInterval(() => {
      if (opened && !document.hidden) void refreshAll(false);
    }, REFRESH_MS);

    if (chat) {
      void selectChat(chat);
      void refreshList(true);
    } else {
      root.dataset.view = 'list';
      renderChatList();
      renderConversationShell();
      void refreshList(true);
    }
  }

  function resetChat() {
    saveCurrentDraft();
    if (pastedPhoto) setPhoto(null);
    chatEpoch++;
    endSelection();
    setReply();
    clearInChatSearch(false);
    convReq++;
    window.clearTimeout(receiptTimer);
    receiptTimer = 0;
    selectedChat = activePreview = null;
    listState = 'loading';
    chats = [];
    activeMessages = [];
    renderedItems = [];
    composerInput.value = '';
    resizeInput();
    syncComposerButton();
    messagesEl.replaceChildren();
    root.dataset.view = 'list';
    stopVoiceRecording(true);
    stopActiveAudio();
    audioObserver?.disconnect();
    releasePhotos();
    listened.clear();
    audioCache.clear();
    closeModal();
    closePopovers();
    renderChatList();
    renderConversationShell();
  }

  function close() {
    opened = false;
    unsubChanges?.();
    unsubChanges = undefined;
    window.clearTimeout(changeTimer);
    changeTimer = 0;
    listReq++;
    document.removeEventListener('mic-privacy-off', onMicPrivacyOff);
    document.removeEventListener('keydown', onEscape, true);
    document.removeEventListener('paste', onPaste);
    if (unsubReceipt) {
      try {
        unsubReceipt();
      } catch {}
      unsubReceipt = null;
    }
    window.clearInterval(refreshTimer);
    window.clearTimeout(receiptTimer);
    window.clearTimeout(toastTimer);
    refreshTimer = 0;
    receiptTimer = 0;
    resizeObserver.disconnect();
    resetChat();
    toastEl.hidden = true;
  }

  function setCompact(next: boolean) {
    forcedCompact = next;
    compactMode = next;
    root.dataset.compact = next ? '1' : '0';
    // the narrow view shows one pane: keep the open chat (and its draft) in sight
    if (next && selectedChat) root.dataset.view = 'chat';
    closePopovers();
  }

  return { root, open, close, setCompact };
}
