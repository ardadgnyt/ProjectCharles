// v0.7.1 SpecialBeta: stroke icons for the workspace window, on a 24×24 grid.

export const ICONS: Record<string, string> = {
  // v0.9.2: Gönder (Quick Share & AirDrop)
  send: 'M21 3 3 10.5l7.5 3L13.5 21 21 3zM10.5 13.5 21 3',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h3v3h-3zM17 17h3v3h-3zM14 19h2M19 14v2',
  phone: 'M7.5 3.5h9a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5a1.5 1.5 0 0 1 1.5-1.5zM11 17.5h2',
  radar: 'M12 12m-2 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7.8 7.8a6 6 0 0 1 8.4 0M16.2 16.2a6 6 0 0 1-8.4 0M5 5a10 10 0 0 1 14 0M19 19a10 10 0 0 1-14 0',
  // v0.8.8
  project:
    'M4 8.5h16v10.5H4zM9 8.5V6.2c0-.9.7-1.7 1.7-1.7h2.6c1 0 1.7.8 1.7 1.7v2.3M4 13.2h16M11 13.2v1.8h2v-1.8',
  // v0.8.0
  blocks: 'M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM16.5 13.5v6M13.5 16.5h6',
  // v0.7.7
  undo: 'M9 7.5 5 11.5l4 4M5.5 11.5h8.5a4.5 4.5 0 0 1 0 9H11',
  stop: 'M7.5 7.5h9v9h-9z',
  mention: 'M21.5 12a9.5 9.5 0 1 0-4.5 8.08M16 8v5a2.75 2.75 0 0 0 5.5 0v-1M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  link: 'M10 14a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.5 6.8M14 10a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.3-1.3',
  queue: 'M8.5 6.5h11M8.5 12h11M8.5 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01',
  diff: 'M8 4.5v9M3.5 9h9M3.5 18.5h9M15.5 4.5l5 5-5 5',
  compass: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM15.5 8.5l-2 5-5 2 2-5z',
  gear: 'M10 3.5h4l.6 2.3 1.9 1.1 2.3-.7 2 3.5-1.7 1.6v2.2l1.7 1.6-2 3.5-2.3-.7-1.9 1.1-.6 2.3h-4l-.6-2.3-1.9-1.1-2.3.7-2-3.5 1.7-1.6v-2.2L3.2 9.7l2-3.5 2.3.7 1.9-1.1zM12 9.3a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4z',
  chat: 'M4 5.5h16v10H10l-4 3.5v-3.5H4z',
  plus: 'M12 5v14M5 12h14',
  pencil: 'M4.5 19.5l4-1 10.5-10.5-3-3L5.5 15.5l-1 4z',
  compose: 'M12 4.5H6.2c-1 0-1.7.8-1.7 1.7v11.6c0 1 .8 1.7 1.7 1.7h11.6c1 0 1.7-.8 1.7-1.7V12M17.6 3.9l2.5 2.5-7.6 7.6-3.2.7.7-3.2z',
  search: 'M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5',
  folder: 'M3.5 7.2c0-1 .8-1.7 1.7-1.7h4.1l2 2.2h7.5c1 0 1.7.8 1.7 1.7v8.4c0 1-.8 1.7-1.7 1.7H5.2c-1 0-1.7-.8-1.7-1.7ZM3.5 10h17',
  chevronDown: 'M6.5 9.5 12 15l5.5-5.5',
  chevronLeft: 'M14.5 6 8.5 12l6 6',
  chevronRight: 'M9.5 6l6 6-6 6',
  dots: 'M6 12h.01M12 12h.01M18 12h.01',
  sidebar: 'M3.5 5h17v14h-17zM9 5v14',
  island: 'M5 5h14a2 2 0 0 1 2 2v1.5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a2 2 0 0 1 2-2zM8 15.5h8M10 19h4',
  minimize: 'M6 12h12',
  maximize: 'M6.5 6.5h11v11h-11z',
  restore: 'M8.5 8.5h9v9h-9zM6.5 15.5V6.5h9',
  x: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  mail: 'M3.5 6h17v12h-17zM4 6.5l8 6.5 8-6.5',
  checklist: 'M9 4.5h6M8.5 3.5h7v3h-7zM6 5.5H5v15h14v-15h-1M8.5 12l2 2 4-4',
  calendar: 'M4.5 6h15v14h-15zM4.5 10h15M8.5 3.5V7M15.5 3.5V7',
  home: 'M4 11 12 4.5l8 6.5M6 9.5V20h12V9.5M10 20v-5.5h4V20',
  calculator: 'M5 2h14v20H5zM8 5h8v4H8zM8 13h.1M12 13h.1M16 13h.1M8 17h.1M12 17h.1M16 17h.1',
  chart: 'M5 20v-7M10 20V6M15 20v-9M20 20V9',
  pulse: 'M3 12h4l3-7 4 14 3-7h4',
  cpu: 'M8 8h8v8H8zM5 6h14v12H5zM9 3v3M15 3v3M9 18v3M15 18v3M2 10h3M2 14h3M19 10h3M19 14h3',
  gpu: 'M3 7h18v10H3zM3 20V7M7 17v3M12 17v3M8.5 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M16.5 10h2M16.5 14h2',
  ram: 'M3 8h18v7H3zM3 18h18M7 8v7M11 8v7M15 8v7M19 8v7',
  refresh: 'M19 12a7 7 0 1 1-2.1-5M19.5 4.5V9H15',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3',
  wave: 'M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4',
  arrowUp: 'M12 19V5M6 11l6-6 6 6',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  check: 'M5 12.5 9.5 17 19 7.5',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z',
  thermo: 'M10 13.5V5a2 2 0 0 1 4 0v8.5a4 4 0 1 1-4 0zM12 9v7',
  walk: 'M13 4.5a1.5 1.5 0 1 0 0 .01M10 21l2-6 2.5 2.5V21M8 12l2.5-4.5 3 1 2 3.5M11 15l1-4.5',
  moon: 'M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z',
  shuffle: 'M4 7h3.5c4 0 5 10 9 10H20M17.5 14.5 20 17l-2.5 2.5M4 17h3.5c1.4 0 2.4-1.2 3.3-2.7M14 9.3c.8-1.3 1.7-2.3 3-2.3H20M17.5 4.5 20 7l-2.5 2.5',
  prev: 'M7 6v12M18 6l-8.5 6 8.5 6z',
  next: 'M17 6v12M6 6l8.5 6L6 18z',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 5.5v13M15.5 5.5v13',
  repeat: 'M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3',
  music: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  trash: 'M5 7h14M10 4h4M7 7l1 13h8l1-13M10 11v6M14 11v6',
  pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7',
  // v0.9.14: Araçlar
  wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.2L4 16.8V20h3.2l5.3-5.3a4 4 0 0 0 5.2-5.4l-2.4 2.4-2.6-.6-.6-2.6z',
  pipette: 'M14.5 4.5a2.3 2.3 0 0 1 3.3 0l1.7 1.7a2.3 2.3 0 0 1 0 3.3l-1.8 1.8M13 6l5 5M15.5 8.5 7 17l-3 1 1-3 8.5-8.5',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15L6 16zM10 20.5a2 2 0 0 0 4 0',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5V12l3 2',
  timer: 'M12 21a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM12 9.5v4l2.5 1.5M10 2.5h4M12 2.5V6',
  reset: 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4',
  task: 'M5.5 4.5h13v15h-13zM9 12l2 2 4-4',
  // v0.9.13: a map location marker (the weather city)
  location: 'M12 20.5s-6-5.3-6-10.3a6 6 0 0 1 12 0c0 5-6 10.3-6 10.3zM12 12.4a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z',
  move: 'M5 12h14M15 8l4 4-4 4M3.5 6v12',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.5 20a7.5 7.5 0 0 1 15 0',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  server: 'M2.5 7l2-3.5q.5-1 1.7-1h11.6q1.2 0 1.7 1l2 3.5v12.5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2zM2.5 7h19M2.5 11.8h19M2.5 16.6h19M6 9.4h.01M9 9.4h.01M13 9.4h2M18 9.4h.01M6 14.2h.01M9 14.2h.01M13 14.2h2M18 14.2h.01M6 19h.01M9 19h.01M13 19h2M18 19h.01',
  brain: 'M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-1.5 5.3A3 3 0 0 0 9 18v1.5h6V18a3 3 0 0 0 4.5-5.2A3 3 0 0 0 18 7.5a3 3 0 0 0-3-3 3 3 0 0 0-3 1 3 3 0 0 0-3-1zM12 5.5v14',
  lock: 'M6.5 11h11v9h-11zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  speaker: 'M3 9h4l5-4v14l-5-4H3zM16 8.5a5 5 0 0 1 0 7M19 5.5a9 9 0 0 1 0 13',
  globe: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0ZM2.5 12h19M12 2.5c-5 5-5 14 0 19 5-5 5-14 0-19Z',
  puzzle: 'M9 4h4v2a1.8 1.8 0 1 0 3.6 0V4H20v5.5h-2a1.8 1.8 0 1 0 0 3.6h2V20h-5.5v-2a1.8 1.8 0 1 0-3.6 0v2H4v-6.4h2a1.8 1.8 0 1 0 0-3.6H4V4h5z',
  keyboard: 'M3 6.5h18v11H3zM6.5 10h1M10 10h1M13.5 10h1M17 10h.5M7 14h10',
  bolt: 'M13 3 5 13h6l-1 8 8-10h-6l1-8z',
  palette: 'M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.6-.8 1.6-1.6 0-1.3-1-1.5-1-2.6 0-.9.8-1.6 1.7-1.6h2.2A3.5 3.5 0 0 0 20 11.2c0-4.3-3.6-7.7-8-7.7zM7.5 11h.01M10 7.5h.01M14.5 7.5h.01',
  window: 'M3.5 5h17v14h-17zM3.5 9h17',
  copy: 'M8.5 8.5h11v11.5h-11zM5 15.5V4h11',
  terminal: 'M3.5 5.5h17v13h-17zM7 10l3 2.5L7 15M12.5 15H17',
  file: 'M6 3.5h8l4 4v13H6zM14 3.5v4h4',
  code: 'M8.5 7l-5 5 5 5M15.5 7l5 5-5 5',
  tv: 'M3.5 5.5h17v11h-17zM9 20h6M12 16.5V20',
  curtain: 'M4 4h16M5 4v15c2-1 3-4 3-8s-1-6-3-7M19 4v15c-2-1-3-4-3-8s1-6 3-7M9 4c0 6 1 11 3 15 2-4 3-9 3-15',
  snow: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5',
  plug: 'M6.5 4.5h11v15h-11zM10 9v2M14 9v2M10.5 15h3',
  fan: 'M12 12m-1.5 0a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0M12 10.5C11 6 12.5 3.5 15 4.5s1 5-1.5 6.5M13.5 12.5c4.5 1 6 3.5 4.5 5.5s-4.5.5-5.5-2.5M10.5 12.5c-3.5 3-6.5 3-6.5.5s2.5-4 6.5-2',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  external: 'M13 4.5h6.5V11M19.5 4.5 11 13M10 6H5.5v12.5H18V14',
  panelRight: 'M3.5 5h17v14h-17zM14 5v14',
  github: 'M12 3.5a8.5 8.5 0 0 0-2.7 16.6c.4.1.6-.2.6-.4v-1.6c-2.4.5-2.9-1-2.9-1-.4-1-1-1.3-1-1.3-.8-.5.1-.5.1-.5.9.1 1.3.9 1.3.9.8 1.3 2 .9 2.5.7.1-.6.3-.9.6-1.1-1.9-.2-3.9-1-3.9-4.2 0-.9.3-1.7.9-2.3-.1-.2-.4-1.1.1-2.3 0 0 .7-.2 2.3.9a8 8 0 0 1 4.2 0c1.6-1.1 2.3-.9 2.3-.9.5 1.2.2 2.1.1 2.3.5.6.9 1.4.9 2.3 0 3.3-2 4-3.9 4.2.3.3.6.8.6 1.6v2.4c0 .2.2.5.6.4A8.5 8.5 0 0 0 12 3.5z',
  clipboard: 'M9 5H5v16h14V5h-4M9 3h6v4H9zM9 12h6M9 16h4',
  scissors: 'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8 8l12 12M8 16 20 4',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  // v1.1.0: a chat out to a file (export) and back in (import)
  upload: 'M12 15V4M7 9l5-5 5 5M5 20h14',
  searchFile: 'M6 3.5h8l4 4v5M14 3.5v4h4M6 3.5v17h6M17 15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM19 19.5l1.8 1.8',
  // v1.1.2: subagents right-side column toggle
  agents: 'M9 8m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M4 18a5 5 0 0 1 10 0M17.5 9.5m-2.2 0a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M15 18a4 4 0 0 1 6 0',
  // v1.3.0: original hub-and-spoke team orchestration icon for Settings -> Alt Ajanlar
  subagentHub: 'M12 5.5m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M12 8v4M5.5 16v-2a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2M12 12v4.5M5.5 18.5m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 18.5m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M18.5 18.5m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  cloudSync: 'M7 18h10a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.2 8.4 3.8 3.8 0 0 0 7 18zM10 13.5l2-2 2 2M12 11.5V16',
  whatsapp:
    'M4.6 16.2A8.5 8.5 0 1 1 7.8 19.4L3.5 20.5zM8.9 7.9h1.3c.3 0 .6.2.7.5l.5 1.4c.1.3 0 .6-.2.8l-.8.8q.6 1.7 2.4 2.4l.8-.8c.2-.2.5-.3.8-.2l1.4.5c.3.1.5.4.5.7v1.3c0 .5-.4.9-.9.9q-5.6-.3-7.4-7.4c0-.5.4-.9.9-.9z',
};

export function icon(name: string, cls = ''): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name] ?? '');
  svg.append(path);
  return svg;
}

/** document.createElement with a class, text and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const c of children) if (c) node.append(c);
  return node;
}

export function iconButton(name: string, label: string, onclick: () => void, cls = 'ws-icon'): HTMLButtonElement {
  const b = el('button', cls, icon(name));
  b.type = 'button';
  b.dataset.tip = label;
  b.setAttribute('aria-label', label);
  b.onclick = onclick;
  return b;
}
