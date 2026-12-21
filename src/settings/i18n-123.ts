// v1.2.3: Voice Assistant, multi-provider steer, and writable subagents translations (TR -> EN).
export const english123: Record<string, string> = {
  'Yenilendi': 'Renewed',
  'Claude alt ajan eforu': 'Claude subagent effort',
  'Destekleyen Claude alt ajanları için varsayılan düzey. Mesajında her göreve ayrı bir efor verebilirsin.':
    'Default for supported Claude subagents. You can specify a different effort for each task in your message.',
  'Sesli Asistan': 'Voice Assistant',
  'Sesli asistan': 'Voice assistant',
  'Sesli asistanı kapat': 'Close voice assistant',
  'Konuşmanı bu bilgisayarda Whisper ile yazıya çevirir; medya, uygulama ve Charles komutlarını yerel olarak çalıştırır, yalnızca gerektiğinde seçtiğin yapay zekâya başvurur.':
    'Transcribes your speech locally with Whisper, runs media, app, and Charles commands on this PC, and only calls your chosen AI when needed.',
  'Konuşma dili': 'Spoken language',
  'Seç…': 'Choose…',
  'Sesli asistanın dili arayüz dilini, yazılı sohbetin varsayılan modelini veya dikte tercihlerini değiştirmez. Otomatik dil geçişi kapalıdır.':
    'Voice Assistant language does not change the interface language, text chat default model, or dictation preferences. Automatic language switching is off.',
  'Yapay zekâ sağlayıcısı': 'AI provider',
  'Yapay zekâ gerektiren işler için bir hesap bağla.': 'Connect an account for tasks that need AI.',
  'AI Modellerine git': 'Go to AI Models',
  'Yerel komutlar ve model gerektirmeyen servis işlemleri bağlı hesap olmadan da çalışır.':
    'Local commands and service actions that do not require AI still work without a connected account.',
  'Yapay zekâ hesabı seç…': 'Choose an AI account…',
  'Önceki seçili hesap bağlı değil; yapay zekâ istekleri için bağlı bir hesap seç.':
    'The previously selected account is disconnected; choose a connected account for AI requests.',
  'İlk yapay zekâ isteğinden önce bir hesap seç.': 'Choose an account before your first AI voice request.',
  'Yapay zekâ gerektiren sesli istekler yalnızca seçili hesaba gider.':
    'Voice requests that require AI are sent only to the selected account.',
  'Seslendirme': 'Speech engine',
  'Dahili Piper TTS (Çevrimdışı)': 'Built-in Piper TTS (Offline)',
  'Microsoft William Multilingual (Bulut)': 'Microsoft William Multilingual (Cloud)',
  'Google TTS (Bulut)': 'Google TTS (Cloud)',
  'Cem · Türkçe (Dahili)': 'Cem · Turkish (Built-in)',
  'John · English (Built-in)': 'John · English (Built-in)',
  'Dahili Piper ses modeli bulunamadı': 'Built-in Piper voice model not found',
  'Dahili Piper ses modeli bulunamadı. Ses kurulumunu tamamla.':
    'Built-in Piper voice model not found. Run voice setup.',
  'Ses': 'Voice',
  'Sesi dene': 'Preview voice',
  'Özel içerikleri (e-posta, mesaj, onay) yalnızca bilgisayarda oku':
    'Read private content (email, messages, confirmations) locally only',
  'Bu yanıtı bilgisayarda oku': 'Read this reply on this PC',
  'Google TTS seçiliyken yalnızca okunacak yanıt metni Google’a gönderilir. Kullanım hakkı biterse otomatik olarak Dahili Piper TTS çalışır. Mikrofon kaydı gönderilmez.':
    'With Google TTS, only the final spoken reply text is sent to Google. If quota runs out, Built-in Piper TTS takes over automatically. Microphone audio is never uploaded.',
  'Microsoft William Multilingual seçiliyken yalnızca okunacak yanıt metni Azure Speech hesabına gönderilir. Anahtar yoksa veya kullanım hakkı biterse otomatik olarak Dahili Piper TTS çalışır.':
    'With Microsoft William Multilingual, only the final spoken reply text is sent to your Azure Speech resource. If no key is set or quota runs out, Built-in Piper TTS takes over automatically.',
  'Yanıtlar bu bilgisayarda Dahili Piper TTS ile tamamen çevrimdışı okunur; metin buluta gönderilmez.':
    'Replies are read completely offline on this PC with Built-in Piper TTS; no text is sent to the cloud.',
  'Eski Gemini Live API anahtarın bu bilgisayarda şifreli olarak duruyor. İstersen Google TTS (Fenrir) için yerel olarak taşıyıp doğrulayabilir ya da silebilirsin.':
    'Your old Gemini Live API key is still stored encrypted on this PC. You can migrate and verify it locally for Google TTS (Fenrir) or delete it.',
  'Anahtarı Google TTS’ye taşı': 'Migrate key to Google TTS',
  'Eski anahtarı sil': 'Delete legacy key',
  'Microsoft Azure Speech anahtarı': 'Microsoft Azure Speech key',
  'Microsoft William Multilingual hem Türkçe hem İngilizce konuşur (Azure Speech ücretsiz F0 katmanı: ayda 500.000 karakter). Anahtar yoksa veya kullanım hakkı biterse otomatik olarak Dahili Piper TTS çalışır.':
    'Microsoft William Multilingual speaks both Turkish and English (Azure Speech free F0 tier: 500,000 characters/month). If no key is set or quota runs out, Built-in Piper TTS takes over automatically.',
  'Azure bölgesi': 'Azure region',
  'Azure Speech API anahtarı': 'Azure Speech API key',
  'Azure Portal’ı aç': 'Open Azure Portal',
  // "Charles ile al": the Azure Speech key guide (plugin-guide.ts)
  '1 · Azure’a giriş yap':
    '1 · Sign in to Azure',
  'Azure portalında Microsoft hesabınla giriş yap; yoksa aşağıdan aç. Ücretsiz hesap telefon ve kart ister, 30 gün sonra Kullandıkça öde’ye geçmeni bekler; Free F0 ücretsiz kalır. Öğrenci hesabına okul e-postası yeter.':
    'Sign in to the Azure portal with your Microsoft account, or open one below. A free one needs a phone and a card, and pay-as-you-go after 30 days; Free F0 stays free. A student one only needs a school email.',
  '2 · Speech formunu doldur':
    '2 · Fill in the Speech form',
  'Açılan formda aboneliğini seç. Kaynak grubu / Resource group için Yeni oluştur / Create new’a basıp Charles yaz. Ad / Name başkasında olmayan bir ad olmalı; örneğin charles-ses ve birkaç rakam.':
    'Choose your subscription in the form that opened. For Resource group, press Create new and type Charles. The Name must not be taken by anyone else; for example charles-voice and a few digits.',
  '3 · Bölge ve ücretsiz katmanı seç':
    '3 · Choose the region and the free tier',
  'Bölge / Region: West Europe iyi bir seçim. Fiyatlandırma katmanı / Pricing tier: Free F0 (ayda 500.000 karakter ücretsiz). S0 ücretlidir, onu seçme. Free F0 görünmüyorsa başka bir bölge dene; bu abonelikte ücretsiz bir Speech kaynağın zaten varsa yenisini açma, onu kullan.':
    'Region: West Europe is a good choice. Pricing tier: Free F0 (500,000 characters a month at no cost). S0 is paid, so do not choose it. If Free F0 is not listed, try another region; if this subscription already has a free Speech resource, use that one instead of creating another.',
  '4 · Kaynağı oluştur':
    '4 · Create the resource',
  'Gözden geçir + oluştur / Review + create’e, sonra Oluştur / Create’e bas. Dağıtım bitince Kaynağa git / Go to resource’a bas. “RequestDisallowedByAzure” hatası aboneliğinin bu bölgeye izin vermediğini gösterir (öğrenci hesaplarında sık olur): Geri ile 3. adıma dönüp başka bir bölge seç.':
    'Press Review + create, then Create. When the deployment is done, press Go to resource. A “RequestDisallowedByAzure” error means your subscription does not allow this region (common with student accounts): press Back to return to step 3 and choose another region.',
  '5 · Anahtarı ve bölgeyi bul':
    '5 · Find the key and the region',
  'Kaynağın sayfasında soldaki Anahtarlar ve Uç Nokta / Keys and Endpoint bölümünü aç. KEY 1’in yanındaki kopyala simgesine bas. Aynı sayfadaki Konum/Bölge / Location/Region değerini de not al; örneğin westeurope. Anahtar bir şifre gibidir; kimseyle paylaşma, ekran görüntüsünde gösterme.':
    'Open Keys and Endpoint on the left of the resource’s page. Press the copy icon next to KEY 1. Note the Location/Region value on the same page too; for example westeurope. The key is like a password: do not share it or show it in a screenshot.',
  '6 · Yapıştır ve sesi aç':
    '6 · Paste it and turn the voice on',
  'Bölgeyi ve anahtarı gir, sonra Doğrula ve kaydet’e bas. Charles anahtarı kısa bir deneme sesiyle doğrular ve Windows şifrelemesiyle yalnızca bu bilgisayarda saklar.':
    'Enter the region and the key, then press Verify and save. Charles checks the key with a short test sound and stores it on this computer only, with Windows encryption.',
  'Anahtarı Charles ile al':
    'Get the key with Charles',
  'Ücretsiz Azure hesabı aç':
    'Open a free Azure account',
  'Öğrenci hesabı aç (kartsız)':
    'Open a student account (no card)',
  'Azure kaynaklarımı aç':
    'Open my Azure resources',
  'Bölge · örneğin westeurope':
    'Region · for example westeurope',
  'Doğrula ve kaydet':
    'Verify and save',
  'Bölgeyi de yaz. Anahtarlar ve Uç Nokta sayfasındaki Konum/Bölge değeridir; örneğin westeurope.':
    'Enter the region too. It is the Location/Region value on the Keys and Endpoint page; for example westeurope.',
  'Önce Azure Speech anahtarını yapıştır.':
    'Paste the Azure Speech key first.',
  'Anahtar doğrulanıyor…':
    'Verifying the key…',
  'Anahtar kaydedildi. Charles artık Microsoft William Multilingual sesiyle konuşuyor. Kurulumu bitir düğmesine basabilirsin.':
    'Key saved. Charles now speaks with Microsoft William Multilingual. You can press Finish setup.',
  'Azure bu anahtarı kabul etmedi. Anahtar ve bölge aynı kaynağa ait olmalı: 5. adımdaki sayfadan ikisini de yeniden kopyala. Kaynağı yeni oluşturduysan birkaç dakika sonra tekrar dene.':
    'Azure did not accept this key. The key and the region must belong to the same resource: copy both again from the page in step 5. If you have just created the resource, try again in a few minutes.',
  'Google TTS API anahtarı': 'Google TTS API key',
  'Google TTS için Gemini API anahtarı gerekir (varsayılan ses: Fenrir). Yalnızca okunacak yanıt metni Google’a gönderilir; kullanım hakkı biterse otomatik olarak Dahili Piper TTS çalışır.':
    'Google TTS requires a Gemini API key (default voice: Fenrir). Only the spoken reply text is sent to Google; if quota runs out, Built-in Piper TTS takes over automatically.',
  'Anahtarı doğrula ve kaydet': 'Verify and save key',
  'AI Studio’yu aç': 'Open AI Studio',
  'Anahtarı sil': 'Delete key',
  'Takip süresi': 'Follow-up window',
  '5 saniye': '5 seconds',
  '8 saniye': '8 seconds',
  '15 saniye': '15 seconds',
  'Sözünü kes (konuşma algılandığında oynatmayı durdur)':
    'Interrupt speech (stop playback when you start talking)',
  'Kayıtlı anahtarı değiştirmek için yenisini gir': 'Enter a new key to replace the saved one',
  'Yerel Whisper ses modeli bulunamadı. Ses kurulumunu tamamla.':
    'Local Whisper speech model not found. Run voice setup.',
  'Google TTS anahtarı Windows şifrelemesiyle kayıtlı.': 'Google TTS key is stored with Windows encryption.',
  'Google TTS için API anahtarı ekle; aksi halde otomatik olarak Dahili Piper TTS çalışır.':
    'Add an API key for Google TTS; otherwise Built-in Piper TTS runs automatically.',
  'Microsoft William Multilingual anahtarı Windows şifrelemesiyle kayıtlı.':
    'Microsoft William Multilingual key is stored with Windows encryption.',
  'Microsoft William Multilingual için Azure Speech anahtarı ekle; aksi halde otomatik olarak Dahili Piper TTS çalışır.':
    'Add an Azure Speech key for Microsoft William Multilingual; otherwise Built-in Piper TTS runs automatically.',
  'Sesli asistan yerel Whisper ve Dahili Piper TTS ile hazır.':
    'Voice Assistant is ready with local Whisper and Built-in Piper TTS.',
  'Önce Microsoft Azure Speech anahtarını gir.': 'Enter the Microsoft Azure Speech key first.',
  'Microsoft William Multilingual anahtarı doğrulanıyor…': 'Verifying Microsoft William Multilingual key…',
  'Microsoft William Multilingual anahtarı doğrulandı ve kaydedildi.':
    'Microsoft William Multilingual key verified and saved.',
  'Önce Google TTS API anahtarını gir.': 'Enter the Google TTS API key first.',
  'Google TTS anahtarı doğrulanıyor…': 'Verifying Google TTS key…',
  'Google TTS anahtarı doğrulandı ve kaydedildi.': 'Google TTS key verified and saved.',
  'Eski anahtar Google TTS için doğrulanıyor…': 'Verifying legacy key for Google TTS…',
  'Anahtar Google TTS (Fenrir) için taşındı.': 'Key migrated to Google TTS (Fenrir).',
  'Eski Gemini Live anahtarı silindi.': 'Legacy Gemini Live key deleted.',
  'Sesli asistan · Dinliyor': 'Voice Assistant · Listening',
  'Sesli asistan · Yazıya çevriliyor': 'Voice Assistant · Transcribing',
  'Sesli asistan · İşlem yapılıyor': 'Voice Assistant · Working',
  'Sesli asistan · Onay bekleniyor': 'Voice Assistant · Waiting for approval',
  'Sesli asistan · Konuşuyor': 'Voice Assistant · Speaking',
  'Sesli asistan · Takip bekleniyor': 'Voice Assistant · Follow-up',
  'Evet, onayla': 'Yes, confirm',
  'Hayır, iptal et': 'No, cancel',
  'Sesli işlem onayı': 'Voice action confirmation',
  'Bu işlemi onaylıyor musun?': 'Do you confirm this action?',
  'Charles yanıtlıyor…': 'Charles is speaking…',
  'Onay bekleniyor · “Evet” veya “Hayır” de': 'Waiting for confirmation · say “Yes” or “No”',
  'Dinliyorum…': 'Listening…',
  'Dinliyorum · bitirmek için mikrofona bas': 'Listening · press mic to stop',
  'Sözün kesildi · Dinliyorum…': 'Speech interrupted · Listening…',
  'Mikrofon başka bir ses işlemi tarafından kullanılıyor.': 'Microphone is in use by another voice task.',
  '16 kHz mikrofon kaydı başlatılamadı.': 'Could not start 16 kHz microphone recording.',
  'Önce Ayarlar → Sesli Asistan bölümünden konuşma dilini (Türkçe / English) seç.':
    'Choose a spoken language (Turkish / English) in Settings → Voice Assistant first.',
  'Önce etkin yanıtın tamamlanmasını bekle.': 'Wait for the current response to finish first.',
  'Uyandırma sözü ve komutlar bilgisayarında işlenir. “Hey Charles, müziği durdur” gibi tek nefeste konuşabilirsin.':
    'Wake phrase and commands are processed locally on your PC. You can speak in one breath, like “Hey Charles, pause the music”.',
  'Hey Charles diyerek sesli asistanı başlat': 'Start Voice Assistant by saying Hey Charles',
  'Ek talimata geçildi': 'Switched to follow-up instruction',
  'Ek talimatı iletiyorum…': 'Sending follow-up instruction…',
  'Ek talimata geçildi.': 'Switched to follow-up instruction.',
  // Google voice style adjectives
  Heyecanlı: 'Upbeat',
  Parlak: 'Bright',
  Kararlı: 'Firm',
  Rahat: 'Easy-going',
  Net: 'Clear',
  Neşeli: 'Lively',
  Dengeli: 'Even',
  Samimi: 'Friendly',
  Canlı: 'Lively',
  Hafif: 'Breezy',
  Nefesli: 'Breathy',
  Akıcı: 'Smooth',
  Pürüzlü: 'Gravelly',
  Yumuşak: 'Soft',
  Olgun: 'Mature',
  Gündelik: 'Casual',
  Bilgili: 'Knowledgeable',
  Anlatıcı: 'Informative',
  Genç: 'Youthful',
  Belirgin: 'Forward',
  Nazik: 'Gentle',
  Sıcak: 'Warm',
};

export const patterns123: [RegExp, (...m: string[]) => string][] = [
  [
    /^Takip süresi açık \((\d+) sn\) · konuşmaya devam edebilirsin$/,
    (_all, s) => `Follow-up open (${s} s) · keep speaking`,
  ],
];
