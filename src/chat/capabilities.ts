// v0.9.25: what each AI connection can do from the + menu. The same table lives in
// app/ai/provider-drawing.cjs (main checks it again); test/v0925.test.cjs keeps the two equal.
export type MenuTask = 'attach' | 'video' | 'video-native' | 'image' | 'web' | 'research';

export const CAPABILITIES: Record<string, MenuTask[]> = {
  gpt: ['attach', 'video', 'image', 'web', 'research'],
  gemini: ['attach', 'video', 'video-native', 'image', 'web', 'research'],
  claude: ['attach', 'video', 'image', 'web', 'research'],
  cursor: ['attach', 'video'],
  abacus: ['attach', 'video'],
  evren: ['attach', 'video', 'image'],
  // v0.9.27: pictures are drawn as with Claude and EVREN
  copilot: ['attach', 'video', 'image'],
  // v1.2.4: local models can read attachments, including pictures
  local: ['attach'],
};

export function providerOf(model: string): string {
  const raw = String(model || '');
  if (raw.startsWith('charles:') && typeof document !== 'undefined') {
    const select = document.getElementById('model') as HTMLSelectElement | null;
    const opt = [...(select?.options || [])].find((o) => o.value === raw);
    const lead = opt?.dataset.leadModel || '';
    if (lead && !lead.startsWith('charles:')) return providerOf(lead);
  }
  const m = /^(gemini|claude|cursor|abacus|evren|copilot|local):/.exec(raw);
  return m ? m[1] : 'gpt';
}

export function supports(model: string, task: string): boolean {
  return (CAPABILITIES[providerOf(model)] || []).includes(task as MenuTask);
}
