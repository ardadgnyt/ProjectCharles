// v1.1.8. Turkish → English for Settings -> AI Eklentileri, Servisler rename, and per-chat picker.
export const english118: Record<string, string> = {
  Servisler: 'Services',
  'AI Eklentileri': 'AI Extensions',
  'Burada varsayılanları belirle. Her sohbet için eklenti menüsünden farklı seçim yapabilirsin.': 'Set defaults here. Use the extensions menu to change them for an individual chat.',
  'Tümünü kapat': 'Turn all off',
  'Ekonomik Kodlama': 'Economic Coding',
  'UI Tasarım': 'UI Design',
  'Dinamik yönlendirici etkin': 'Lazy tool router active',
  '{n} etkin · ~{tokens} token / tur': '{n} active · ~{tokens} tokens / turn',
  'Token ve kota tasarrufu': 'Token & quota saving',
  'Kod kalitesi': 'Code quality',
  'UI / UX tasarımı': 'UI / UX design',
  'Proje Kod Haritası (RepoMap)': 'Project Code Map (RepoMap)',
  'Kod Haritası': 'Code Map',
  'Projedeki dosya, sınıf ve fonksiyon imzalarının sıkıştırılmış özetini çıkarır; kör dosya aramalarını azaltır.':
    'Builds a compact outline of files, classes, and function signatures to cut down blind file searches.',
  'Graphify Bilgi Grafiği': 'Graphify Knowledge Graph',
  'Kod ve doküman bağımlılıklarını bilgi grafiğine çevirir; etki analizi ve yapısal sorgularla token tasarrufu sağlar.':
    'Turns code and docs into a queryable knowledge graph with impact analysis to save tokens.',
  'Komut ve Log Sıkıştırıcı': 'Command & Log Compactor',
  'Log Sıkıştırıcı': 'Log Compactor',
  'Test, git ve derleme çıktılarındaki tekrarları ve gürültüyü %60–90 kırpar; uzun logların bağlamı şişirmesini önler.':
    'Trims 60–90% of repetitive noise from test, git, and build outputs so long logs do not bloat context.',
  'Ekonomik / Özlü Yanıt': 'Concise / Economic Reply',
  'Özlü Yanıt': 'Concise Reply',
  'Gereksiz giriş, tekrar ve dolgu cümlelerini kaldırarak çıktı token tüketimini belirgin şekilde düşürür.':
    'Removes pleasantries, preambles, and filler text to cut output token usage significantly.',
  'Context7 Canlı Dokümantasyon': 'Context7 Live Docs',
  'Güncel kütüphane ve çerçeve API belgelerini canlı çekerek eski sürümden kaynaklı kod hatalarını azaltır.':
    'Fetches up-to-date library and framework API docs live to prevent outdated API mistakes.',
  'Sembolik Kod Gezintisi (LSP)': 'Symbolic Code Navigation (LSP)',
  'Sembol Gezintisi': 'Symbol Navigation',
  'Tüm dosyayı okumadan yalnızca ilgili fonksiyon ve sınıf gövdelerini, tanımları ve referansları getirir.':
    'Fetches only the exact function/class bodies, definitions, and references without reading whole files.',
  'ast-grep Yapısal Kod Arama': 'ast-grep Structural Code Search',
  'Metin/regex yerine gerçek sözdizimi ağacı (AST) desenleriyle güvenli kod arama ve tarama yapar.':
    'Searches code safely by Abstract Syntax Tree (AST) patterns instead of fragile text regex.',
  'Kodlama Disiplinleri (Planla / TDD)': 'Coding Disciplines (Plan / TDD)',
  'Kodlama Disiplini': 'Coding Discipline',
  'Koda dalmadan önce sınır durumlarını netleştiren planlama (Grill-Me) ve test güdümlü küçük adımlar (TDD) ekler.':
    'Adds plan-first edge-case questioning (Grill-Me) and test-driven incremental steps (TDD).',
  'Otomatik Kod Doğrulama (Lint / Test)': 'Auto Code Verification (Lint / Test)',
  'Kod Doğrulama': 'Code Verification',
  'Projedeki lint, tip kontrolü ve test komutlarını otomatik algılayıp sıkıştırılmış hata raporu üretir.':
    'Auto-detects project lint, typecheck, and test commands and returns a compacted error report.',
  'Proje Karar ve Görev Defteri': 'Project Decision & Task Ledger',
  'Proje Defteri': 'Project Ledger',
  'Mimari kararları, çözülen hataları ve açık görevleri proje bazında saklayarak uzun çalışmalarda unutmayı önler.':
    'Persists architectural decisions, fixes, and open tasks per project so long work never loses context.',
  'Görsel Arayüz Denetçisi': 'Visual UI Inspector',
  'Görsel Denetçi': 'Visual Inspector',
  'Yerel HTML veya localhost arayüzünü gizli pencerede render ederek ekran görüntüsü, DOM özeti, konsol ve taşma hatalarını bildirir.':
    'Renders local HTML or localhost UI in a hidden window and reports screenshots, DOM outline, console errors, and overflow.',
  'Tasarım Sistemi ve Anti-Slop (DESIGN.md)': 'Design System & Anti-Slop (DESIGN.md)',
  'Tasarım Sistemi': 'Design System',
  'Sıradan yapay zekâ şablonlarını engelleyen tipografi/boşluk/kontrast kurallarını ve kalıcı DESIGN.md sözleşmesini uygular.':
    'Enforces typography, spacing, and contrast rules against generic templates and maintains a persistent DESIGN.md.',
  'UI Bileşen Kataloğu (shadcn/ui)': 'UI Component Catalog (shadcn/ui)',
  'UI Bileşenleri': 'UI Components',
  'Resmî shadcn/ui kayıt defterinden gerçek bileşen kodlarını ve prop şemalarını çekerek kırık UI üretimini önler.':
    'Fetches verified component code and prop schemas from the official shadcn/ui registry.',
  Yerleşik: 'Built-in',
  'İsteğe bağlı · ~{mb} MB': 'Optional · ~{mb} MB',
  'Proje modu': 'Project mode',
  'Tüm sohbetler': 'All chats',
  'Ağ erişimi': 'Network',
  Seçenekler: 'Options',
  'Önce Planla ve Sorgula (Grill-Me)': 'Plan & Grill-Me first',
  'TDD disiplini (önce doğrulama kriteri)': 'TDD discipline (verification criteria first)',
  'Proje açılışında haritayı otomatik ekle': 'Auto-inject map when opening a project',
  'Özel doğrulama komutu': 'Custom verification command',
  'Boş bırakılırsa otomatik algılanır (ör. npm test)': 'Auto-detected if left blank (e.g. npm test)',
  'En fazla çıktı satırı': 'Max output lines',
  'İndirilmedi': 'Not downloaded',
  Kurulu: 'Installed',
  'Derin motor kurulu': 'Deep engine installed',
  'Yerleşik motor hazır · Derin motor isteğe bağlı': 'Built-in engine ready · Deep engine optional',
  'İndiriliyor…': 'Downloading…',
  'Derin motoru indir': 'Download deep engine',
  'Derin motoru kaldır': 'Remove deep engine',
  'Hazırlanıyor…': 'Preparing…',
  'Bu sohbetin AI eklentileri': 'AI extensions for this chat',
  Yönet: 'Manage',
  'AI Eklentileri ({n} etkin)': 'AI Extensions ({n} active)',
  '{n} indirilebilir eklenti daha var · İndirmek için aç': '{n} more downloadable extensions · Open to install',
  'Önce önceki yan sorunun bitmesini bekle.': 'Wait for the previous side question to finish first.',
};

export const patterns118: [RegExp, (...m: string[]) => string][] = [
  [/^(\d+) etkin · ~(\d+) token \/ tur$/, (_m, n, tok) => `${n} active · ~${tok} tokens / turn`],
  [/^İsteğe bağlı · ~(\d+) MB$/, (_m, mb) => `Optional · ~${mb} MB`],
  [/^AI Eklentileri \((\d+) etkin\)$/, (_m, n) => `AI Extensions (${n} active)`],
  [/^(\d+) indirilebilir eklenti daha var · İndirmek için aç$/, (_m, n) => `${n} more downloadable extensions · Open to install`],
];
