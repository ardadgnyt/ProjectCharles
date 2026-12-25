'use strict';
// v1.1.8: System instruction profiles for Charles built-in AI extensions.

function buildInstructions({
  activeIds = [],
  registry = null,
  lazyRouter = false,
  toolNames = [], searchableNames = [], disabled = [],
  repoMapBlock = '',
  memoryHint = '',
  graphHint = '',
} = {}) {
  const active = new Set(activeIds);
  const parts = [];

  if (toolNames.length) parts.push('Doğrudan çağrılabilen araçlar: ' + toolNames.join(', ') + '.');
  if (lazyRouter) {
    const summary = searchableNames.slice(0, 16).join(', ') + (searchableNames.length > 16 ? '…' : '');
    parts.push('Aramayla erişilen araçlar: ' + summary +
      '. charles_search_tools ile bul, dönen tam adı ve uygun arguments nesnesini charles_call_tool ile gönder.');
  }
  if (disabled.length) parts.push('Bu turda kapalı eklentiler: ' + disabled.join(', ') +
    '. Kullanıcıya kapalı olduğunu açıkla, çalıştırmış gibi yanıt verme.');

  // v1.2.6: an enabled extension is used on its own when the task fits; the user does not have to name it.
  const available = new Set([...toolNames, ...searchableNames]);
  const has = (...names) => names.some((n) => available.has(n));
  const usage = [];
  if (has('query_knowledge_graph', 'graph_impact_analysis')) {
    usage.push(
      'Graphify: kod tabanında bir dosya, sembol, modül veya ilişki araman gerektiğinde ham dosya taramasından ÖNCE `query_knowledge_graph`; bir dosyayı/fonksiyonu değiştirmeden veya refaktor etmeden önce `graph_impact_analysis` kullan.' +
        (has('build_knowledge_graph') ? ' Graf yoksa `build_knowledge_graph` ile oluştur.' : ''),
    );
  }
  if (has('get_repo_map')) usage.push('Kod Haritası: proje yapısını bilmediğin bir işe başlarken klasör gezmek yerine `get_repo_map` kullan.');
  if (has('find_symbol', 'read_symbol', 'find_references')) {
    usage.push('Sembol Gezintisi: bir fonksiyon/sınıfı incelerken tüm dosyayı okuma; `find_symbol`/`read_symbol` ile gövdeyi, `find_references` ile çağıranları getir.');
  }
  if (has('ast_search')) usage.push('ast-grep: yapısal kod desenlerini (çağrı biçimi, kalıp, API kullanımı) regex yerine `ast_search` ile ara.');
  if (has('resolve_library_docs', 'query_library_docs')) {
    usage.push('Context7: harici bir kütüphane/çerçeve API’si yazarken veya sürüme bağlı hata ayıklarken hafızana güvenme; `resolve_library_docs` → `query_library_docs` ile güncel belgeyi kontrol et.');
  }
  if (has('run_compact_command')) usage.push('Log Sıkıştırıcı: test, derleme, git gibi uzun çıktılı komutları `run_compact_command` ile çalıştır.');
  if (has('project_notes_read', 'project_notes_write')) {
    usage.push('Proje Defteri: projede bir işe başlarken `project_notes_read` ile önceki kararları oku; önemli mimari kararları, çözülen hataları ve açık görevleri bitirirken `project_notes_write` ile kaydet.');
  }
  if (has('search_ui_components', 'get_ui_component')) {
    usage.push('UI Bileşenleri: shadcn/ui bileşeni kullanırken kodu tahmin etme; `search_ui_components` ve `get_ui_component` ile gerçek kaynağı al.');
  }
  if (usage.length) {
    const lazy = lazyRouter && searchableNames.length ? ' Aramayla erişilenleri `charles_call_tool` ile çağır.' : '';
    parts.push(
      'Etkin AI eklentileri (ZORUNLU PROAKTİF KULLANIM): Kullanıcı bu eklentileri bilinçli olarak etkinleştirdi; kullanıcı adlarını anmasa veya ayrıca istemese bile uygun her adımda yerleşik ham dosya/arama/kabuk araçlarından ÖNCE bunları aktif biçimde kendiliğinden kullan.' + lazy + '\n- ' + usage.join('\n- '),
    );
  }

  // 1. Concise / Caveman token-saving profile
  if (active.has('concise_mode')) {
    parts.push(
      'Ekonomik yanıt modu açık: Gereksiz giriş, selamlama, övgü, dolgu cümle ve tekrarları tamamen atla. ' +
        'Kısa, doğrudan, bilgi yoğun yanıt ver; teknik doğruluktan ödün verme ama yapılan adımları gereksiz uzatma.',
    );
  }

  // 2. Workflow disciplines (Grill-Me / Plan-First & TDD)
  if (active.has('workflow_disciplines')) {
    const cfg = registry?.getConfig?.('workflow_disciplines') || { grillMe: true, tdd: false };
    const rules = [];
    if (cfg.grillMe !== false) {
      rules.push(
        'Planla ve Sorgula disiplini: Belirsiz veya yüksek etkili değişikliklerde doğrudan kod yazmaya atlama; önce kısa bir uygulama planı sun. Karar gerekiyorsa Charles soru kartında 1–3 net soru sor, seçenekleri liste olarak yazma.',
      );
    }
    if (cfg.tdd) {
      rules.push(
        'TDD disiplini: Her kod değişikliğinde önce beklenen davranışı doğrulayan test/kontrol kriterini belirle, küçük ve odaklanmış adımlarla uygula ve sonucu testle doğrula.',
      );
    }
    if (rules.length) parts.push(rules.join(' '));
  }

  // 3. Anti-Slop Design System & DESIGN.md
  if (active.has('design_system')) {
    parts.push(
      'Tasarım Sistemi (Anti-Slop) kuralı açık: Jenerik yapay zekâ arayüzlerinden (gereksiz mor degradeler, her yerde aynı yuvarlatılmış kart yığınları, rastgele ikonlar, düşük kontrast, tutarsız boşluklar) kaçın. ' +
        'Net tipografik hiyerarşi, 4/8px boşluk ritmi, erişilebilir renk kontrastı (WCAG AA), anlamlı boş/yükleniyor/hata durumları ve tutarlı tasarım tokenları uygula. ' +
        'Projede DESIGN.md varsa önce `read_design_doc` ile okuyup kurallarına sadık kal; yeni bir arayüz başlatırken kalıcı `DESIGN.md` öner.',
    );
  }

  // 4. Visual preview nudge when enabled
  if (active.has('ui_preview')) {
    parts.push(
      'Görsel Arayüz Denetçisi açık: HTML veya localhost üzerinde çalışan bir arayüzü değiştirdiğinde `inspect_ui` ile masaüstü/mobil görünümünü, konsol hatalarını ve taşmaları kendin kontrol edip düzelt.',
    );
  }

  // 5. Verify gate nudge
  if (active.has('verify_gate')) {
    parts.push(
      'Otomatik Kod Doğrulama açık: Proje dosyalarında değişiklik yaptıktan sonra cevabı bitirmeden önce `verify_project` ile lint/tip/test durumunu kontrol et.',
    );
  }

  // 6. Auto-injected RepoMap & Project Memory summaries
  if (memoryHint) parts.push(memoryHint.trim());
  if (graphHint) parts.push(graphHint.trim());
  if (repoMapBlock) parts.push(repoMapBlock.trim());

  return parts.length ? parts.join('\n') + '\n' : '';
}

module.exports = { buildInstructions };
