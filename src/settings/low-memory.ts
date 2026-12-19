// Both preferences live in companion.json. Only Electron's graphics switch needs a restart.
export function lowMemorySection(page: HTMLElement, api: any) {
  const box = document.createElement('section');
  box.className = 'setting-section low-memory';
  box.innerHTML =
    '<h3>Bellek kullanımı</h3><label><input id="low-memory" type="checkbox"> Düşük bellek modu</label>' +
    '<p class="hint">Grafik hızlandırmayı kapatır; Charles daha az bellek kullanır, hareketli animasyonlarda işlemciyi biraz daha çok kullanır. Charles yeniden başlatılınca geçerli olur.</p>' +
    '<p class="hint">Yerel ses modellerini bellekte daha kısa süre tutar. GPU tercihini değiştirmez.</p>' +
    '<button id="low-memory-restart" type="button" hidden>Yeniden başlat</button>';
  const usage = document.createElement('section');
  usage.className = 'setting-section low-usage';
  usage.innerHTML =
    '<h3>İşlem yükü</h3><label><input id="low-usage" type="checkbox"> Düşük kullanım modu</label>' +
    '<p class="hint">Arka plan kontrollerini ve animasyonları yavaşlatır. Hey Charles, dikte ve ses dosyalarını yazıya dökme yalnızca CPU kullanır. Kapalıyken uygun GPU kullanılır.</p>';
  page.append(box, usage);
  const memory = box.querySelector<HTMLInputElement>('#low-memory')!;
  const light = usage.querySelector<HTMLInputElement>('#low-usage')!;
  const restart = box.querySelector<HTMLButtonElement>('#low-memory-restart')!;
  let running = false;
  const paint = (v: any) => {
    const preferences = v?.preferences || v;
    memory.checked = preferences?.lowMemory === true;
    light.checked = preferences?.lowUsage === true;
    document.body.dataset.lowUsage = String(light.checked);
    restart.hidden = memory.checked === running;
  };
  void Promise.all([api.lowMemoryActive(), api.companionRead()])
    .then(([active, v]) => {
      running = !!active;
      paint(v);
    })
    .catch(() => {});
  const save = async (target: HTMLInputElement, key: string) => {
    memory.disabled = light.disabled = true;
    try {
      paint(await api.companionSave({ [key]: target.checked }));
    } catch {
      target.checked = !target.checked;
    } finally {
      memory.disabled = light.disabled = false;
    }
  };
  memory.onchange = () => void save(memory, 'lowMemory');
  light.onchange = () => void save(light, 'lowUsage');
  restart.onclick = () => {
    restart.disabled = true;
    void api.appRestart().catch(() => (restart.disabled = false));
  };
}
