// v1.1.0. Turkish → English; other languages: src/settings/lang/*.ts.
export const english110: Record<string, string> = {
  "Yaklaşan hatırlatıcı yok.": "No upcoming reminders.",
  "Önemli e-posta yok.": "No important emails.",
  "Home Assistant bağlı değil.": "Home Assistant is disconnected.",
  "Seçilen alt ajanlardan biri bağlı değil.": "One of the selected subagents is not connected.",
  "Modül yalnızca seçtiğin klasörlerde dosya okuyabilir ve yazabilir. Sildiği dosyalar Geri Dönüşüm Kutusu’na gider. İzni Ayarlar’daki Modüller bölümünden kaldırabilirsin.": "The module can read and write files only in folders you select. Deleted files go to the Recycle Bin. Revoke access under Modules in Settings.",
  // change review column (workspace/review.ts)
  'Değişiklikler': 'Changes',
  '1 dosya': '1 file',
  'Yenile': 'Refresh',
  'Kapat': 'Close',
  'Düzenle': 'Edit',
  // queued messages above the message box (chat/steer.ts, renderer.ts)
  'Sırada · iş bitince gönderilecek': 'Queued · sent when the work is done',
  'Sıradaki mesajlar': 'Queued messages',
  'Hemen gönder': 'Send now',
  'Yanıtı beklemeden şimdi gönder': 'Send it now without waiting for the answer',
  'Sıraya ekle · Ctrl+Enter ile hemen gönder': 'Add to queue · Ctrl+Enter sends now',
  // Project mode without a folder (app/core/project-folder.cjs)
  'Klasör seç · isteğe bağlı': 'Choose folder · optional',
  'Klasör seçmezsen sohbette yazdığın klasör, yoksa Charles’ın açtığı bir proje klasörü kullanılır.':
    'Without a chosen folder, the folder you name in the chat is used, otherwise a project folder Charles makes.',
  'Önce proje seçin.': 'Choose a project folder first.',
  // chat export / import (app/ai/chat-transfer.cjs, chat/history-folders.ts, workspace/sidebar.ts)
  "Dışarı aktar": "Export",
  "Sohbeti içeri aktar": "Import chat",
  "Sohbet içeri aktarıldı.": "Chat imported.",
  "Bu dosya bir Charles sohbeti değil.": "This file is not a Charles chat.",
  "Bu sohbette mesaj yok.": "This chat has no messages.",
  "Bu sohbette henüz mesaj yok.": "This chat has no messages yet.",
  "Dosya boş.": "The file is empty.",
  "Bu sohbet Charles’ın daha yeni bir sürümüyle dışarı aktarılmış. Önce Charles’ı güncelle.": "This chat was exported by a newer Charles. Update Charles first.",
  "Bu dosya bir sohbet için çok büyük.": "This file is too large for a chat.",
  // v1.1.2 right-side subagents column (workspace/workspace.ts)
  "Alt ajan panelini aç veya kapat": "Open or close the subagents panel",
  "Bu sohbette henüz alt ajan çalışmadı. Alt ajan atadığında görevler ve sonuçlar burada görünür.": "No subagents have run in this chat yet. Assigned tasks and results appear here.",
};

export const patterns110: [RegExp, (...m: string[]) => string][] = [
  [/^Proje klasörü: (.+)$/, (_m, dir) => `Project folder: ${dir}`],
  [/^Sohbet dışarı aktarıldı: (.+)$/, (_m, name) => `Chat exported: ${name}`],
];
