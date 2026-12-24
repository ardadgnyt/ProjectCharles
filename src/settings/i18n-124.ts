// v1.2.4: uncensored Qwen models on this computer, internet access for the AIs, "İşi aktar" (TR -> EN).
export const english124: Record<string, string> = {
  "Eski Gemini Live anahtarı henüz Google TTS’ye taşınmadı. Önce anahtarı taşı veya yeni bir anahtar gir.": "Legacy Gemini Live key has not been migrated to Google TTS yet. Migrate it or enter a new key first.",
  "Kayıtlı Google TTS anahtarı bu Windows profilinde okunamıyor. Anahtarı yeniden gir.": "Saved Google TTS key cannot be read in this Windows profile. Enter the key again.",
  "Kayıtlı Microsoft Speech anahtarı bu Windows profilinde okunamıyor. Anahtarı yeniden gir.": "Saved Microsoft Speech key cannot be read in this Windows profile. Enter the key again.",
  "Google TTS API anahtarı kayıtlı değil.": "Google TTS API key is not configured.",
  "Microsoft Speech anahtarı kayıtlı değil.": "Microsoft Speech key is not configured.",
  "Sansürsüz yerel modeller": "Uncensored local models",
  "Bu modeller hesap gerektirmeden bilgisayarında çalışır. Reddetme eğilimleri azaltılmıştır. Yanlış veya sakıncalı yanıtlar verebilirler.": "These models run on your computer without an account. They refuse fewer requests and can give incorrect or harmful answers.",
  "Tüm modeller görselleri, AI Eklentilerini ve alt ajanları destekler. Bazıları ayrıca Qwen3.5 4B gerektirir. Çevrimiçi araçlar ve uzak alt ajanlar verileri bilgisayar dışına gönderebilir.": "All models support images, AI Extensions and subagents. Some also require Qwen3.5 4B. Online tools and remote subagents may send data outside this PC.",
  "Görselleri ve araç çağrılarını yerel Qwen 4B işler.": "Local Qwen 4B handles images and tool calls.",
  "Görselleri yerel Qwen 4B açıklar.": "Local Qwen 4B describes images.",
  "Görseller, araçlar ve alt ajanlar kapalı. Qwen3.5 4B ve görme dosyasını ayrıca indir.": "Images, tools and subagents are off. Download Qwen3.5 4B and its vision file separately.",
  "Görseller için Ayarlar → AI Modelleri bölümünden Qwen3.5 4B ve görme dosyasını indir.": "For images, download Qwen3.5 4B and its vision file in Settings → AI Models.",
  "Araçlar ve alt ajanlar için Ayarlar → AI Modelleri bölümünden Qwen3.5 4B’yi indir.": "For tools and subagents, download Qwen3.5 4B in Settings → AI Models.",
  "Model adıyla ara": "Search by model name",
  "Eşleşen model bulunamadı.": "No matching models.",
  "Görme dosyasına devam et": "Resume vision download",
  "Görme dosyasını indir": "Download vision file",
  "Görme dosyası": "Vision file",
  "Görme dosyası doğrulanıyor…": "Verifying vision file…",
  "Görme dosyası {pct} indirildi": "Vision file {pct} downloaded",
  "Görme dosyası indirilmedi": "Vision file not downloaded",
  "görme dosyası {size}": "vision file {size}",
  "Bu model şu anda başka bir yanıt yazıyor. O bitince resmi yeniden gönder.": "This model is answering another message. Send the image again when it finishes.",
  "Yerel model bu resmi okuyamadı. PNG ya da JPG olarak yeniden ekle.": "The local model could not read this image. Attach it again as PNG or JPG.",
  "Bu modelin görme dosyası indirilmemiş. Ayarlar’daki AI Modelleri sayfasında “Görme dosyasını indir”e bas.": "This model needs its vision file. Click “Download vision file” in Settings → AI Models.",
  "Kısa sohbetler ve görsel sorular için hafif Gemma seçeneği.": "Lightweight Gemma for short chats and image questions.",
  "Metin yazımı ve belge özeti için orta boy Gemma.": "Mid-sized Gemma for writing and document summaries.",
  "Yaratıcı yazım ve uzun diyaloglar için. Her adımda 4 milyar parametre etkin.": "Creative writing and long dialogues. 4 billion active parameters per step.",
  "İngilizce rol yapma ve kurgu için.": "For role-play and fiction in English.",
  "Genel sohbet ve metin analizi.": "General chat and text analysis.",
  "Adım adım akıl yürütme için.": "For step-by-step reasoning.",
  "Rol yapma ve yaratıcı yazım için.": "For role-play and creative writing.",
  "Yaratıcı yazım için. Bağlam sınırı 8.192 token.": "For creative writing. Context limit of 8,192 tokens.",
  'Modeller okunuyor…': 'Reading models…',
  'Modellerin kaynağı (Hugging Face)': 'Source of the models (Hugging Face)',
  'Henüz model indirilmedi': 'No model downloaded yet',
  'Bir model kullanıma hazır': 'One model ready to use',
  '{n} model kullanıma hazır': '{n} models ready to use',
  'Bu bilgisayar: {needs}': 'This PC: {needs}',
  'ayrı ekran kartı bulunamadı': 'no separate graphics card found',
  '{n} GB RAM': '{n} GB RAM',
  '{n} GB ekran kartı belleği': '{n} GB graphics memory',
  'En az': 'Minimum',
  'Önerilen': 'Recommended',
  'Bu bilgisayara uygun': 'Suits this PC',
  'Bu bilgisayarda yavaş çalışır': 'Runs slowly on this PC',
  'Bu bilgisayar için fazla büyük': 'Too large for this PC',
  'Sırada bekliyor': 'Waiting in line',
  'Yerel model motoru kuruluyor…': 'Installing the local model engine…',
  'Dosya doğrulanıyor…': 'Verifying the file…',
  '{pct} indirildi': '{pct} downloaded',
  'İndirildi · Şu an bellekte': 'Downloaded · In memory now',
  'İndirildi · Sohbette model listesinden seçebilirsin': 'Downloaded · Pick it from the model list in the chat',
  '{n} MB/sn': '{n} MB/s',
  'En hafif ve en hızlı. Günlük sohbet ve kısa metinler için.':
    'Lightest and fastest. For everyday chat and short texts.',
  'Çoğu oyun bilgisayarı için hız ve kalite dengesi.': 'A balance of speed and quality for most gaming PCs.',
  'En yeni ve en güçlüsü; tamamı ekran kartına sığmazsa çok yavaşlar.':
    'The newest and strongest; it gets very slow when it does not fit in the graphics card completely.',
  'Büyük model; bir kısmı RAM’de çalıştığı için ekran kartı belleği az olsa da kullanılabilir.':
    'A large model; part of it runs in RAM, so it is usable with less graphics memory.',
  'İndirme tamamlanamadı.': 'The download could not be completed.',
  'İndirme durduruldu.': 'Download stopped.',
  'İndirme beklenmedik şekilde kapandı.': 'The download ended unexpectedly.',
  'İndirme adresi izinli alan adları dışında.': 'The download address is not one of the allowed sites.',
  'Sunucudaki dosya beklenenden farklı.': 'The file on the server is not the expected one.',
  'İndirilen dosya beklenenden büyük.': 'The downloaded file is larger than expected.',
  'Diskte yer kalmadı.': 'The drive is full.',
  'İnternet bağlantısı kesildi. İndirme kaldığı yerden sürdürülebilir.':
    'The internet connection was lost. The download can go on from where it stopped.',
  'İndirilen dosyanın SHA-256 doğrulaması başarısız oldu. Dosya silindi, yeniden indir.':
    'The SHA-256 check of the downloaded file failed. The file was deleted; download it again.',
  'Arşiv beklenen biçimde değil.': 'The archive is not in the expected form.',
  'Arşivde güvenli olmayan dosya yolu var.': 'The archive contains an unsafe file path.',
  'Yerel model motoru kurulamadı.': 'The local model engine could not be installed.',
  'Bilinmeyen yerel model.': 'Unknown local model.',
  'Bu model şu anda yanıt veriyor. Yanıt bitince sil.':
    'This model is answering right now. Delete it when the answer is finished.',
  'Şu anda başka bir yerel model yanıt veriyor. O yanıt bitince yeniden dene.':
    'Another local model is answering right now. Try again when that answer is finished.',
  'Bu model indirilmemiş. Ayarlar’daki AI Modelleri sayfasından indir.':
    'This model is not downloaded. Download it from the AI Models page in Settings.',
  'Yerel model zamanında açılmadı. Daha küçük bir model dene.':
    'The local model did not start in time. Try a smaller model.',
  'Model belleğe sığmadı. Açık programları kapat ya da daha küçük bir model seç.':
    'The model did not fit in memory. Close open programs or choose a smaller model.',
  'Yerel model başlatılamadı. Ekran kartı sürücüsünü güncelleyip yeniden dene ya da modeli silip tekrar indir.':
    'The local model could not be started. Update the graphics driver and try again, or delete the model and download it again.',
  'Bu mesaj sohbet geçmişiyle birlikte yerel model için çok uzun. Yeni bir sohbet aç ya da başka bir model seç.':
    'This message is too long for the local model together with the chat history. Open a new chat or choose another model.',
  'Bu sohbet yerel model için çok uzun. Yeni bir sohbet aç ya da başka bir model seç.':
    'This chat is too long for the local model. Open a new chat or choose another model.',
  'Yerel model boş yanıt verdi.': 'The local model gave an empty answer.',
  'Yerel model boş yanıt verdi. Yeniden dene.': 'The local model gave an empty answer. Try again.',
  'Yerel model beklenmedik şekilde kapandı. Bellek yetmemiş olabilir; daha küçük bir model dene.':
    'The local model closed unexpectedly. There may not be enough memory; try a smaller model.',
  'Yerel modelden yanıt alınamadı.': 'No answer came from the local model.',
  'Mesaj boş olamaz.': 'The message cannot be empty.',
  'Bu model için geçerli bir efor seçimi değil.': 'This effort level is not available for this model.',
  'İstek durduruldu.': 'The request was stopped.',
  'Yerel model yükleniyor': 'Loading the local model',
  'Yapay zekâlara internet erişimi': 'Internet access for the AIs',
  'Açıkken seçtiğin yapay zekâ, yazdığın her mesajda gerekirse web’de arama yapabilir ve sayfa okuyabilir. EVREN ve yerel modeller yalnızca Vikipedi’de arar ve adresi bilinen sayfaları okur. Kapalıyken her sağlayıcı kendi varsayılanıyla çalışır; “Web’de ara” yine kullanılabilir. Komutların ağ izni değişmez.':
    'When on, the AI you chose can search the web and read pages for any message you write, if needed. EVREN and local models only search Wikipedia and read pages whose address is known. When off, each provider works with its own default; “Search the web” can still be used. The network permission of commands does not change.',
  'İnternet erişimi seçimi sonraki mesajdan itibaren uygulanacak.':
    'The internet access choice applies from the next message.',
  'Sessiz · Piper sesi kurulu değil': 'Silent · Piper voice is not installed',
  'İşi aktar': 'Hand over the work',
  'Aktarım metni hazırlanamadı.': 'The handover text could not be prepared.',
  'Aktarım metni hazır. Sohbet değiştiği için panoya kopyalandı.':
    'The handover text is ready. It was copied to the clipboard because the chat changed.',
  'Aktarım metni panoya kopyalandı.': 'The handover text was copied to the clipboard.',
  'Aktarım metni mesaj kutusunda. Modeli değiştirip gönder.':
    'The handover text is in the message box. Switch the model and send it.',
  'Yapay zekâ yanıt veremediği için metni Charles sohbet geçmişinden hazırladı. Mesaj kutusunda; modeli değiştirip gönder.':
    'The AI could not answer, so Charles prepared the text from the chat history. It is in the message box; switch the model and send it.',
  'Bu sohbette aktarılacak bir iş yok.': 'There is no work to hand over in this chat.',
  'Sohbet bulunamadı.': 'Chat not found.',
  'Antigravity bu modeli artık sunmuyor. Model listesi yenileniyor; listeden başka bir model seç.':
    'Antigravity no longer offers this model. The model list is being refreshed; choose another model from it.',
};

export const patterns124: [RegExp, (...m: string[]) => string][] = [
  [
    /^((?:(?:Local|Qwen) · )?(?:Qwen|Gemma|Forgotten|DeepSeek|Rocinante|MN Violet|Hermes|Mistral|Dolphin)[\w .-]+) Sansürsüz$/,
    (_all, name) => `${name} Uncensored`,
  ],
  [
    /^Diskte yeterli yer yok\. Yaklaşık (\d+) GB boş alan gerekiyor\.$/,
    (_all, n) => `Not enough space on the drive. About ${n} GB of free space is needed.`,
  ],
  [
    /^Dosya indirme adresinde bulunamadı \(HTTP (\d+)\)\.$/,
    (_all, n) => `The file was not found at the download address (HTTP ${n}).`,
  ],
  [
    /^Yerel model yanıt veremedi \((\d+)\)\.$/,
    (_all, n) => `The local model could not answer (${n}).`,
  ],
  // the header of the steps list (chat/steps.ts): how many steps worked and how many did not
  [/^(\d+) başarılı$/, (_all, n) => `${n} succeeded`],
  [/^(\d+) hata$/, (_all, n) => `${n} failed`],
  [/^(\d+) durduruldu$/, (_all, n) => `${n} stopped`],
];
