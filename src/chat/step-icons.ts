// v1.2.5: 16 monochrome thin-stroke SVGs for chat step rows, plus shared chevron and copy icons.
// All icons sit on a 24x24 grid (16x16 for the chevron) and use currentColor so island and panel
// share the exact same crisp line art.

const wrap = (body: string, box = '0 0 24 24', stroke = '1.65') =>
  `<svg viewBox="${box}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export type StepIconName =
  | 'command'
  | 'fileChange'
  | 'fileRead'
  | 'tool'
  | 'search'
  | 'imageView'
  | 'imagePreview'
  | 'subagent'
  | 'plan'
  | 'reasoning'
  | 'compaction'
  | 'project'
  | 'reviewStart'
  | 'reviewDone'
  | 'sleep'
  | 'action';

export const STEP_ICONS: Record<StepIconName, string> = {
  // 1. Komut: >_ inside rounded terminal frame
  command: wrap(
    '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="m7 9.2 3 2.5-3 2.5"/><path d="M11.8 14.2h4.7"/>',
  ),
  // 2. Dosya değişikliği: folded paper + diagonal pencil
  fileChange: wrap(
    '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21H11"/><path d="M14 3v4.5a1 1 0 0 0 1 1h4.5"/><path d="M14 3l5.5 5.5v2.3"/><path d="m14.2 19.8 5.6-5.6a1.4 1.4 0 0 0-2-2l-5.6 5.6-.7 2.7 2.7-.7Z"/><path d="m16.7 13.3 2 2"/>',
  ),
  // 3. Dosya okuma: folded page + three text lines
  fileRead: wrap(
    '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8.5Z"/><path d="M14 3v5.5h5.5"/><path d="M8.5 12h7M8.5 15h7M8.5 18h4.5"/>',
  ),
  // 4. Araç: diagonal open-end wrench with handle hole
  tool: wrap(
    '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.1-3.1a5.5 5.5 0 0 1-7.4 7.4l-6.6 6.6a2.1 2.1 0 0 1-3-3l6.6-6.6a5.5 5.5 0 0 1 7.4-7.4l-3.1 3.1Z"/><circle cx="6.2" cy="17.8" r="0.6"/>',
  ),
  // 5. Arama: globe + magnifying glass at bottom right
  search: wrap(
    '<path d="M20.3 11.8A8.5 8.5 0 1 0 11.8 20.3"/><path d="M3.5 12h10.2"/><path d="M4.8 7.8h14.4"/><path d="M4.8 16.2H11"/><path d="M12 3.5c-2.5 2.4-3.8 5.3-3.8 8.5s1.3 6.1 3.8 8.5"/><path d="M12 3.5c2.2 2.1 3.4 4.6 3.7 7.4"/><circle cx="16.5" cy="16.5" r="3.1"/><path d="m18.9 18.9 2.6 2.6"/>',
  ),
  // 6. Görsel incelendi: picture frame (mountains + sun) + eye at bottom right
  imageView: wrap(
    '<path d="M19.5 11.6V6A1.5 1.5 0 0 0 18 4.5H5A1.5 1.5 0 0 0 3.5 6v10A1.5 1.5 0 0 0 5 17.5h4.7"/><path d="m4 15.5 4.2-4.5 3.2 3.1 1.8-1.7 1.4 1.3"/><circle cx="14.2" cy="8.5" r="1.3"/><path d="M11.5 17.5s2.1-3.2 5-3.2 5 3.2 5 3.2-2.1 3.2-5 3.2-5-3.2-5-3.2Z"/><circle cx="16.5" cy="17.5" r="1.4"/>',
  ),
  // 7. Görsel önizleme: stacked picture frames
  imagePreview: wrap(
    '<path d="M7.5 7.5V5A1.5 1.5 0 0 1 9 3.5h10A1.5 1.5 0 0 1 20.5 5v9.5A1.5 1.5 0 0 1 19 16h-2"/><rect x="3.5" y="7.5" width="13.5" height="12" rx="1.5"/><path d="m4 17 3.6-3.8 2.9 2.8 2-2 4 3.5"/><circle cx="13.2" cy="11.2" r="1.1"/>',
  ),
  // 8. Yardımcı ajan: two people silhouettes
  subagent: wrap(
    '<circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0v.5h-11Z"/><circle cx="16.8" cy="9.2" r="2.3"/><path d="M16.5 14a4.2 4.2 0 0 1 4.2 4.2v.3h-4.7"/>',
  ),
  // 9. Plan: three vertically connected circles (middle checked) + three lines
  plan: wrap(
    '<circle cx="6" cy="5.5" r="1.8"/><circle cx="6" cy="12" r="2"/><path d="m5.2 12 .6.6 1.3-1.4"/><circle cx="6" cy="18.5" r="1.8"/><path d="M6 7.3V10M6 14v2.7"/><path d="M11 5.5h8.5M11 12h8.5M11 18.5h8.5"/>',
  ),
  // 10. Düşünme özeti: thought cloud with two summary lines + small bubbles
  reasoning: wrap(
    '<path d="M8.5 15.5h7.8a3.7 3.7 0 0 0 .5-7.3A4.8 4.8 0 0 0 7.7 7a3.8 3.8 0 0 0 .8 8.5Z"/><path d="M9.5 10.3h5M9.5 13h3.2"/><circle cx="7.2" cy="18.3" r="1.2"/><circle cx="4.8" cy="20.4" r="0.8"/>',
  ),
  // 11. Sohbet bağlamı özetlendi: vertical arrows pointing toward two middle lines
  compaction: wrap(
    '<path d="M12 3v5.5m-2.8-2.6L12 8.7l2.8-2.8"/><path d="M6.5 10.8h11M6.5 13.4h11"/><path d="M12 21v-5.5m-2.8 2.6L12 15.3l2.8 2.8"/>',
  ),
  // 12. Proje: folder with code brackets <>
  project: wrap(
    '<path d="M3.5 6.8A1.8 1.8 0 0 1 5.3 5h3.9l1.8 2h7.7A1.8 1.8 0 0 1 20.5 8.8v9.4a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8Z"/><path d="M3.5 9.2h17"/><path d="m10 12.6-2 2 2 2m4-4 2 2-2 2"/>',
  ),
  // 13. İnceleme başladı: magnifying glass with play triangle
  reviewStart: wrap(
    '<circle cx="10.5" cy="10.5" r="6.8"/><path d="m15.5 15.5 4.8 4.8"/><path d="M9 7.8v5.4l4.5-2.7Z"/>',
  ),
  // 14. İnceleme tamamlandı: magnifying glass with checkmark
  reviewDone: wrap(
    '<circle cx="10.5" cy="10.5" r="6.8"/><path d="m15.5 15.5 4.8 4.8"/><path d="m7.7 10.7 2 2 3.8-4.1"/>',
  ),
  // 15. Bekleme: hourglass
  sleep: wrap(
    '<path d="M6.5 3.5h11M6.5 20.5h11M8 3.5v3.2c0 2 1.8 3.6 4 5.3-2.2 1.7-4 3.3-4 5.3v3.2M16 3.5v3.2c0 2-1.8 3.6-4 5.3 2.2 1.7 4 3.3 4 5.3v3.2"/><path d="M9.5 7.5h5M9.2 18.5l2.8-2.3 2.8 2.3"/>',
  ),
  // 16. İşlem: isometric 3D cube
  action: wrap(
    '<path d="M12 3.2 19.5 7.5v9L12 20.8 4.5 16.5v-9Z"/><path d="M12 12 19.5 7.5M12 12 4.5 7.5M12 12v8.8"/>',
  ),
};

export const STEP_CHEVRON_SVG = wrap('<path d="m6 4 4 4-4 4"/>', '0 0 16 16', '1.7');
export const STEP_COPY_SVG = wrap(
  '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h4"/>',
);
export const STEP_CHECK_SVG = wrap('<path d="M5 12.5 9.5 17 19 7.5"/>');

const TYPE_ICON: Record<string, StepIconName> = {
  commandExecution: 'command',
  fileChange: 'fileChange',
  mcpToolCall: 'tool',
  dynamicToolCall: 'tool',
  webSearch: 'search',
  imageView: 'imageView',
  toolImages: 'imagePreview',
  collabAgentToolCall: 'subagent',
  subAgentActivity: 'subagent',
  plan: 'plan',
  reasoning: 'reasoning',
  contextCompaction: 'compaction',
  enteredReviewMode: 'reviewStart',
  exitedReviewMode: 'reviewDone',
  sleep: 'sleep',
};

export function stepIconKey(type: string, label: string): StepIconName {
  if (label === 'Dosya okuma') return 'fileRead';
  if (label === 'Proje') return 'project';
  return TYPE_ICON[type] || 'action';
}

export function stepIconSvg(type: string, label: string): string {
  return STEP_ICONS[stepIconKey(type, label)];
}
