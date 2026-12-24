'use strict';
// v1.1.8: System instruction profiles for Charles built-in AI extensions.

function buildInstructions({
  activeIds = [],
  registry = null,
  lazyRouter = false,
  toolNames = [],
  repoMapBlock = '',
  memoryHint = '',
} = {}) {
  if (!activeIds.length) return '';
  const active = new Set(activeIds);
  const parts = [];

  // Tool availability summary (compact to preserve tokens)
  if (toolNames.length) {
    if (lazyRouter) {
      parts.push(
        `Charles AI Eklentileri (dinamik araç yönlendirici açık; aktif araçlar: ${toolNames.join(', ')}): ` +
          'Gerektiğinde önce `charles_search_tools` ile şemayı kontrol edip `charles_call_tool` ile çağır. Gereksiz dosya dökümleri yerine bu araçları tercih et.',
      );
    } else {
      parts.push(
        `Charles AI Eklentileri etkin araçları: ${toolNames.join(', ')}. ` +
          'Büyük dosyaları baştan sona okumak veya kör grep döngüleri çalıştırmak yerine ilgili eklenti araçlarını doğrudan kullan.',
      );
    }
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
  if (repoMapBlock) parts.push(repoMapBlock.trim());

  return parts.join('\n') + '\n';
}

module.exports = { buildInstructions };
