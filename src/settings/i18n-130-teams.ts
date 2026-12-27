// v1.3.0: Ayarlar → Alt Ajanlar (default pool, encouragement, teams) and the team turn's messages (TR -> EN).
export const english130teams: Record<string, string> = {
  'Alt Ajanlar': 'Subagents',
  'Genel Alt Ajan Ayarları': 'General subagent settings',
  'Varsayılan alt ajan havuzunu seç ve ana ajanın çok adımlı işlerde alt ajan kullanmaya teşvik edilip edilmeyeceğini belirle.':
    'Choose the default subagent pool and whether the main agent is encouraged to use subagents for multi-step work.',
  'Ana ajanı subagent kullanmaya teşvik et': 'Encourage the main agent to use subagents',
  'Açık olduğunda ana ajan paralel araştırma, kod inceleme ve uzun analiz görevlerinde alt ajanlara iş devretmeye yönlendirilir.':
    'When on, the main agent is guided to hand parallel research, code review and long analysis to subagents.',
  'Varsayılan Alt Ajanlar': 'Default subagents',
  'Varsayılan alt ajan modeli': 'Default subagent model',
  'Varsayılan alt ajan efor düzeyi': 'Default subagent effort level',
  'Rol / uzmanlık notu (isteğe bağlı)': 'Role / expertise note (optional)',
  'Rol veya uzmanlık notu': 'Role or expertise note',
  Takımlar: 'Teams',
  'Yeni takım oluştur': 'Create new team',
  'Oluşturduğun takımlar model seçicide Charles başlığı altında görünür. Seçildiğinde takımın ana ajanı, alt ajanları, belleği ve referans dosyaları otomatik uygulanır.':
    'Your teams appear under the Charles heading in the model picker. Choosing one applies its lead agent, subagents, memory and reference files.',
  'Bağlı model bulunamadı': 'No connected model found',
  'Henüz varsayılan alt ajan seçilmedi.': 'No default subagent chosen yet.',
  'Takımı düzenle': 'Edit team',
  'Takım Adı': 'Team name',
  'Örn. Charles Geliştirme veya Rapor Takımı': 'E.g. Charles Development or Report Team',
  'Ana Ajan': 'Lead agent',
  'Ana ajan modeli': 'Lead agent model',
  'Ana ajan efor düzeyi': 'Lead agent effort level',
  'Alt ajan modeli': 'Subagent model',
  'Alt ajan efor düzeyi': 'Subagent effort level',
  'Bağlı değil': 'Not connected',
  Otomatik: 'Auto',
  Düşük: 'Low',
  Orta: 'Medium',
  Yüksek: 'High',
  'Çok Yüksek': 'Extra high',
  Max: 'Max',
  'Alt ajan seçilmezse genel varsayılan alt ajan havuzu kullanılır.': 'With no subagent chosen, the default subagent pool is used.',
  'Subagent teşvik politikası': 'Subagent encouragement policy',
  'Genel ayarı devral': 'Use the general setting',
  Açık: 'On',
  Kapalı: 'Off',
  'Takım Belleği ve Talimatları': 'Team memory and instructions',
  'Örn. Proje çalışma kuralları, çıktı klasörü beklentileri veya rapor biçimi notları…':
    'E.g. project working rules, where output goes, or notes on the report format…',
  'Sabit Klasör Yolları': 'Fixed folder paths',
  'Klasör ekle': 'Add folder',
  'Sabit klasör eklenmedi.': 'No fixed folder added.',
  'Referans Dosyalar': 'Reference files',
  'Dosya ekle': 'Add file',
  'Referans dosya eklenmedi.': 'No reference file added.',
  'Metin dosyaları okunur; dosya başına en çok 256 KB. Uzun içerik kısaltılır.':
    'Text files are read, up to 256 KB each. Long content is shortened.',
  'bu bilgisayarda bulunamadı': 'not found on this computer',
  'Takımı kaydet': 'Save team',
  Vazgeç: 'Cancel',
  Ekle: 'Add',
  Kaldır: 'Remove',
  Düzenle: 'Edit',
  Kopyala: 'Copy',
  Sil: 'Delete',
  'Silmeyi onayla': 'Confirm delete',
  'Kaydediliyor…': 'Saving…',
  'Kaydedildi.': 'Saved.',
  'Takım kaydedildi.': 'Team saved.',
  'Takım kopyalandı.': 'Team copied.',
  'Takım silindi.': 'Team deleted.',
  klasör: 'folders',
  'referans dosya': 'reference files',
  'Bu bilgisayarda bulunamayan yerel yol var; takımı düzenleyip yolları güncelleyebilirsin.':
    'Some local paths do not exist on this computer; edit the team to update them.',
  'Henüz tanımlı bir takım yok. Yeni bir takım oluşturduğunda model seçicide Charles başlığı altında görünür.':
    'No teams yet. A new team appears under the Charles heading in the model picker.',
  'Seçili takım artık yok; başka bir modele geçildi.': 'The selected team no longer exists; switched to another model.',
  // messages of the main process
  'Takım adı boş olamaz.': 'The team name cannot be empty.',
  'Geçerli bir ana ajan seçilmelidir.': 'Choose a valid lead agent.',
  'Geçerli bir model seçilmelidir.': 'Choose a valid model.',
  'Bu adda bir takım zaten var.': 'A team with this name already exists.',
  'Kopyalanacak takım bulunamadı.': 'The team to copy was not found.',
  'Bir takım başka bir takımı ajan olarak seçemez.': 'A team cannot use another team as an agent.',
  'Geçersiz takım bilgisi.': 'Invalid team data.',
  'Geçersiz alt ajan ayarı.': 'Invalid subagent setting.',
  'Önizleme modunda takımlar değiştirilmez.': 'Teams cannot be changed in preview mode.',
  'Takım klasörünü seç': 'Choose the team folder',
  'Referans dosyaları seç': 'Choose reference files',
  'Sürücü kökü, Windows, Program Files ve Charles’ın kendi klasörleri takıma eklenemez.':
    'A drive root, Windows, Program Files and Charles’ own folders cannot be added to a team.',
  'Seçilen takım bulunamadı. Ayarlar bölümünden kontrol et veya başka bir model seç.':
    'The selected team was not found. Check Settings or choose another model.',
  'Yerleşik alt ajan tek başına durdurulamaz: kendi yapay zekâsının içinde çalışır. Ana yanıtı durdurursan o da durur.':
    'A built-in subagent cannot be stopped on its own: it runs inside its AI. Stopping the main answer stops it too.',
};

export const patterns130teams: [RegExp, (...m: string[]) => string][] = [
  [
    /^“(.+)” takımının ana ajanı \((.+)\) şu an kullanılamıyor: hesabı bağlı değil ya da model artık listede yok\. Ayarlar → Alt Ajanlar bölümünden ana ajanı değiştir veya model listesinden başka bir model seç\.$/,
    (_m, team, lead) =>
      `The lead agent of “${team}” (${lead}) is unavailable: its account is not connected or the model is no longer listed. Change the lead agent in Settings → Subagents or choose another model.`,
  ],
  [
    /^“(.+)” takımındaki bazı alt ajanlar şu an erişilemez durumda: (.+)\.$/,
    (_m, team, names) => `Some subagents of “${team}” are unavailable right now: ${names}.`,
  ],
  [
    /^“(.+)” takımındaki şu klasörler bu bilgisayarda bulunamadı: (.+)$/,
    (_m, team, paths) => `These folders of “${team}” were not found on this computer: ${paths}`,
  ],
  [
    /^“(.+)” takımındaki şu referans dosyalar bulunamadı: (.+)$/,
    (_m, team, paths) => `These reference files of “${team}” were not found: ${paths}`,
  ],
];
