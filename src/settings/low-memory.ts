// Electron applies the graphics setting when Charles restarts.
export function lowMemorySection(page: HTMLElement, api: any) {
  const box = document.createElement('section');
  box.className = 'setting-section low-memory';
  box.innerHTML =
    '<h3>Bellek kullanımı</h3><label><input id="low-memory" type="checkbox"> Düşük bellek modu</label>' +
    '<p class="hint">Grafik hızlandırmayı kapatır; Charles daha az bellek kullanır, hareketli animasyonlarda işlemciyi biraz daha çok kullanır. Charles yeniden başlatılınca geçerli olur.</p>' +
    '<button id="low-memory-restart" type="button" hidden>Yeniden başlat</button>';
  page.append(box);
  const memory = box.querySelector<HTMLInputElement>('#low-memory')!;
  const restart = box.querySelector<HTMLButtonElement>('#low-memory-restart')!;
  let running = false;
  const paint = (v: any) => {
    const preferences = v?.preferences || v;
    memory.checked = preferences?.lowMemory === true;
    restart.hidden = memory.checked === running;
  };
  void Promise.all([api.lowMemoryActive(), api.companionRead()])
    .then(([active, v]) => {
      running = !!active;
      paint(v);
    })
    .catch(() => {});
  memory.onchange = async () => {
    memory.disabled = true;
    try {
      paint(await api.companionSave({ lowMemory: memory.checked }));
    } catch {
      memory.checked = !memory.checked;
    } finally {
      memory.disabled = false;
    }
  };
  restart.onclick = () => {
    restart.disabled = true;
    void api.appRestart().catch(() => (restart.disabled = false));
  };
}
