export function workspaceUI(api: any, notice: (s: string) => void, attempt: any) {
  const $ = (id: string) => document.getElementById(id)!;
  const button = (label: string, run: () => any) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = () => attempt(run);
    return b;
  };
  const explorer=$('explorer-menu') as HTMLInputElement;
  function showMenu(mode:string){
    explorer.checked=mode==='modern'||mode==='classic';
    $('explorer-state').textContent=mode==='classic'?'Daha fazla seçenek göster → Charles ile':mode==='modern'?'Charles ile':'';
  }
  explorer.onchange=()=>attempt(async()=>{
    explorer.disabled=true;
    try{ showMenu(await api.explorerMenu(explorer.checked)); }
    catch(e){showMenu((await api.personalRead()).explorerMenu);throw e;}
    finally{explorer.disabled=false;}
  });
  function paint(data: any) {
    showMenu(data.explorerMenu);
    ($('auto-review') as HTMLInputElement).checked = !!data.secondOpinion;
    ($('internet-access') as HTMLInputElement).checked = !!data.internet;
    ($('access-mode') as HTMLSelectElement).value = data.access || 'ask';
  }
  $('auto-review').onchange = () => attempt(async () => {
    try { paint(await api.personalEdit('secondOpinion',{value:($('auto-review') as HTMLInputElement).checked})); }
    catch(e) { paint(await api.personalRead()); throw e; }
  });
  // v1.2.4: the provider's own web tools in every message the user writes (app/ai/provider-tools.cjs)
  $('internet-access').onchange = () => attempt(async () => {
    try {
      paint(await api.personalEdit('internet', { value: ($('internet-access') as HTMLInputElement).checked }));
      notice('İnternet erişimi seçimi sonraki mesajdan itibaren uygulanacak.');
    } catch (e) {
      paint(await api.personalRead());
      throw e;
    }
  });
  $('access-mode').onchange = () =>
    attempt(async () => {
      const select = $('access-mode') as HTMLSelectElement;
      try {
        paint(await api.personalEdit('access', { value: select.value }));
        notice('Erişim seçimi sonraki mesajdan itibaren uygulanacak.');
      } catch (e) {
        paint(await api.personalRead());
        throw e;
      }
    });
  $('capture-button').onclick = () => attempt(() => api.capture());
  function renderSearch(result: any, host: HTMLElement) {
    host.replaceChildren();
    const note = document.createElement('p');
    note.className = 'hint';
    note.textContent = result.note;
    host.append(note);
    for (const item of result.items) {
      const row = document.createElement('div');
      row.className = 'file-result';
      const title = document.createElement('strong');
      title.textContent = item.name;
      const info = document.createElement('small');
      info.textContent = item.path;
      const snippet = document.createElement('p');
      snippet.textContent = item.snippet;
      row.append(
        title,
        info,
        snippet,
        button('Aç', () => api.libraryOpen(item.id)),
        button('Klasörde göster', () => api.libraryOpen(item.id, true)),
      );
      host.append(row);
    }
  }
  api.onPersonal(paint);
  void attempt(async () => paint(await api.personalRead()));
  return { renderSearch };
}
