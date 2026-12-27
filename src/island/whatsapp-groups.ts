// Charles Island — WhatsApp Group & Community Info Modal

export type GroupMember = {
  /** The backend's own key for this member; it is sent back, never shown. */
  id?: string;
  me?: boolean;
  name?: string;
  phone?: string;
  admin?: boolean;
  owner?: boolean;
};

export type GroupChild = {
  chat: string;
  name?: string;
  announcement?: boolean;
  joined?: boolean;
};

export type GroupParent = {
  chat: string;
  name?: string;
};

export type GroupLibraryMessage = {
  id: string;
  text?: string;
  kind?: string;
  media?: string;
  file?: string;
  image?: string;
  at?: number;
  mine?: boolean;
  name?: string;
};

export type GroupLibraryPage = {
  messages: GroupLibraryMessage[];
  next?: string;
  partial?: boolean;
};

export type GroupLinkMatch = {
  raw: string;
  href: string;
};

export type GroupInfoData = {
  chat?: string;
  name?: string;
  description?: string;
  createdAt?: number | string;
  owner?: string;
  avatar?: string;
  community?: boolean;
  announcement?: boolean;
  parent?: GroupParent;
  children?: GroupChild[];
  childrenPending?: boolean;
  members?: GroupMember[];
  memberCount?: number;
  membersUnavailable?: boolean;
  /** What this account is in the group; missing when it is not known. */
  mine?: { admin: boolean; owner: boolean };
  locked?: boolean;
  announceOnly?: boolean;
  canAdd?: boolean;
  // one-to-one chats only
  phone?: string;
  about?: string;
  verifiedName?: string;
  blocked?: boolean;
};

export type ManageOp = 'leave' | 'inviteLink' | 'resetInvite' | 'add' | 'remove' | 'promote' | 'demote' | 'name' | 'description';

export type ShowGroupInfoOptions = {
  chat: string;
  /** A one-to-one chat: the same window shows the person. */
  contact?: boolean;
  backdrop: HTMLElement;
  close: () => void;
  load: (chat: string, opts?: { refresh?: boolean }) => Promise<any>;
  select: (chat: string) => void;
  library?: (chat: string, cursor?: string) => Promise<GroupLibraryPage>;
  links: (text: string) => GroupLinkMatch[];
  /** The text with its web links clickable, as in the conversation. */
  linked?: (text: string) => HTMLElement;
  openLink?: (href: string) => void;
  /** The small picture of a photo, or a still of a video. */
  thumbnail?: (chat: string, id: string, video: boolean) => Promise<string | null>;
  saveMenu?: (chat: string, id: string, photo: boolean) => void;
  playVideo?: (stage: HTMLElement, chat: string, id: string) => () => void;
  preview?: (chat: string, id: string) => Promise<string>;
  locate?: (chat: string, id: string) => void;
  manage?: (chat: string, op: ManageOp, args?: { member?: string; phones?: string[]; value?: string }) => Promise<any>;
  /** Opens the one-to-one chat with a member. */
  message?: (chat: string, member: string) => Promise<void>;
  /** Blocking is confirmed by the main process. */
  block?: (chat: string, on: boolean) => Promise<any>;
  /** The known one-to-one chats, to pick new members from. */
  people?: () => Array<{ name: string; phone: string }>;
  copy?: (text: string) => Promise<unknown>;
  notify?: (text: string, type: 'error' | 'ok') => void;
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const SAFE_AVATAR_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const AVATAR_COLORS = ['#1d6b57', '#2b5f8a', '#6b4c9a', '#8c5a2b', '#2f6f73', '#8a3d56', '#4a6b35'];

const ICONS: Record<string, string> = {
  back: 'M15 6l-6 6 6 6',
  x: 'M6 6l12 12M18 6L6 18',
  search: 'M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5',
  chevronRight: 'M9 6l6 6-6 6',
  community: 'M12 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM5.5 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM18.5 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM3 19a4 4 0 0 1 5-3.8M16 15.2a4 4 0 0 1 5 3.8M8 20a4 4 0 0 1 8 0',
  announcement: 'M4 11v2a2 2 0 0 0 2 2h1.5l5.5 3.5V5.5L7.5 9H6a2 2 0 0 0-2 2zM16 9.5a4 4 0 0 1 0 5M18.5 7a7.5 7.5 0 0 1 0 10',
  group: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM16.5 11.5a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6zM3.5 19.5a5.5 5.5 0 0 1 11 0M14.5 19.5a4.5 4.5 0 0 1 6 0',
  refresh: 'M19 12a7 7 0 1 1-2.1-5M19.5 4.5V9H15',
  media: 'M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11zM8.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM5 17l4.5-4.5 3 3 2.5-2.5L19 17',
  file: 'M7 3.5h6.5L18.5 8.5V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5zM13.5 3.5V8.5H18.5',
  link: 'M10 14a3.5 3.5 0 0 1 0-5l2-2a3.5 3.5 0 0 1 5 5l-1 1M14 10a3.5 3.5 0 0 1 0 5l-2 2a3.5 3.5 0 0 1-5-5l1-1',
  video: 'M4.5 7.5A2 2 0 0 1 6.5 5.5h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-9zM15.5 10l4-2.5v9l-4-2.5',
  play: 'M8 5.5v13l10.5-6.5z',
  audio: 'M9 17.5a2.5 2.5 0 1 1-2-2.45V7.5l10-2v9.55a2.5 2.5 0 1 1-2-2.45V8.4l-6 1.2v7.9z',
  sticker: 'M6 4h12a2 2 0 0 1 2 2v7.5L13.5 20H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM13.5 20v-4.5A2 2 0 0 1 15.5 13.5H20',
  locate: 'M12 4v3M12 17v3M4 12h3M17 12h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  external: 'M14 5h5v5M19 5l-8 8M10 7H6.5A1.5 1.5 0 0 0 5 8.5v9A1.5 1.5 0 0 0 6.5 19h9a1.5 1.5 0 0 0 1.5-1.5V14',
  pencil: 'M4.5 19.5l1-4L16 5l3 3L8.5 18.5l-4 1zM13.5 7.5l3 3',
  addUser: 'M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3.5 19.5a6.5 6.5 0 0 1 13 0M18.5 8v6M15.5 11h6',
  chat: 'M12 4.5a7.5 7.5 0 0 0-6.6 11L4.5 19.5l4-.9A7.5 7.5 0 1 0 12 4.5z',
  shield: 'M12 3.5l7 2.5v5.5c0 4.3-2.9 7.4-7 9-4.1-1.6-7-4.7-7-9V6l7-2.5zM9 12l2 2 4-4',
  removeUser: 'M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3.5 19.5a6.5 6.5 0 0 1 13 0M15.5 11h6',
  exit: 'M10 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H10M15 8l4 4-4 4M19 12H10',
  block: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM6.4 6.4l11.2 11.2',
  copy: 'M9 9h9.5v10.5H9zM15 9V4.5H5.5V15H9',
  check: 'M5 12.5l4.5 4.5L19 7.5',
};

const NAME_MAX = 25;
const DESCRIPTION_MAX = 2048;
const INVITE_RE = /^https:\/\/chat\.whatsapp\.com\/[^\s"'<>]+$/;

let activeRequestToken = 0;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  for (const child of children) {
    if (child !== null && child !== undefined && child !== false) el.append(child);
  }
  return el;
}

function svgIcon(name: string, cls = ''): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name] || '');
  svg.append(path);
  return svg;
}

/** Written by people: never put into the interface language. */
function asWritten<T extends HTMLElement>(el: T): T {
  el.translate = false;
  return el;
}

function digitsOf(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\D/g, '') : '';
}

/** A typed number with its country code as plain digits; '' when it is no such number. */
function typedPhone(text: string): string {
  if (!/^[+\d\s().-]+$/.test(text)) return '';
  const digits = digitsOf(text).replace(/^00/, '');
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : '';
}

function errorText(err: any, fallback: string): string {
  return (err && typeof err.message === 'string' && err.message.trim()) || fallback;
}

function safeAvatarSrc(src: unknown): string {
  if (typeof src !== 'string') return '';
  const trimmed = src.trim();
  return SAFE_AVATAR_RE.test(trimmed) ? trimmed : '';
}

function safeImageSrc(src: unknown): string {
  if (typeof src !== 'string') return '';
  const trimmed = src.trim();
  return SAFE_IMAGE_RE.test(trimmed) ? trimmed : '';
}

function safeHttpHref(href: unknown): string {
  if (typeof href !== 'string') return '';
  const trimmed = href.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
  } catch {
    return '';
  }
  return '';
}

/** Dates and sorting follow the interface language. */
const dateLocale = () => (document.documentElement?.lang || 'tr').replace(/^en$/, 'en-GB');

function formatShortDate(at: number | undefined): string {
  const ms = toMs(at);
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDateTime(at: number | undefined): string {
  const ms = toMs(at);
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleString(dateLocale(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function monthGroupKey(at: number | undefined): { key: string; label: string; sortAt: number } {
  const ms = toMs(at);
  if (!ms) return { key: 'unknown', label: 'Tarihsiz', sortAt: 0 };
  const d = new Date(ms);
  const year = d.getFullYear();
  const month = d.getMonth();
  const raw = d.toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });
  const label = raw ? raw[0].toLocaleUpperCase(dateLocale()) + raw.slice(1) : `${month + 1}/${year}`;
  return { key: `${year}-${String(month + 1).padStart(2, '0')}`, label, sortAt: year * 100 + month };
}

function formatCount(count: number, hasMore: boolean): string {
  return hasMore ? `${count}+` : String(count);
}

function normalizeKind(kind: unknown): string {
  return typeof kind === 'string' ? kind.trim().toLowerCase() : '';
}

function isMediaKind(msg: GroupLibraryMessage): boolean {
  const k = normalizeKind(msg.kind);
  if (['image', 'photo', 'sticker', 'video', 'video_note', 'gif', 'audio', 'voice', 'ptt'].includes(k)) return true;
  return !k && Boolean(safeImageSrc(msg.image));
}

function canPreviewKind(msg: GroupLibraryMessage): boolean {
  const k = normalizeKind(msg.kind);
  if (k === 'image' || k === 'photo' || k === 'sticker') return true;
  return !k && Boolean(safeImageSrc(msg.image));
}

// By kind only: `media` is a label that locations, contacts and polls have too.
function isDocKind(msg: GroupLibraryMessage): boolean {
  return ['document', 'file', 'pdf', 'doc'].includes(normalizeKind(msg.kind));
}

// `media` is the general label ("Belge"). Without a caption the file name may only be in `text`.
function docTitle(msg: GroupLibraryMessage): string {
  return msg.file || msg.text || msg.media || 'Belge';
}

function mediaKindMeta(msg: GroupLibraryMessage): { icon: string; label: string } {
  const k = normalizeKind(msg.kind);
  if (k === 'sticker') return { icon: 'sticker', label: 'Çıkartma' };
  if (k === 'video' || k === 'video_note' || k === 'gif') return { icon: 'video', label: k === 'gif' ? 'GIF' : 'Video' };
  if (k === 'audio' || k === 'voice' || k === 'ptt') return { icon: 'audio', label: 'Ses' };
  return { icon: 'media', label: 'Fotoğraf' };
}

function normalizeLibraryMessage(raw: any): GroupLibraryMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = normalizeText(raw.id);
  if (!id) return null;
  const atMs = toMs(raw.at);
  return {
    id,
    text: normalizeText(raw.text) || undefined,
    kind: normalizeKind(raw.kind) || undefined,
    media: normalizeText(raw.media) || undefined,
    file: normalizeText(raw.file) || undefined,
    image: safeImageSrc(raw.image) || undefined,
    at: atMs || undefined,
    mine: Boolean(raw.mine),
    name: personLabel(raw.name) || undefined,
  };
}

function initialsOf(name: string): string {
  const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function colorFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function makeAvatarEl(label: string, seed: string, avatar?: string, cls = 'wp-avatar'): HTMLElement {
  const box = h('div', cls);
  const safe = safeAvatarSrc(avatar);
  if (safe) {
    const img = h('img');
    img.src = safe;
    img.alt = '';
    box.append(img);
  } else {
    box.style.background = colorFor(seed || label || 'group');
    box.textContent = initialsOf(label || seed);
  }
  return box;
}

function toMs(at: number | string | undefined): number {
  if (typeof at === 'number' && Number.isFinite(at) && at > 0) return at < 1e12 ? at * 1000 : at;
  if (typeof at === 'string' && at.trim()) {
    const num = Number(at);
    if (Number.isFinite(num) && num > 0) return num < 1e12 ? num * 1000 : num;
    const parsed = Date.parse(at);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function formatCreatedAt(at: number | string | undefined): string {
  const ms = toMs(at);
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' });
}

function normalizeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const JID_RE = /^([^@\s]+)@(g\.us|s\.whatsapp\.net|c\.us|lid|newsletter|broadcast)$/i;

/** A person's name, or a phone number for an address. A LID is an internal number and is never shown. */
function personLabel(value: unknown): string {
  const text = normalizeText(value);
  const jid = JID_RE.exec(text);
  if (!jid) return text;
  const phone = /^(\d+)(?:\.\d+)?(?::\d+)?$/.exec(jid[1]);
  return phone && /^(s\.whatsapp\.net|c\.us)$/i.test(jid[2]) ? '+' + phone[1] : 'WhatsApp kişisi';
}

/** A group's name; its address is no name (an old one even holds its founder's phone number). */
function groupLabel(value: unknown, fallback: string): string {
  const text = normalizeText(value);
  return text && !JID_RE.test(text) ? text : fallback;
}

function sortMembers(members: GroupMember[]): GroupMember[] {
  return [...members].sort((a, b) => {
    const rankA = a.owner ? 0 : a.admin ? 1 : 2;
    const rankB = b.owner ? 0 : b.admin ? 1 : 2;
    if (rankA !== rankB) return rankA - rankB;
    const nameA = normalizeText(a.name || a.phone);
    const nameB = normalizeText(b.name || b.phone);
    return nameA.localeCompare(nameB, dateLocale(), { sensitivity: 'base' });
  });
}

function normalizeInfo(raw: any, fallbackChat: string): GroupInfoData {
  const data = raw && typeof raw === 'object' ? raw : {};
  const parentRaw = data.parent && typeof data.parent === 'object' ? data.parent : null;
  const parentChat = parentRaw ? normalizeText(parentRaw.chat) : '';
  const children: GroupChild[] = Array.isArray(data.children)
    ? data.children
        .filter((item: any) => item && typeof item === 'object' && normalizeText(item.chat))
        .map((item: any) => ({
          chat: normalizeText(item.chat),
          name: normalizeText(item.name),
          announcement: Boolean(item.announcement),
          joined: Boolean(item.joined),
        }))
    : [];
  const members: GroupMember[] = Array.isArray(data.members)
    ? data.members
        .filter((item: any) => item && typeof item === 'object')
        .map((item: any) => ({
          id: normalizeText(item.id),
          me: Boolean(item.me),
          name: personLabel(item.name),
          phone: personLabel(item.phone),
          admin: Boolean(item.admin),
          owner: Boolean(item.owner),
        }))
    : [];
  const count =
    typeof data.memberCount === 'number' && Number.isFinite(data.memberCount) && data.memberCount >= 0
      ? Math.floor(data.memberCount)
      : members.length;

  return {
    chat: normalizeText(data.chat) || fallbackChat,
    name: normalizeText(data.name),
    description: normalizeText(data.description),
    createdAt: data.createdAt,
    owner: personLabel(data.owner),
    avatar: typeof data.avatar === 'string' ? data.avatar : undefined,
    community: Boolean(data.community),
    announcement: Boolean(data.announcement),
    parent: parentChat ? { chat: parentChat, name: normalizeText(parentRaw.name) } : undefined,
    children,
    childrenPending: Boolean(data.childrenPending),
    members: sortMembers(members),
    memberCount: count,
    membersUnavailable: Boolean(data.membersUnavailable),
    mine: data.mine && typeof data.mine === 'object'
      ? { admin: Boolean(data.mine.admin || data.mine.owner), owner: Boolean(data.mine.owner) }
      : undefined,
    locked: typeof data.locked === 'boolean' ? data.locked : undefined,
    announceOnly: Boolean(data.announceOnly),
    canAdd: data.canAdd === true,
  };
}

function normalizeContact(raw: any, fallbackChat: string): GroupInfoData {
  const phone = personLabel(raw.phone);
  return {
    chat: normalizeText(raw.chat) || fallbackChat,
    name: personLabel(raw.name),
    phone: /^\d{7,15}$/.test(phone) ? '+' + phone : phone,
    about: normalizeText(raw.about),
    verifiedName: normalizeText(raw.verifiedName),
    avatar: typeof raw.avatar === 'string' ? raw.avatar : undefined,
    blocked: typeof raw.blocked === 'boolean' ? raw.blocked : undefined,
  };
}

type LibraryTab = 'media' | 'docs' | 'links';
type ModalView = 'info' | 'media';

type LibraryLinkItem = {
  msg: GroupLibraryMessage;
  raw: string;
  href: string;
  host: string;
};

type LibraryState = {
  items: GroupLibraryMessage[];
  byId: Map<string, GroupLibraryMessage>;
  next?: string;
  partial: boolean;
  loading: boolean;
  loaded: boolean;
  error: string;
  previews: Map<string, string>;
};

function createLibraryState(): LibraryState {
  return {
    items: [],
    byId: new Map(),
    next: undefined,
    partial: false,
    loading: false,
    loaded: false,
    error: '',
    previews: new Map(),
  };
}

function groupByMonth<T>(items: T[], getAt: (item: T) => number | undefined): Array<{ key: string; label: string; items: T[] }> {
  const groups = new Map<string, { key: string; label: string; sortAt: number; items: T[] }>();
  for (const item of items) {
    const meta = monthGroupKey(getAt(item));
    let bucket = groups.get(meta.key);
    if (!bucket) {
      bucket = { key: meta.key, label: meta.label, sortAt: meta.sortAt, items: [] };
      groups.set(meta.key, bucket);
    }
    bucket.items.push(item);
  }
  return Array.from(groups.values())
    .sort((a, b) => b.sortAt - a.sortAt)
    .map(({ key, label, items: list }) => ({ key, label, items: list }));
}

/** For searching: "İ", "I", "ı" and "i" count as the same letter. */
function fold(text: string): string {
  return text.toLowerCase().replace(/\u0307/g, '').replace(/ı/g, 'i');
}

export function showGroupInfo({
  chat,
  contact = false,
  backdrop,
  close,
  load,
  select,
  library,
  links,
  linked,
  openLink,
  preview,
  playVideo,
  thumbnail,
  saveMenu,
  locate,
  manage,
  message,
  block,
  people,
  copy,
  notify,
}: ShowGroupInfoOptions): () => boolean {
  const initialChat = normalizeText(chat);
  if (!initialChat || !backdrop) return () => false;

  const historyStack: string[] = [];
  let currentChat = initialChat;
  let currentInfo: GroupInfoData | null = null;
  let activeView: ModalView = 'info';
  let activeTab: LibraryTab = 'media';
  let libState = createLibraryState();
  let libSlot: HTMLElement | null = null;
  let lightboxEl: HTMLElement | null = null;
  let lightboxFrom: HTMLElement | null = null;
  let previewSeq = 0;
  let memberQuery = '';
  let memberSearch: HTMLInputElement | null = null;
  let childrenRefreshBtn: HTMLButtonElement | null = null;
  let memberList: HTMLElement | null = null;
  let blockBtn: HTMLButtonElement | null = null;
  const memberRows = new Map<string, HTMLElement>();

  type EditField = 'name' | 'description';
  let editing: EditField | null = null;
  const editSlots: Partial<Record<EditField, { slot: HTMLElement; opener: HTMLElement }>> = {};

  /** Menus, forms and confirmations over the page, the last one on top. */
  type Layer = { el: HTMLElement; from: HTMLElement | null };
  let layers: Layer[] = [];

  const pageTitle = contact ? 'Kişi bilgisi' : 'Grup bilgisi';
  const modal = h('div', 'wp-modal wp-grp-modal');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', pageTitle);

  const backBtn = h('button', 'wp-icon-btn wp-grp-back', svgIcon('back'));
  backBtn.type = 'button';

  const titleEl = h('span', 'wp-grp-title', pageTitle);

  const closeBtn = h('button', 'wp-icon-btn wp-grp-close', svgIcon('x'));
  closeBtn.type = 'button';
  closeBtn.title = 'Kapat';
  closeBtn.setAttribute('aria-label', 'Kapat');

  const headLeft = h('div', 'wp-grp-head-left', backBtn, titleEl);
  const head = h('div', 'wp-modal-head wp-grp-head', headLeft, closeBtn);
  const body = h('div', 'wp-modal-body wp-scroll wp-grp-body');

  modal.append(head, body);
  backdrop.replaceChildren(modal);
  backdrop.hidden = false;
  if (document.activeElement) closeBtn.focus();

  const isStillActive = (token: number): boolean =>
    token === activeRequestToken && !backdrop.hidden && backdrop.firstChild === modal;

  const focusOn = (el?: HTMLElement | null) => {
    if (document.activeElement) (el?.isConnected ? el : closeBtn).focus({ preventScroll: true });
  };

  /** Only what is on top can be reached, with the keyboard too. */
  const syncInert = () => {
    const over = [...layers.map((layer) => layer.el), ...(lightboxEl ? [lightboxEl] : [])];
    head.inert = body.inert = over.length > 0;
    over.forEach((el, i) => { el.inert = i < over.length - 1; });
  };

  const openLayer = (cls: string, content: HTMLElement, from: HTMLElement | null): Layer => {
    const layer: Layer = { el: h('div', 'wp-grp-layer ' + cls, content), from };
    layer.el.addEventListener('click', (ev) => {
      if (ev.target === layer.el) closeLayer(layer);
    });
    layers.push(layer);
    modal.append(layer.el);
    syncInert();
    return layer;
  };

  const isOpen = (layer: Layer) => layers.includes(layer);

  /** Closes a layer and all that was opened from it. */
  function closeLayer(layer: Layer) {
    const at = layers.indexOf(layer);
    if (at < 0) return;
    const focused = document.activeElement;
    const hadFocus = Boolean(focused && (focused === document.body || modal.contains(focused)));
    for (const gone of layers.splice(at)) gone.el.remove();
    syncInert();
    if (hadFocus) focusOn(layer.from);
  }

  const errorLine = () => {
    const el = h('div', 'wp-grp-error');
    el.setAttribute('role', 'alert');
    el.hidden = true;
    return el;
  };

  /** Runs one request for the open page. A second click while waiting does nothing, and an answer that
   *  comes after the page changed is dropped. */
  async function runTask<T>(btn: HTMLElement, error: HTMLElement, shown: () => boolean, task: () => Promise<T>, done: (result: T) => void) {
    if (btn.getAttribute('aria-disabled') === 'true') return;
    const token = activeRequestToken;
    // Not `disabled`: that would drop the keyboard focus while waiting.
    btn.setAttribute('aria-disabled', 'true');
    error.hidden = true;
    try {
      const result = await task();
      if (!isStillActive(token)) return;
      btn.setAttribute('aria-disabled', 'false');
      done(result);
    } catch (err: any) {
      if (!isStillActive(token)) return;
      btn.setAttribute('aria-disabled', 'false');
      const text = errorText(err, 'İşlem tamamlanamadı.');
      if (shown()) {
        error.textContent = text;
        error.hidden = false;
      } else notify?.(text, 'error');
    }
  }

  /** The panel's own dialog, inside this window. */
  function openSheet(title: string, from: HTMLElement | null, role = 'dialog') {
    const content = h('div', 'wp-modal-body wp-scroll');
    const error = errorLine();
    const footer = h('div', 'wp-modal-foot');
    const x = h('button', 'wp-icon-btn', svgIcon('x'));
    x.type = 'button';
    x.title = 'Kapat';
    x.setAttribute('aria-label', 'Kapat');
    const card = h('div', 'wp-modal wp-message-dialog wp-grp-sheet', h('div', 'wp-modal-head', h('span', '', title), x), content, error, footer);
    card.setAttribute('role', role);
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', title);
    const layer = openLayer('is-sheet', card, from);
    const closeSheet = () => closeLayer(layer);
    x.addEventListener('click', closeSheet);
    const button = (label: string, fn: () => void, cls = '') => {
      const b = h('button', ('wp-dialog-btn ' + cls).trim(), label);
      b.type = 'button';
      b.addEventListener('click', fn);
      footer.append(b);
      return b;
    };
    return { layer, content, error, footer, button, close: closeSheet, shown: () => isOpen(layer) };
  }

  function confirmAction<T>(options: {
    title: string; who?: string; text: string; label: string; from: HTMLElement | null;
    task: () => Promise<T>; done: (result: T, layer: Layer) => void;
  }) {
    const sheet = openSheet(options.title, options.from, 'alertdialog');
    if (options.who) sheet.content.append(asWritten(h('strong', 'wp-grp-sheet-who', options.who)));
    sheet.content.append(h('span', '', options.text));
    const cancel = sheet.button('Vazgeç', sheet.close);
    const go = sheet.button(options.label, () => {
      void runTask(go, sheet.error, sheet.shown, options.task, (result) => {
        options.done(result, sheet.layer);
        sheet.close();
      });
    }, 'is-danger');
    focusOn(cancel);
  }

  /** New data for the open page: drawn in place, or kept while an archive or an edit is open. */
  const applyInfo = (info: GroupInfoData) => {
    currentInfo = info;
    if (activeView !== 'info' || editing) return;
    const scroll = body.scrollTop;
    const listScroll = memberList?.scrollTop || 0;
    renderInfo(info);
    body.scrollTop = scroll;
    if (memberList) (memberList as HTMLElement).scrollTop = listScroll;
  };

  let stopVideo: (() => void) | undefined;
  const closeLightbox = () => {
    stopVideo?.();
    stopVideo = undefined;
    previewSeq++;
    if (lightboxEl) {
      const at = document.activeElement;
      const hadFocus = Boolean(at && lightboxEl.contains(at));
      lightboxEl.remove();
      lightboxEl = null;
      syncInert();
      if (hadFocus) (lightboxFrom?.isConnected && lightboxFrom !== document.body ? lightboxFrom : closeBtn).focus({ preventScroll: true });
    }
  };

  const dismiss = () => {
    activeRequestToken++;
    forgetPhotos();
    closeLightbox();
    close();
  };

  const syncHeader = (label: string) => {
    titleEl.textContent = label;
    modal.setAttribute('aria-label', label);
    const inSubView = activeView !== 'info';
    const hasBack = inSubView || historyStack.length > 0;
    const backLabel = inSubView ? (contact ? 'Kişi bilgisine dön' : 'Grup bilgisine dön') : historyStack.length > 0 ? 'Önceki gruba dön' : 'Geri dön';
    backBtn.title = backLabel;
    backBtn.setAttribute('aria-label', backLabel);
    backBtn.classList.toggle('is-history', hasBack);
  };

  backBtn.addEventListener('click', () => {
    closeLightbox();
    if (activeView !== 'info') {
      activeView = 'info';
      if (currentInfo) renderInfo(currentInfo);
      return;
    }
    const prev = historyStack.pop();
    if (prev) {
      void loadTarget(prev);
    } else {
      dismiss();
    }
  });

  closeBtn.addEventListener('click', dismiss);

  const extractLinksFromMessage = (msg: GroupLibraryMessage): GroupLinkMatch[] => {
    const text = msg.text || '';
    if (!text) return [];
    const valid: GroupLinkMatch[] = [];
    const seen = new Set<string>();
    for (const item of links(text)) {
      if (!item || typeof item !== 'object') continue;
      const href = safeHttpHref(item.href || item.raw);
      if (!href || seen.has(href)) continue;
      seen.add(href);
      valid.push({ raw: normalizeText(item.raw) || href, href });
    }
    return valid;
  };

  const computeBuckets = () => {
    const sorted = [...libState.items].sort((a, b) => (b.at || 0) - (a.at || 0));
    const media: GroupLibraryMessage[] = [];
    const docs: GroupLibraryMessage[] = [];
    const linkItems: LibraryLinkItem[] = [];

    for (const msg of sorted) {
      if (isMediaKind(msg)) media.push(msg);
      else if (isDocKind(msg)) docs.push(msg);

      const extracted = extractLinksFromMessage(msg);
      for (const entry of extracted) {
        let host = entry.raw;
        try {
          host = new URL(entry.href).hostname.replace(/^www\./i, '') || entry.raw;
        } catch {
          host = entry.raw;
        }
        linkItems.push({ msg, raw: entry.raw, href: entry.href, host });
      }

    }

    return { media, docs, links: linkItems };
  };

  const senderOf = (msg: GroupLibraryMessage): string =>
    msg.mine ? 'Siz' : msg.name || (contact && (currentInfo?.name || currentInfo?.phone)) || (contact ? 'WhatsApp kişisi' : 'Üye');
  const nameEl = <T extends HTMLElement>(msg: GroupLibraryMessage, el: T): T => (!msg.mine && msg.name ? asWritten(el) : el);

  const hasMorePages = (): boolean => Boolean(libState.next || libState.partial);

  function bindSave(el: HTMLElement, msg: GroupLibraryMessage) {
    const chat = currentChat;
    if (saveMenu) el.addEventListener('contextmenu', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      saveMenu(chat, msg.id, canPreviewKind(msg));
    });
  }

  // Load only visible photos and videos, with at most two requests in flight per open gallery.
  const waiting = new Map<HTMLElement, GroupLibraryMessage>();
  const watched = new WeakMap<Element, GroupLibraryMessage>();
  const thumbJobs = new Map<GroupLibraryMessage, Promise<string | null>>();
  let photoObserver: IntersectionObserver | undefined;
  let fetching = 0;
  let fetchingVideo = false;
  /** The tiles are drawn again or gone: the old ones are not watched any more. */
  function forgetPhotos() {
    photoObserver?.disconnect();
    waiting.clear();
  }
  async function drainThumbnails() {
    while (thumbnail && fetching < 2) {
      // one video at a time: the photos do not wait behind two of them
      const next = [...waiting].find(([, x]) => !fetchingVideo || !isVideo(x));
      if (!next) return;
      const [el, msg] = next;
      waiting.delete(el);
      const token = activeRequestToken;
      if (!el.isConnected || !isStillActive(token)) continue;
      const video = isVideo(msg);
      fetching++;
      if (video) fetchingVideo = true;
      try {
        // Kept with the message, also when its tile was drawn again while the photo was on the way.
        let src = safeImageSrc(msg.image);
        if (!src) {
          const job = thumbJobs.get(msg) || Promise.resolve(thumbnail(currentChat, msg.id, video));
          thumbJobs.set(msg, job);
          src = safeImageSrc(await job);
        }
        if (!isStillActive(token)) continue;
        if (src) msg.image = src;
        if (!el.isConnected) continue;
        if (src) el.replaceChildren(...tilePicture(msg, src));
        else if (!video) el.title = 'Fotoğraf alınamadı. Tekrar denemek için tıklayın.';
      } catch {
        if (!video) el.title = 'Fotoğraf alınamadı. Tekrar denemek için tıklayın.';
      } finally {
        thumbJobs.delete(msg);
        fetching--;
        if (video) fetchingVideo = false;
      }
    }
  }

  function watchPhoto(el: HTMLElement, msg: GroupLibraryMessage) {
    if (!thumbnail || (!canPreviewKind(msg) && !isVideo(msg)) || typeof IntersectionObserver === 'undefined') return;
    photoObserver ||= new IntersectionObserver(entries => {
      for (const { isIntersecting, target } of entries) {
        const photo = watched.get(target);
        if (!isIntersecting || !photo) continue;
        photoObserver?.unobserve(target);
        waiting.set(target as HTMLElement, photo);
      }
      void drainThumbnails();
    });
    watched.set(el, msg);
    photoObserver.observe(el);
  }

  const isVideo = (msg: GroupLibraryMessage) => !!playVideo && ['video', 'video_note'].includes(normalizeKind(msg.kind));
  /** What fills a tile: the picture, with a play sign on the still of a video. */
  const tilePicture = (msg: GroupLibraryMessage, src: string): Element[] => {
    const img = h('img');
    img.alt = '';
    img.src = src;
    return isVideo(msg) ? [img, svgIcon('play', 'wp-grp-tile-play')] : [img];
  };
  const openPreview = (msg: GroupLibraryMessage) => {
    if (!canPreviewKind(msg) && !isVideo(msg)) return;
    closeLightbox();
    const seq = ++previewSeq;
    const token = activeRequestToken;
    const targetChat = currentChat;

    const overlay = h('div', 'wp-grp-lightbox');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'Medya önizlemesi');

    const topBar = h('div', 'wp-grp-lb-head');
    const senderLabel = senderOf(msg);
    const dateLabel = formatDateTime(msg.at);
    const metaBox = h(
      'div',
      'wp-grp-lb-meta',
      nameEl(msg, h('div', 'wp-grp-lb-sender', senderLabel)),
      dateLabel ? h('div', 'wp-grp-lb-date', dateLabel) : null,
    );

    const actions = h('div', 'wp-grp-lb-actions');
    if (locate) {
      const locBtn = h('button', 'wp-icon-btn wp-grp-lb-btn', svgIcon('locate'));
      locBtn.type = 'button';
      locBtn.title = 'Sohbette göster';
      locBtn.setAttribute('aria-label', 'Sohbette göster');
      locBtn.addEventListener('click', () => {
        dismiss();
        locate(targetChat, msg.id);
      });
      actions.append(locBtn);
    }
    const lbCloseBtn = h('button', 'wp-icon-btn wp-grp-lb-btn', svgIcon('x'));
    lbCloseBtn.type = 'button';
    lbCloseBtn.title = 'Önizlemeyi kapat';
    lbCloseBtn.setAttribute('aria-label', 'Önizlemeyi kapat');
    lbCloseBtn.addEventListener('click', closeLightbox);
    actions.append(lbCloseBtn);

    topBar.append(metaBox, actions);

    const stage = h('div', 'wp-grp-lb-stage');
    bindSave(stage, msg);
    const caption = msg.text ? h('div', 'wp-grp-lb-caption', linked ? linked(msg.text) : msg.text) : null;
    overlay.append(topBar, stage);
    if (caption) overlay.append(caption);
    modal.append(overlay);
    lightboxEl = overlay;
    lightboxFrom = document.activeElement as HTMLElement | null;
    if (lightboxFrom) lbCloseBtn.focus();
    syncInert();

    if (playVideo && isVideo(msg)) {
      stopVideo = playVideo(stage, targetChat, msg.id);
      return;
    }
    const showImg = (src: string) => {
      const img = h('img', 'wp-grp-lb-img');
      img.src = src;
      img.alt = msg.text || mediaKindMeta(msg).label;
      stage.replaceChildren(img);
    };

    const existing = safeImageSrc(libState.previews.get(msg.id) || (!preview && msg.image));
    if (!existing && msg.image) showImg(msg.image);
    if (existing) {
      showImg(existing);
      return;
    }

    if (!preview) {
      stage.replaceChildren(h('div', 'wp-grp-empty', 'Bu öğe için önizleme kullanılamıyor.'));
      return;
    }

    if (!msg.image) stage.replaceChildren(
      h('div', 'wp-grp-lb-loading', h('div', 'wp-grp-spinner'), h('span', '', 'Önizleme yükleniyor…')),
    );

    void (async () => {
      try {
        const src = await preview(targetChat, msg.id);
        if (!isStillActive(token) || seq !== previewSeq || targetChat !== currentChat) return;
        const safe = safeImageSrc(src);
        if (!safe) {
          if (!msg.image) stage.replaceChildren(h('div', 'wp-grp-lb-err', 'Önizleme güvenli biçimde yüklenemedi.'));
          return;
        }
        libState.previews.clear();
        libState.previews.set(msg.id, safe);
        showImg(safe);
        // Keep the focused tile and pending thumbnail requests alive when the original arrives.
        if (!msg.image && lightboxFrom?.classList.contains('wp-grp-media-tile')) {
          const tile = lightboxFrom;
          const img = h('img');
          img.alt = '';
          img.src = safe;
          tile.replaceChildren(img);
          // Only one original is kept; the small photo stays with the message.
          waiting.set(tile, msg);
          void drainThumbnails();
        }
      } catch (err: any) {
        if (!isStillActive(token) || seq !== previewSeq || targetChat !== currentChat) return;
        const errText =
          (err && typeof err.message === 'string' && err.message.trim()) || 'Önizleme yüklenemedi.';
        const retry = h('button', 'wp-grp-inline-btn', svgIcon('refresh'), h('span', '', 'Tekrar dene'));
        retry.type = 'button';
        retry.addEventListener('click', () => openPreview(msg));
        if (!msg.image) stage.replaceChildren(h('div', 'wp-grp-lb-err', errText, retry));
        else notify?.(errText, 'error');
      }
    })();
  };

  const renderLibraryFooter = (): HTMLElement | null => {
    const parts: HTMLElement[] = [];

    if (libState.error && libState.items.length > 0) {
      const retry = h('button', 'wp-grp-inline-btn', svgIcon('refresh'), h('span', '', 'Tekrar dene'));
      retry.type = 'button';
      retry.addEventListener('click', () => {
        void loadLibraryPage(Boolean(libState.next));
      });
      parts.push(
        h('div', 'wp-grp-banner is-error', h('span', 'wp-grp-banner-text', libState.error), retry),
      );
    }

    if (libState.next) {
      const moreBtn = h(
        'button',
        'wp-grp-more-btn',
        libState.loading ? 'Yükleniyor…' : 'Daha fazla yükle',
      );
      moreBtn.type = 'button';
      moreBtn.disabled = libState.loading;
      moreBtn.addEventListener('click', () => {
        void loadLibraryPage(true);
      });
      parts.push(moreBtn);
    } else if (libState.partial && libState.loaded) {
      parts.push(
        h('div', 'wp-grp-note', 'Yalnız senkronize edilen arşivin bir bölümü gösteriliyor.'),
      );
    }

    if (!parts.length) return null;
    return h('div', 'wp-grp-lib-footer', ...parts);
  };

  const renderLibrarySummary = (slot: HTMLElement) => {
    if (!library) {
      slot.hidden = true;
      slot.replaceChildren();
      return;
    }
    slot.hidden = false;
    forgetPhotos();

    const buckets = computeBuckets();
    const more = hasMorePages();
    const totalMediaLinksDocs = buckets.media.length + buckets.docs.length + buckets.links.length;
    const isInitialLoad = libState.loading && !libState.loaded;
    const hasInitialError = Boolean(libState.error && !libState.loaded);

    const mediaCountText = isInitialLoad
      ? '…'
      : hasInitialError
        ? '!'
        : formatCount(totalMediaLinksDocs, more);

    const mediaRow = h(
      'button',
      'wp-grp-link-row is-clickable wp-grp-nav-row',
      h('div', 'wp-grp-link-icon is-media', svgIcon('media')),
      h(
        'div',
        'wp-grp-link-text',
        h('div', 'wp-grp-link-name', 'Medya, bağlantılar ve belgeler'),
        libState.loaded && more
          ? h('div', 'wp-grp-link-sub', 'Yüklü sayfadan gösteriliyor')
          : null,
      ),
      h('span', 'wp-grp-count', mediaCountText),
      svgIcon('chevronRight', 'wp-grp-chevron'),
    );
    mediaRow.type = 'button';
    mediaRow.addEventListener('click', () => {
      activeView = 'media';
      activeTab = 'media';
      renderMediaView(true);
      if (!libState.loaded && !libState.loading) void loadLibraryPage(false);
    });

    const previewItems = buckets.media.slice(0, 4);
    let stripEl: HTMLElement | null = null;
    if (previewItems.length > 0) {
      stripEl = h('div', 'wp-grp-strip');
      for (const item of previewItems) {
        const src = safeImageSrc(libState.previews.get(item.id) || item.image);
        const kindMeta = mediaKindMeta(item);
        const thumbBtn = h('button', 'wp-grp-strip-tile');
        thumbBtn.type = 'button';
        thumbBtn.title = item.text || kindMeta.label;
        thumbBtn.setAttribute('aria-label', item.text || kindMeta.label);

        if (src) {
          thumbBtn.append(...tilePicture(item, src));
        } else {
          thumbBtn.append(
            svgIcon(kindMeta.icon, 'wp-grp-strip-ico'),
            h('span', 'wp-grp-strip-lbl', kindMeta.label),
          );
        }

        thumbBtn.addEventListener('click', () => {
          activeView = 'media';
          activeTab = 'media';
          renderMediaView(true);
          if (canPreviewKind(item) || isVideo(item)) openPreview(item);
        });
        bindSave(thumbBtn, item);
        if (!src) watchPhoto(thumbBtn, item);
        stripEl.append(thumbBtn);
      }
    }

    const card = h('div', 'wp-grp-card wp-grp-lib-card', mediaRow, stripEl);

    if (hasInitialError) {
      const retryBtn = h('button', 'wp-grp-inline-btn', svgIcon('refresh'), h('span', '', 'Tekrar dene'));
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => {
        void loadLibraryPage(false);
      });
      card.append(
        h('div', 'wp-grp-banner is-error', h('span', 'wp-grp-banner-text', libState.error), retryBtn),
      );
    }

    slot.replaceChildren(card);
  };

  const renderMediaView = (resetScroll: boolean) => {
    syncHeader('Medya, bağlantılar ve belgeler');
    forgetPhotos();
    const prevScroll = body.scrollTop;
    const buckets = computeBuckets();
    const more = hasMorePages();

    const tabs: Array<{ id: LibraryTab; label: string; count: number }> = [
      { id: 'media', label: 'Medya', count: buckets.media.length },
      { id: 'docs', label: 'Belgeler', count: buckets.docs.length },
      { id: 'links', label: 'Bağlantılar', count: buckets.links.length },
    ];

    const tabBar = h('div', 'wp-grp-tabs');
    tabBar.setAttribute('role', 'tablist');

    for (const tab of tabs) {
      const isSelected = activeTab === tab.id;
      const countStr = libState.loading && !libState.loaded ? '…' : formatCount(tab.count, more);
      const btn = h(
        'button',
        isSelected ? 'wp-grp-tab is-active' : 'wp-grp-tab',
        h('span', 'wp-grp-tab-lbl', tab.label),
        h('span', 'wp-grp-tab-cnt', countStr),
      );
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(isSelected));
      btn.addEventListener('click', () => {
        if (activeTab === tab.id) return;
        activeTab = tab.id;
        renderMediaView(true);
      });
      tabBar.append(btn);
    }

    const content = h('div', 'wp-grp-tab-panel');
    content.setAttribute('role', 'tabpanel');

    if (libState.loading && !libState.loaded) {
      content.append(
        h(
          'div',
          'wp-grp-state',
          h('div', 'wp-grp-spinner'),
          h('div', 'wp-grp-state-title', 'Arşiv yükleniyor…'),
        ),
      );
    } else if (libState.error && !libState.loaded) {
      const retryBtn = h('button', 'wp-grp-retry-btn', svgIcon('refresh'), h('span', '', 'Tekrar dene'));
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => {
        void loadLibraryPage(false);
      });
      content.append(
        h(
          'div',
          'wp-grp-state is-error',
          h('div', 'wp-grp-state-title', 'Arşiv yüklenemedi'),
          h('div', 'wp-grp-state-sub', libState.error),
          retryBtn,
        ),
      );
    } else if (activeTab === 'media') {
      if (!buckets.media.length) {
        content.append(
          h(
            'div',
            'wp-grp-empty',
            libState.next
              ? 'Yüklü sayfada medya bulunamadı. Eski mesajları görmek için daha fazla yükleyin.'
              : 'Bu sohbette medya bulunmuyor.',
          ),
        );
      } else {
        for (const group of groupByMonth(buckets.media, (m) => m.at)) {
          const grid = h('div', 'wp-grp-media-grid');
          for (const msg of group.items) {
            const src = safeImageSrc(libState.previews.get(msg.id) || msg.image);
            const meta = mediaKindMeta(msg);
            const previewable = canPreviewKind(msg) || isVideo(msg);
            const clickable = previewable || Boolean(locate);
            const tile = h('button', clickable ? 'wp-grp-media-tile is-clickable' : 'wp-grp-media-tile');
            tile.type = 'button';
            tile.disabled = !clickable;
            tile.title = msg.text || `${meta.label}${msg.at ? ` · ${formatShortDate(msg.at)}` : ''}`;

            if (src) {
              tile.append(...tilePicture(msg, src));
            } else {
              tile.append(
                svgIcon(meta.icon, 'wp-grp-media-ico'),
                h('span', 'wp-grp-media-lbl', meta.label),
              );
            }

            if (normalizeKind(msg.kind) && !['image', 'photo'].includes(normalizeKind(msg.kind)) && !(src && isVideo(msg))) {
              tile.append(h('span', 'wp-grp-media-tag', meta.label));
            } else if (previewable && !src && preview) {
              tile.append(h('span', 'wp-grp-media-tag', 'Önizle'));
            }

            if (clickable) {
              tile.addEventListener('click', () => {
                if (previewable) {
                  openPreview(msg);
                } else if (locate) {
                  dismiss();
                  locate(currentChat, msg.id);
                }
              });
            }
            bindSave(tile, msg);
            if (!src) watchPhoto(tile, msg);
            grid.append(tile);
          }
          content.append(h('div', 'wp-grp-month-section', h('div', 'wp-grp-month-label', group.label), grid));
        }
      }
    } else if (activeTab === 'docs') {
      if (!buckets.docs.length) {
        content.append(
          h(
            'div',
            'wp-grp-empty',
            libState.next
              ? 'Yüklü sayfada belge bulunamadı. Eski mesajları görmek için daha fazla yükleyin.'
              : 'Bu sohbette belge bulunmuyor.',
          ),
        );
      } else {
        for (const group of groupByMonth(buckets.docs, (m) => m.at)) {
          const list = h('div', 'wp-grp-list');
          for (const msg of group.items) {
            const title = h('div', 'wp-grp-link-name', docTitle(msg));
            if (msg.file || msg.text) asWritten(title);
            const subParts = [msg.mine ? 'Siz' : msg.name || '', formatShortDate(msg.at)].filter(Boolean);
            const row = h(
              locate ? 'button' : 'div',
              locate ? 'wp-grp-item-row is-clickable' : 'wp-grp-item-row',
              h('div', 'wp-grp-link-icon is-doc', svgIcon('file')),
              h(
                'div',
                'wp-grp-link-text',
                title,
                subParts.length ? h('div', 'wp-grp-link-sub', subParts.join(' · ')) : null,
              ),
              locate ? svgIcon('locate', 'wp-grp-row-action-ico') : null,
            );
            if (row instanceof HTMLButtonElement && locate) {
              row.type = 'button';
              row.title = 'Sohbette göster';
              row.addEventListener('click', () => {
                dismiss();
                locate(currentChat, msg.id);
              });
            }
            bindSave(row, msg);
            list.append(row);
          }
          content.append(h('div', 'wp-grp-month-section', h('div', 'wp-grp-month-label', group.label), list));
        }
      }
    } else {
      if (!buckets.links.length) {
        content.append(
          h(
            'div',
            'wp-grp-empty',
            libState.next
              ? 'Yüklü sayfada bağlantı bulunamadı. Eski mesajları görmek için daha fazla yükleyin.'
              : 'Bu sohbette bağlantı bulunmuyor.',
          ),
        );
      } else {
        for (const group of groupByMonth(buckets.links, (entry) => entry.msg.at)) {
          const list = h('div', 'wp-grp-list');
          for (const entry of group.items) {
            const subParts = [
              entry.msg.mine ? 'Siz' : entry.msg.name || '',
              formatShortDate(entry.msg.at),
            ].filter(Boolean);

            const mainBtn = h(
              openLink ? 'button' : 'div',
              openLink ? 'wp-grp-link-main is-clickable' : 'wp-grp-link-main',
              h('div', 'wp-grp-link-icon is-url', svgIcon('link')),
              h(
                'div',
                'wp-grp-link-text',
                h('div', 'wp-grp-link-name', entry.host),
                h('div', 'wp-grp-link-url', entry.raw),
                subParts.length ? h('div', 'wp-grp-link-sub', subParts.join(' · ')) : null,
              ),
              openLink ? svgIcon('external', 'wp-grp-row-action-ico') : null,
            );
            if (mainBtn instanceof HTMLButtonElement && openLink) {
              mainBtn.type = 'button';
              mainBtn.title = entry.href;
              mainBtn.addEventListener('click', () => {
                openLink(entry.href);
              });
            }

            const rowWrap = h('div', 'wp-grp-url-row', mainBtn);
            if (locate) {
              const locBtn = h('button', 'wp-icon-btn wp-grp-mini-btn', svgIcon('locate'));
              locBtn.type = 'button';
              locBtn.title = 'Sohbette göster';
              locBtn.setAttribute('aria-label', 'Sohbette göster');
              locBtn.addEventListener('click', () => {
                dismiss();
                locate(currentChat, entry.msg.id);
              });
              rowWrap.append(locBtn);
            }
            list.append(rowWrap);
          }
          content.append(h('div', 'wp-grp-month-section', h('div', 'wp-grp-month-label', group.label), list));
        }
      }
    }

    const footer = renderLibraryFooter();
    body.replaceChildren(tabBar, content, ...(footer ? [footer] : []));
    body.scrollTop = resetScroll ? 0 : prevScroll;
  };

  const refreshLibraryUI = () => {
    if (activeView === 'info') {
      if (libSlot) renderLibrarySummary(libSlot);
    } else if (activeView === 'media') {
      renderMediaView(false);
    }
  };

  async function loadLibraryPage(more: boolean): Promise<void> {
    if (!library) return;
    if (libState.loading) return;
    if (more && !libState.next) return;

    const token = activeRequestToken;
    const targetChat = currentChat;
    const cursor = more ? libState.next : undefined;

    libState.loading = true;
    libState.error = '';
    refreshLibraryUI();

    try {
      const page = await library(targetChat, cursor);
      if (!isStillActive(token) || targetChat !== currentChat) return;

      const list = Array.isArray(page?.messages) ? page.messages : [];
      for (const raw of list) {
        const norm = normalizeLibraryMessage(raw);
        if (!norm) continue;
        const prev = libState.byId.get(norm.id);
        if (prev) {
          Object.assign(prev, norm, {
            image: norm.image || prev.image,
          });
        } else {
          libState.byId.set(norm.id, norm);
          libState.items.push(norm);
        }
      }

      const nextCursor = normalizeText(page?.next);
      libState.next = nextCursor && nextCursor !== cursor ? nextCursor : undefined;
      libState.partial = Boolean(page?.partial);
      libState.loaded = true;
      libState.loading = false;
      refreshLibraryUI();
    } catch (err: any) {
      if (!isStillActive(token) || targetChat !== currentChat) return;
      libState.loading = false;
      libState.error =
        (err && typeof err.message === 'string' && err.message.trim()) ||
        'Arşiv yüklenirken hata oluştu.';
      refreshLibraryUI();
    }
  }

  const renderLoading = () => {
    activeView = 'info';
    libSlot = null;
    syncHeader(pageTitle);
    const wrap = h(
      'div',
      'wp-grp-state',
      h('div', 'wp-grp-spinner'),
      h('div', 'wp-grp-state-title', 'Bilgiler yükleniyor…'),
    );
    body.replaceChildren(wrap);
  };

  const renderError = (targetChat: string, message: string) => {
    activeView = 'info';
    libSlot = null;
    syncHeader(pageTitle);
    const retryBtn = h('button', 'wp-grp-retry-btn', svgIcon('refresh'), h('span', '', 'Tekrar dene'));
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => {
      void loadTarget(targetChat);
    });
    const wrap = h(
      'div',
      'wp-grp-state is-error',
      h('div', 'wp-grp-state-title', contact ? 'Kişi bilgileri alınamadı' : 'Grup bilgileri alınamadı'),
      h('div', 'wp-grp-state-sub', message),
      retryBtn,
    );
    body.replaceChildren(wrap);
  };

  const dangerRow = (icon: string, label: string, onClick: (btn: HTMLButtonElement) => void, danger = true) => {
    const btn = h(
      'button',
      danger ? 'wp-grp-link-row is-clickable is-danger' : 'wp-grp-link-row is-clickable',
      h('div', 'wp-grp-link-icon', svgIcon(icon)),
      h('div', 'wp-grp-link-text', h('div', 'wp-grp-link-name', label)),
    );
    btn.type = 'button';
    btn.addEventListener('click', () => onClick(btn));
    return btn;
  };

  /** The person of a one-to-one chat, in the same window and with the same archive as a group. */
  const renderContact = (info: GroupInfoData) => {
    syncHeader(pageTitle);
    const target = info.chat || currentChat;
    const name = info.name || info.phone || 'WhatsApp kişisi';
    const nameLine = h('div', 'wp-grp-name', name);
    if (info.name || info.phone) asWritten(nameLine);
    const sections: HTMLElement[] = [
      h(
        'div',
        'wp-grp-hero',
        makeAvatarEl(name, target, info.avatar, 'wp-avatar wp-grp-avatar is-person'),
        nameLine,
        info.phone && info.phone !== name ? asWritten(h('div', 'wp-grp-subtitle is-phone', info.phone)) : null,
        info.blocked ? h('div', 'wp-grp-badges', h('span', 'wp-grp-badge is-blocked', svgIcon('block'), 'Engellendi')) : null,
      ),
    ];

    const about = h('div', 'wp-grp-card', h('div', 'wp-grp-section-label', 'Hakkında'));
    about.append(
      info.about
        ? asWritten(h('div', 'wp-grp-desc', linked ? linked(info.about) : info.about))
        : h('div', 'wp-grp-meta-item', 'Hakkında bilgisi görünmüyor.'),
    );
    if (info.verifiedName) {
      about.append(
        h('div', 'wp-grp-meta-item', h('span', 'wp-grp-meta-key', 'Onaylı ad: '), asWritten(h('span', '', info.verifiedName))),
      );
    }
    sections.push(about);

    libSlot = null;
    if (library) {
      libSlot = h('div', 'wp-grp-lib-slot');
      renderLibrarySummary(libSlot);
      sections.push(libSlot);
    }

    blockBtn = null;
    if (block) {
      const error = errorLine();
      const card = h('div', 'wp-grp-card');
      // Not known whether the person is blocked: both are offered.
      for (const on of info.blocked === undefined ? [true, false] : [!info.blocked]) {
        const btn = dangerRow('block', on ? 'Engelle' : 'Engeli kaldır', () => {
          void runTask(btn, error, () => btn.isConnected !== false, () => block(target, on), (result) => {
            if (result?.cancelled) return;
            const hadFocus = document.activeElement === btn;
            applyInfo({ ...(currentInfo || info), blocked: on });
            if (hadFocus) focusOn(blockBtn);
          });
        }, on);
        blockBtn ||= btn;
        card.append(btn);
      }
      card.append(error);
      sections.push(card);
    }
    body.replaceChildren(...sections);
    body.scrollTop = 0;
  };

  // ── group management ──
  const stopEdit = () => {
    const field = editing;
    editing = null;
    if (!field || !currentInfo || activeView !== 'info') return;
    applyInfo(currentInfo);
    focusOn(editSlots[field]?.opener);
  };

  /** The name or description becomes a small form in its own place. */
  const startEdit = (field: EditField) => {
    if (editing) stopEdit();
    const place = editSlots[field];
    const info = currentInfo;
    if (!place || !info || !manage) return;
    editing = field;
    const isName = field === 'name';
    const limit = isName ? NAME_MAX : DESCRIPTION_MAX;
    const before = (isName ? groupLabel(info.name, '') : info.description) || '';
    const target = currentChat;

    const input = h(isName ? 'input' : 'textarea', 'wp-action-input') as HTMLInputElement | HTMLTextAreaElement;
    input.maxLength = limit;
    input.value = before;
    input.setAttribute('aria-label', isName ? 'Grup adı' : 'Grup açıklaması');
    const count = h('span', 'wp-grp-edit-count');
    const error = errorLine();
    const cancel = h('button', 'wp-dialog-btn', 'Vazgeç');
    cancel.type = 'button';
    cancel.addEventListener('click', stopEdit);
    const save = h('button', 'wp-dialog-btn is-primary', 'Kaydet');
    save.type = 'button';
    const value = () => input.value.trim();
    const sync = () => {
      count.textContent = input.value.length + '/' + limit;
      save.disabled = value() === before || input.value.length > limit || (isName && !value());
    };
    const submit = () => {
      if (save.disabled) return;
      const next = value();
      const mineStill = () => editing === field && editSlots[field] === place;
      input.readOnly = true;
      void runTask(save, error, mineStill, async () => {
        try {
          return await manage(target, field, { value: next });
        } finally {
          input.readOnly = false;
        }
      }, () => {
        if (currentInfo) currentInfo = { ...currentInfo, [field]: next };
        if (mineStill()) stopEdit();
        else if (currentInfo) applyInfo(currentInfo);
      });
    };
    save.addEventListener('click', submit);
    input.addEventListener('input', sync);
    input.addEventListener('keydown', (event) => {
      const ev = event as KeyboardEvent;
      if (ev.key !== 'Enter' || ev.isComposing || (!isName && !ev.ctrlKey)) return;
      ev.preventDefault();
      submit();
    });
    sync();
    place.slot.replaceChildren(
      h('div', 'wp-grp-edit-form', input, error, h('div', 'wp-grp-edit-foot', count, cancel, save)),
    );
    focusOn(input);
  };

  const pencil = (field: EditField, label: string) => {
    const btn = h('button', 'wp-icon-btn wp-grp-edit', svgIcon('pencil'));
    btn.type = 'button';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.addEventListener('click', () => startEdit(field));
    return btn;
  };

  /** The member list as the gateway has it now. */
  async function reloadInfo(): Promise<void> {
    const token = activeRequestToken;
    const target = currentChat;
    try {
      const result = await load(target, { refresh: true });
      if (!isStillActive(token)) return;
      if (!result || typeof result !== 'object' || result.ok === false) throw new Error();
      applyInfo(normalizeInfo(result, target));
    } catch {
      if (isStillActive(token)) notify?.('Üye listesi yenilenemedi.', 'error');
    }
  }

  const patchMembers = (change: (members: GroupMember[]) => GroupMember[]) => {
    if (!currentInfo) return;
    const before = currentInfo.members || [];
    const members = sortMembers(change(before));
    const count = Math.max(0, (currentInfo.memberCount ?? before.length) + members.length - before.length);
    applyInfo({ ...currentInfo, members, memberCount: count });
  };

  const memberActions = (info: GroupInfoData, member: GroupMember) => {
    const known = Boolean(member.id) && !member.me;
    return {
      message: known && Boolean(message),
      admin: known && !member.owner && Boolean(manage && info.mine?.admin && !info.community),
    };
  };

  const openMemberMenu = (info: GroupInfoData, member: GroupMember, row: HTMLElement, at?: { x: number; y: number }) => {
    const can = memberActions(info, member);
    const id = member.id || '';
    if (!can.message && !can.admin) return;
    const target = currentChat;
    const menu = h('div', 'wp-ctx wp-scroll wp-grp-menu');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Üye işlemleri');
    const error = errorLine();
    const layer = openLayer('is-menu', menu, row);
    const items: HTMLButtonElement[] = [];
    const item = (icon: string, label: string, onClick: (btn: HTMLButtonElement) => void, danger = false) => {
      const btn = h('button', danger ? 'wp-ctx-item is-danger' : 'wp-ctx-item', h('span', 'wp-ctx-left', svgIcon(icon), h('span', '', label)));
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      btn.addEventListener('click', () => onClick(btn));
      items.push(btn);
      menu.append(btn);
    };
    const shown = () => isOpen(layer);

    if (can.message) {
      item('chat', 'Mesaj gönder', (btn) => {
        void runTask(btn, error, shown, () => message!(target, id), () => closeLayer(layer)).then(place);
      });
    }
    if (can.admin) {
      const on = !member.admin;
      item('shield', on ? 'Yönetici yap' : 'Yöneticilikten al', (btn) => {
        void runTask(btn, error, shown, () => manage!(target, on ? 'promote' : 'demote', { member: id }), () => {
          patchMembers((list) => list.map((m) => (m.id === id ? { ...m, admin: on } : m)));
          layer.from = memberRows.get(id) || null;
          closeLayer(layer);
        }).then(place);
      });
      item('removeUser', 'Gruptan çıkar', () => {
        closeLayer(layer);
        confirmAction({
          title: 'Üye çıkarılsın mı?',
          who: member.name || member.phone,
          text: 'Bu kişi gruptan çıkarılacak ve gruba artık mesaj gönderemeyecek.',
          label: 'Gruptan çıkar',
          from: row,
          task: () => manage!(target, 'remove', { member: id }),
          done: (_result, sheet) => {
            patchMembers((list) => list.filter((m) => m.id !== id));
            sheet.from = memberSearch;
          },
        });
      }, true);
    }
    menu.append(error);
    layer.el.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      closeLayer(layer);
    });
    menu.addEventListener('keydown', (ev) => {
      const step = ({ ArrowDown: 1, ArrowUp: -1, Home: 0, End: 0 } as Record<string, number>)[ev.key];
      if (step === undefined) return;
      ev.preventDefault();
      const now = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = step ? now + step : ev.key === 'Home' ? 0 : items.length - 1;
      items[(next + items.length) % items.length].focus();
    });
    /** Again after an error line made the menu taller. */
    function place() {
      if (!document.activeElement || !shown()) return;
      const frame = modal.getBoundingClientRect();
      const zoom = frame.width / modal.offsetWidth || 1; // the small island is drawn with CSS zoom
      const rowBox = row.getBoundingClientRect();
      const point = at || { x: rowBox.left + rowBox.width / 2, y: rowBox.bottom };
      const x = Math.min((point.x - frame.left) / zoom, modal.clientWidth - menu.offsetWidth - 8);
      const y = Math.min((point.y - frame.top) / zoom, modal.clientHeight - menu.offsetHeight - 8);
      menu.style.left = `${Math.max(8, x)}px`;
      menu.style.top = `${Math.max(8, y)}px`;
    }
    place();
    focusOn(items[0]);
  };

  /** New members: picked from the known chats or typed as a number; every person gets an own answer. */
  const openAddMembers = (from: HTMLElement) => {
    const target = currentChat;
    const sheet = openSheet('Üye ekle', from);
    const inside = new Set((currentInfo?.members || []).map((m) => digitsOf(m.phone)).filter(Boolean));
    const known = (people?.() || [])
      .map((p) => ({ name: normalizeText(p.name), phone: digitsOf(p.phone) }))
      .filter((p) => p.phone && !inside.has(p.phone));
    const picked = new Map<string, string>();

    const input = h('input', 'wp-action-input');
    input.placeholder = 'Kişi ara veya numara yaz';
    input.setAttribute('aria-label', 'Kişi ara veya numara yaz');
    const list = h('div', 'wp-forward-list wp-scroll wp-grp-people');
    sheet.content.append(input, h('div', 'wp-grp-hint', 'Numarayı ülke koduyla yazın. Örnek: +90 555 000 00 00'), list);

    sheet.button('Vazgeç', sheet.close);
    const submit = sheet.button('Ekle', () => {
      const phones = [...picked.keys()];
      if (!phones.length) return;
      void runTask(submit, sheet.error, sheet.shown, () => manage!(target, 'add', { phones }), (result) => {
        const results: any[] = Array.isArray(result?.results) ? result.results : [];
        if (results.some((r) => r?.ok)) void reloadInfo();
        if (sheet.shown()) showResults(results);
      });
    }, 'is-primary');

    const personRow = (phone: string, label?: string) => {
      const name = picked.get(phone) || known.find((p) => p.phone === phone)?.name || '';
      const on = picked.has(phone);
      const btn = h(
        'button',
        on ? 'wp-forward-item is-chosen' : 'wp-forward-item',
        makeAvatarEl(name || phone.slice(-2), phone, undefined, 'wp-avatar is-sm'),
        h(
          'div',
          'wp-grp-link-text',
          label ? h('div', 'wp-grp-link-name', label) : asWritten(h('div', 'wp-grp-link-name', name || '+' + phone)),
          label || (name && digitsOf(name) !== phone) ? asWritten(h('div', 'wp-grp-link-sub', '+' + phone)) : null,
        ),
        on ? svgIcon('check', 'wp-grp-check') : null,
      );
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(on));
      btn.addEventListener('click', () => {
        toggle(phone, name);
        focusOn((Array.from(list.children) as HTMLElement[]).find((el) => el.dataset.phone === phone) || input);
      });
      if (btn.dataset) btn.dataset.phone = phone;
      return btn;
    };

    const toggle = (phone: string, name: string) => {
      if (picked.has(phone)) picked.delete(phone);
      else {
        picked.set(phone, name);
        if (typedPhone(input.value) === phone) input.value = '';
      }
      draw();
    };

    const draw = () => {
      submit.disabled = !picked.size;
      const typed = typedPhone(input.value);
      const needle = fold(input.value.trim());
      const digits = digitsOf(input.value).replace(/^0+/, '');
      const rows: HTMLElement[] = [];
      const loose = [...picked.keys()].filter((phone) => !known.some((p) => p.phone === phone));
      for (const phone of loose) rows.push(personRow(phone));
      if (typed && !inside.has(typed) && !picked.has(typed) && !known.some((p) => p.phone === typed)) {
        rows.push(personRow(typed, 'Bu numarayı seç'));
      }
      for (const p of known) {
        if (picked.has(p.phone) || !needle || fold(p.name).includes(needle) || (digits && p.phone.includes(digits))) rows.push(personRow(p.phone));
      }
      if (!rows.length) {
        rows.push(h('div', 'wp-grp-empty', typed && inside.has(typed) ? 'Bu kişi zaten grupta.' : 'Eşleşen kişi yok.'));
      }
      list.replaceChildren(...rows);
    };

    const showResults = (results: any[]) => {
      const rows = results.map((r) => {
        const phone = digitsOf(r?.phone);
        const name = picked.get(phone);
        const ok = r?.ok === true;
        return h(
          'div',
          ok ? 'wp-grp-result is-ok' : 'wp-grp-result is-error',
          asWritten(h('div', 'wp-grp-link-name', name || (phone ? '+' + phone : 'WhatsApp kişisi'))),
          h('div', 'wp-grp-result-text', ok ? 'Eklendi' : normalizeText(r?.message) || 'Eklenemedi'),
        );
      });
      const box = h('div', 'wp-grp-list', ...(rows.length ? rows : [h('div', 'wp-grp-empty', 'Ekleme sonucu alınamadı.')]));
      box.setAttribute('role', 'status');
      sheet.content.replaceChildren(box);
      sheet.footer.replaceChildren();
      focusOn(sheet.button('Tamam', sheet.close, 'is-primary'));
    };

    input.addEventListener('input', draw);
    input.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || ev.isComposing) return;
      ev.preventDefault();
      const typed = typedPhone(input.value);
      if (typed && !inside.has(typed) && !picked.has(typed)) toggle(typed, known.find((p) => p.phone === typed)?.name || '');
    });
    draw();
    focusOn(input);
  };

  const openInvite = (from: HTMLElement) => {
    const target = currentChat;
    const sheet = openSheet('Bağlantı ile davet et', from);
    let link = '';
    const linkBox = asWritten(h('div', 'wp-grp-invite-link'));
    linkBox.hidden = true;
    const waiting = h('div', 'wp-grp-lb-loading', h('div', 'wp-grp-spinner'), h('span', '', 'Bağlantı alınıyor…'));
    sheet.content.append(
      h('span', '', 'Bu bağlantıya sahip olan herkes gruba katılabilir.'),
      waiting,
      linkBox,
    );
    const read = (result: any) => {
      const text = normalizeText(result?.link);
      if (!INVITE_RE.test(text)) throw new Error('Geçerli bir davet bağlantısı alınamadı.');
      return text;
    };
    const showLink = (text: string) => {
      link = text;
      linkBox.textContent = text;
      linkBox.hidden = false;
      copyBtn.disabled = false;
      if (reset) reset.disabled = false;
    };

    const reset: HTMLButtonElement | null = currentInfo?.mine?.admin
      ? sheet.button('Bağlantıyı sıfırla', () => {
          confirmAction({
            title: 'Bağlantı sıfırlansın mı?',
            text: 'Eski davet bağlantısı artık çalışmayacak.',
            label: 'Sıfırla',
            from: reset,
            task: async () => read(await manage!(target, 'resetInvite')),
            done: (text) => {
              showLink(text);
              notify?.('Davet bağlantısı sıfırlandı.', 'ok');
            },
          });
        }, 'is-danger')
      : null;
    const copyBtn = sheet.button('Kopyala', () => {
      if (!link || !copy) return;
      void runTask(copyBtn, sheet.error, sheet.shown, () => copy(link), () => notify?.('Bağlantı kopyalandı.', 'ok'));
    }, 'is-primary');
    copyBtn.disabled = true;
    if (reset) reset.disabled = true;

    const again = h('button', 'wp-grp-retry-btn', svgIcon('refresh'), h('span', '', 'Tekrar dene'));
    again.type = 'button';
    const ask = async () => {
      const token = activeRequestToken;
      again.remove();
      sheet.error.hidden = true;
      waiting.hidden = false;
      try {
        const text = read(await manage!(target, 'inviteLink'));
        if (isStillActive(token) && sheet.shown()) showLink(text);
      } catch (err: any) {
        if (!isStillActive(token) || !sheet.shown()) return;
        sheet.error.textContent = errorText(err, 'Davet bağlantısı alınamadı.');
        sheet.error.hidden = false;
        sheet.content.append(again);
      } finally {
        waiting.hidden = true;
      }
    };
    again.addEventListener('click', () => void ask());
    void ask();
    focusOn(sheet.layer.el.querySelector?.<HTMLElement>('.wp-icon-btn'));
  };

  const renderInfo = (info: GroupInfoData) => {
    currentInfo = info;
    activeView = 'info';
    childrenRefreshBtn = null;
    editing = null;
    memberList = null;
    memberSearch = null;
    memberRows.clear();
    editSlots.name = editSlots.description = undefined;
    if (contact) {
      renderContact(info);
      return;
    }
    const canManage = Boolean(manage) && !info.community;
    const canEdit = canManage && Boolean(info.mine && (info.mine.admin || info.locked === false));
    const heading = info.community ? 'Topluluk bilgisi' : info.announcement ? 'Duyuru grubu' : 'Grup bilgisi';
    syncHeader(heading);

    const sections: HTMLElement[] = [];

    // 1. Hero (icon, name, badges, counts)
    const displayName = groupLabel(info.name, info.community ? 'Adsız topluluk' : 'Adsız grup');
    const avatar = makeAvatarEl(displayName, info.chat || currentChat, info.avatar, 'wp-avatar wp-grp-avatar');
    if (info.community) avatar.classList.add('is-community');

    const badges = h('div', 'wp-grp-badges');
    if (info.community) {
      badges.append(h('span', 'wp-grp-badge is-community', svgIcon('community'), 'Topluluk'));
    }
    if (info.announcement) {
      badges.append(h('span', 'wp-grp-badge is-announcement', svgIcon('announcement'), 'Duyuru'));
    }

    const summaryParts: string[] = [];
    const memberCount = info.memberCount ?? info.members?.length ?? 0;
    if (memberCount > 0) summaryParts.push(`${memberCount} üye`);
    if (info.children && info.children.length > 0) {
      summaryParts.push(`${info.children.length}${info.childrenPending ? '+' : ''} bağlı grup`);
    } else if (info.childrenPending) {
      summaryParts.push('Bağlı gruplar senkronize ediliyor');
    }

    const nameText = h('div', 'wp-grp-name', displayName);
    if (groupLabel(info.name, '')) asWritten(nameText);
    let nameSlot: HTMLElement = nameText;
    if (canEdit) {
      const opener = pencil('name', 'Grup adını düzenle');
      nameSlot = h('div', 'wp-grp-name-line', nameText, opener);
      editSlots.name = { slot: nameSlot, opener };
    }

    const hero = h(
      'div',
      'wp-grp-hero',
      avatar,
      nameSlot,
      badges.childElementCount > 0 ? badges : null,
      summaryParts.length > 0 ? h('div', 'wp-grp-subtitle', summaryParts.join(' · ')) : null,
    );
    sections.push(hero);

    // 2. Description & creation metadata
    const createdText = formatCreatedAt(info.createdAt);
    if (info.description || createdText || info.owner || canEdit) {
      const metaCard = h('div', 'wp-grp-card');
      if (info.description || canEdit) {
        const opener = canEdit ? pencil('description', 'Grup açıklamasını düzenle') : null;
        const slot = h(
          'div',
          'wp-grp-desc-slot',
          h('div', 'wp-grp-label-line', h('div', 'wp-grp-section-label', 'Açıklama'), opener),
          info.description
            ? asWritten(h('div', 'wp-grp-desc', linked ? linked(info.description) : info.description))
            : h('div', 'wp-grp-meta-item', 'Grup açıklaması eklenmemiş.'),
        );
        if (opener) editSlots.description = { slot, opener };
        metaCard.append(slot);
      }
      if (createdText || info.owner) {
        const metaRow = h('div', 'wp-grp-meta-list');
        if (info.owner) {
          metaRow.append(h('div', 'wp-grp-meta-item', h('span', 'wp-grp-meta-key', 'Kurucu: '), asWritten(h('span', '', info.owner))));
        }
        if (createdText) {
          metaRow.append(h('div', 'wp-grp-meta-item', h('span', 'wp-grp-meta-key', 'Kurulum: '), createdText));
        }
        metaCard.append(metaRow);
      }
      sections.push(metaCard);
    }

    // 3. Parent Community link
    if (info.parent && info.parent.chat) {
      const parentInfo = info.parent;
      const parentCard = h('div', 'wp-grp-card');
      parentCard.append(h('div', 'wp-grp-section-label', 'Bağlı olduğu topluluk'));

      const parentBtn = h(
        'button',
        'wp-grp-link-row is-clickable',
        h('div', 'wp-grp-link-icon is-community', svgIcon('community')),
        h(
          'div',
          'wp-grp-link-text',
          groupLabel(parentInfo.name, '')
            ? asWritten(h('div', 'wp-grp-link-name', groupLabel(parentInfo.name, '')))
            : h('div', 'wp-grp-link-name', 'Adsız topluluk'),
          h('div', 'wp-grp-link-sub', 'Topluluk bilgilerini ve grupları gör'),
        ),
        svgIcon('chevronRight', 'wp-grp-chevron'),
      );
      parentBtn.type = 'button';
      parentBtn.addEventListener('click', () => {
        if (parentInfo.chat === currentChat) return;
        historyStack.push(currentChat);
        void loadTarget(parentInfo.chat);
      });

      parentCard.append(parentBtn);
      sections.push(parentCard);
    }

    // 4. Child / Linked Groups (including childrenPending state)
    const childItems = info.children || [];
    if (childItems.length > 0 || info.childrenPending) {
      const childCard = h('div', 'wp-grp-card');
      const childTitle = childItems.length > 0
        ? `Bağlı gruplar (${childItems.length}${info.childrenPending ? '+' : ''})`
        : 'Bağlı gruplar';
      childCard.append(h('div', 'wp-grp-section-label', childTitle));

      if (childItems.length > 0) {
        const childList = h('div', 'wp-grp-list');
        for (const child of childItems) {
          const childName = groupLabel(child.name, child.announcement ? 'Duyurular' : 'Adsız grup');
          const iconWrap = h(
            'div',
            child.announcement ? 'wp-grp-link-icon is-announcement' : 'wp-grp-link-icon',
            svgIcon(child.announcement ? 'announcement' : 'group'),
          );

          const subParts: string[] = [];
          if (child.announcement) subParts.push('Duyuru grubu');
          subParts.push(child.joined ? 'Üyesin' : 'Üye değil');

          const textWrap = h(
            'div',
            'wp-grp-link-text',
            groupLabel(child.name, '')
              ? asWritten(h('div', 'wp-grp-link-name', childName))
              : h('div', 'wp-grp-link-name', childName),
            h('div', 'wp-grp-link-sub', subParts.join(' · ')),
          );

          if (child.joined) {
            const rowBtn = h(
              'button',
              'wp-grp-link-row is-clickable',
              iconWrap,
              textWrap,
              svgIcon('chevronRight', 'wp-grp-chevron'),
            );
            rowBtn.type = 'button';
            rowBtn.title = `${childName} sohbetine geç`;
            rowBtn.addEventListener('click', () => {
              dismiss();
              select(child.chat);
            });
            childList.append(rowBtn);
          } else {
            const rowDiv = h(
              'div',
              'wp-grp-link-row is-disabled',
              iconWrap,
              textWrap,
              h('span', 'wp-grp-pill', 'Katılınmadı'),
            );
            rowDiv.setAttribute('aria-disabled', 'true');
            childList.append(rowDiv);
          }
        }
        childCard.append(childList);
      }

      if (info.childrenPending) {
        const statusText = h('span', 'wp-grp-banner-text', childItems.length > 0
          ? 'Diğer bağlı gruplar henüz senkronize ediliyor…'
          : 'Bağlı gruplar henüz senkronize ediliyor…');
        statusText.setAttribute('role', 'status');
        const refreshLabel = h('span', '', 'Yenile');
        const refreshBtn = h('button', 'wp-grp-inline-btn', svgIcon('refresh'), refreshLabel);
        refreshBtn.type = 'button';
        refreshBtn.title = 'Bağlı grupları yenile';
        refreshBtn.addEventListener('click', () => {
          void refreshChildren(refreshBtn, refreshLabel, statusText);
        });
        childrenRefreshBtn = refreshBtn;
        childCard.append(h('div', 'wp-grp-banner is-info', statusText, refreshBtn));
      }

      sections.push(childCard);
    }

    // 5. Media, Links & Docs (above Members)
    // A community itself has no messages: the backend refuses its archive.
    if (library && !info.community) {
      libSlot = h('div', 'wp-grp-lib-slot');
      renderLibrarySummary(libSlot);
      sections.push(libSlot);
    } else {
      libSlot = null;
    }

    // 6. Members & Admins with Search
    const members = info.members || [];
    const adminCount = members.filter((m) => m.owner || m.admin).length;

    const membersCard = h('div', 'wp-grp-card');
    const membersHead = h(
      'div',
      'wp-grp-members-head',
      h('span', 'wp-grp-section-label', `Üyeler (${memberCount})`),
      adminCount > 0 ? h('span', 'wp-grp-admin-count', `${adminCount} yönetici`) : null,
    );
    membersCard.append(membersHead);

    if (canManage && info.canAdd) {
      const action = (icon: string, label: string, open: (from: HTMLElement) => void) => {
        const btn = h(
          'button',
          'wp-grp-link-row is-clickable wp-grp-add-row',
          h('div', 'wp-grp-link-icon is-add', svgIcon(icon)),
          h('div', 'wp-grp-link-text', h('div', 'wp-grp-link-name', label)),
        );
        btn.type = 'button';
        btn.addEventListener('click', () => open(btn));
        return btn;
      };
      membersCard.append(
        h('div', 'wp-grp-list', action('addUser', 'Üye ekle', openAddMembers), action('link', 'Bağlantı ile davet et', openInvite)),
      );
    }

    if (info.membersUnavailable && members.length > 0) {
      membersCard.append(
        h('div', 'wp-grp-banner is-warn', h('span', 'wp-grp-banner-text', 'Üye listesinin tamamı şu an alınamadı.')),
      );
    }

    if (members.length > 0) {
      const searchInput = h('input', 'wp-search-input');
      searchInput.type = 'search';
      searchInput.placeholder = 'Üye veya numara ara…';
      searchInput.setAttribute('aria-label', 'Üye ara');

      const clearBtn = h('button', 'wp-search-clear', svgIcon('x'));
      clearBtn.type = 'button';
      clearBtn.hidden = true;
      clearBtn.title = 'Aramayı temizle';
      clearBtn.setAttribute('aria-label', 'Aramayı temizle');

      const searchBox = h('div', 'wp-search-box wp-grp-search', svgIcon('search'), searchInput, clearBtn);
      const listEl = h('div', 'wp-grp-list wp-grp-member-list');
      memberList = listEl;

      const renderMemberRows = (query: string) => {
        const needle = fold(query.trim());
        const filtered = needle
          ? members.filter((m) => {
              const name = fold(m.name || '');
              const phone = fold(m.phone || '');
              return name.includes(needle) || phone.includes(needle);
            })
          : members;

        if (!filtered.length) {
          listEl.replaceChildren(h('div', 'wp-grp-empty', 'Eşleşen üye bulunamadı.'));
          return;
        }

        const frag = document.createDocumentFragment();
        memberRows.clear();
        for (const member of filtered) {
          const primary = member.name || member.phone || 'Bilinmeyen üye';
          const showPhone = Boolean(member.phone && member.name && member.phone !== member.name);
          const roleEl = member.owner
            ? h('span', 'wp-grp-role is-owner', 'Kurucu')
            : member.admin
              ? h('span', 'wp-grp-role is-admin', 'Yönetici')
              : null;

          const can = memberActions(info, member);
          const active = can.message || can.admin;
          const nameLine = h('div', 'wp-grp-member-name', primary);
          if (member.name || member.phone) asWritten(nameLine);
          const row = h(
            active ? 'button' : 'div',
            active ? 'wp-grp-member-row is-clickable' : 'wp-grp-member-row',
            makeAvatarEl(primary, member.phone || primary, undefined, 'wp-avatar is-sm'),
            h(
              'div',
              'wp-grp-member-info',
              nameLine,
              showPhone ? asWritten(h('div', 'wp-grp-member-phone', member.phone)) : null,
            ),
            member.me ? h('span', 'wp-grp-role is-me', 'Siz') : null,
            roleEl,
          );
          if (row instanceof HTMLButtonElement) {
            row.type = 'button';
            row.setAttribute('aria-haspopup', 'menu');
            row.addEventListener('click', () => openMemberMenu(info, member, row));
            row.addEventListener('contextmenu', (ev) => {
              ev.preventDefault();
              // the keyboard's menu key has no place of its own
              openMemberMenu(info, member, row, ev.clientX || ev.clientY ? { x: ev.clientX, y: ev.clientY } : undefined);
            });
            if (member.id) memberRows.set(member.id, row);
          }
          frag.append(row);
        }
        listEl.replaceChildren(frag);
      };

      searchInput.addEventListener('input', () => {
        memberQuery = searchInput.value;
        clearBtn.hidden = !memberQuery;
        renderMemberRows(memberQuery);
      });

      clearBtn.addEventListener('click', () => {
        searchInput.value = memberQuery = '';
        clearBtn.hidden = true;
        renderMemberRows('');
        searchInput.focus();
      });

      // drawn again when the linked groups are refreshed: what was typed stays
      memberSearch = searchInput;
      searchInput.value = memberQuery;
      clearBtn.hidden = !memberQuery;
      renderMemberRows(memberQuery);
      membersCard.append(searchBox, listEl);
    } else {
      membersCard.append(
        h(
          'div',
          info.membersUnavailable ? 'wp-grp-banner is-warn' : 'wp-grp-empty',
          info.membersUnavailable
            ? h('span', 'wp-grp-banner-text', 'Üye listesi bu sohbet için şu an alınamadı.')
            : memberCount > 0
              ? 'Üye listesi bu sohbet için paylaşılmadı.'
              : 'Üye bilgisi bulunmuyor.',
        ),
      );
    }

    sections.push(membersCard);

    // 7. Leaving, at the very bottom
    if (canManage) {
      const target = currentChat;
      sections.push(h('div', 'wp-grp-card', dangerRow('exit', 'Gruptan çık', (btn) => {
        confirmAction({
          title: 'Gruptan çıkılsın mı?',
          who: groupLabel(info.name, ''),
          text: 'Bu gruptan yeni mesaj almayacaksınız. Grup yöneticileri çıktığınızı görür.',
          label: 'Gruptan çık',
          from: btn,
          task: () => manage!(target, 'leave'),
          done: () => {
            dismiss();
            notify?.('Gruptan çıkıldı.', 'ok');
          },
        });
      })));
    }
    body.replaceChildren(...sections);
    body.scrollTop = 0;
  };

  /** Asks for the open group again without leaving the page; what is shown stays until the answer is there. */
  async function refreshChildren(btn: HTMLButtonElement, label: HTMLElement, status: HTMLElement): Promise<void> {
    if (btn.getAttribute('aria-disabled') === 'true') return;
    // Not `disabled`: that would drop the keyboard focus while waiting.
    btn.setAttribute('aria-disabled', 'true');
    label.textContent = 'Yenileniyor…';

    const token = activeRequestToken;
    const targetChat = currentChat;
    try {
      const result = await load(targetChat, { refresh: true });
      if (!isStillActive(token)) return;
      if (!result || typeof result !== 'object' || result.ok === false) throw new Error();
      const info = normalizeInfo(result, targetChat);
      if (activeView !== 'info') {
        currentInfo = info; // shown when the user comes back from the archive
        return;
      }
      const hadFocus = document.activeElement === btn;
      const searching = Boolean(memberSearch && document.activeElement === memberSearch);
      const scroll = body.scrollTop;
      renderInfo(info);
      body.scrollTop = scroll;
      if (hadFocus) ((childrenRefreshBtn as HTMLButtonElement | null) || closeBtn).focus({ preventScroll: true });
      else if (searching) memberSearch?.focus({ preventScroll: true });
    } catch {
      if (!isStillActive(token)) return;
      status.textContent = 'Bağlı gruplar yenilenemedi. Tekrar deneyin.';
      label.textContent = 'Yenile';
      btn.setAttribute('aria-disabled', 'false');
    }
  }

  async function loadTarget(targetChat: string): Promise<void> {
    forgetPhotos();
    closeLightbox();
    if (layers.length) closeLayer(layers[0]);
    editing = null;
    currentChat = targetChat;
    currentInfo = null;
    memberQuery = '';
    activeView = 'info';
    activeTab = 'media';
    libState = createLibraryState();
    libSlot = null;

    const token = ++activeRequestToken;
    renderLoading();

    try {
      const result = await load(targetChat);
      if (!isStillActive(token)) return;
      if (!result || typeof result !== 'object' || result.ok === false) {
        const msg =
          (result && typeof result.error === 'string' && result.error.trim()) ||
          (contact ? 'Sunucudan geçerli kişi bilgisi dönmedi.' : 'Sunucudan geçerli grup bilgisi dönmedi.');
        renderError(targetChat, msg);
        return;
      }
      const info = contact ? normalizeContact(result, targetChat) : normalizeInfo(result, targetChat);
      renderInfo(info);
      if (library && !info.community) void loadLibraryPage(false);
    } catch (err: any) {
      if (!isStillActive(token)) return;
      const msg =
        (err && typeof err.message === 'string' && err.message.trim()) ||
        'Bağlantı hatası oluştu.';
      renderError(targetChat, msg);
    }
  }

  void loadTarget(initialChat);

  /** Escape: closes only what is on top of the page; false when there is nothing. */
  return () => {
    if (lightboxEl) closeLightbox();
    else if (layers.length) closeLayer(layers[layers.length - 1]);
    else if (editing) stopEdit();
    else {
      forgetPhotos(); // the panel closes the window
      return false;
    }
    return true;
  };
}
