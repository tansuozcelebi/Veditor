import type { Lang } from './i18n';

// What Help and About say; also written into the site's static pages and structured data.

export const KREA = { name: 'KREA Makina', site: 'https://www.kreamakina.com/', email: 'sales@kreamakina.com' };

export const GUIDE: Record<Lang, [title: string, body: string][]> = {
  tr: [
    ['Hızlı başlangıç: şablonla video', 'Üst çubuktaki “Şablonlar” düğmesine basın ve 50 şablondan birini seçin. “Fotoğraf ve video ekle” ile dosyalarınızı seçin; kareler sırayla dolar. Yazıları değiştirin, isterseniz kendi müziğinizi ekleyin ve “Videoyu oluştur”a basın. Sonuç normal bir projedir: her klibi, yazıyı ve geçişi sonradan değiştirebilirsiniz.'],
    ['Kendi videonuzu sıfırdan hazırlama', 'Video, ses ve fotoğraflarınızı “İçe Aktar” ile ekleyin ya da pencereye sürükleyin. Dosyayı zaman çizelgesine sürükleyin veya + düğmesine basın. Klipleri kenarlarından tutup kısaltın, S tuşuyla bölün, sürükleyerek sıralayın. Bir klibe tıkladığınızda hız, renk, efekt, maske ve yazı ayarları Özellikler panelinde açılır.'],
    ['Otomatik altyazı', 'Zaman çizelgesindeki “Oto. altyazı” düğmesine basın, konuşulan dili ve görünümü seçin. Konuşma yazıya dökülür ve zamanlanmış altyazı olarak eklenir. İlk kullanımda dil modeli indirilir (41–249 MB); ses cihazınızdan çıkmaz. Yanlış anlaşılan kelimeleri yazı klibine tıklayıp düzeltebilirsiniz. Yalnızca mp3 gibi bir ses dosyanız varsa “Dinlenecek ses” listesinden onu seçin.'],
    ['Şarkı sözü', 'Zaman çizelgesindeki “Şarkı sözü” düğmesine basın, sözleri yapıştırın ya da dosyadan alın (.lrc, .txt, .srt, .vtt). Eşleme üç yoldan yapılır: dosyadaki zamanlarla, şarkıyı dinleyerek otomatik veya şarkı çalarken her dizenin başında dokunarak. Hepsi birden erken ya da geç kalırsa altyazı kanalını seçip “Tüm yazıları kaydır” düğmelerini kullanın.'],
    ['Hız, ters oynatma ve kare dondurma', 'Bir video klibi seçin; Özellikler panelindeki “Hız” bölümünden 0,1× ile 10× arasında hız, hazır hız eğrisi, ters oynatma ve kare dondurma seçebilirsiniz.'],
    ['Yeşil perde, maske ve efektler', 'Üst katmandaki klibi seçip “Yeşil perde”yi açın; arka plan rengi silinir ve alttaki katman görünür. Maskeler görüntüyü daire, kalp veya yıldız gibi bir şekle keser. On dört video efekti ve renk düzenleme aynı paneldedir.'],
    ['Dikey video (Reels, Shorts, TikTok)', 'Önizlemenin altındaki menüden 9:16 oranını seçin. Yatay bir videonun üstünde ve altında kalan boşluk için “Tuval arka planı”nı “Bulanık” yapın.'],
    ['Videoyu kaydetme', 'Sağ üstteki “Dışa Aktar” düğmesine basın: boyutlar açılır (480p, 720p, 1080p, 4K). Birine dokununca video cihazınızda hazırlanır ve bitince kendiliğinden iner. Biçim, kalite ve kare hızı aynı penceredeki listelerdedir. Süre cihazınızın hızına bağlıdır; küçük boyut genellikle daha çabuk biter. Bitene kadar sekmeyi açık tutun.'],
    ['Çalışmam kaybolur mu?', 'Proje ve dosyalarınız her değişiklikten yaklaşık bir saniye sonra bu tarayıcıya kaydedilir. Sekme kapanırsa bir sonraki açılışta “Geri yükle” seçeneği çıkar. Başka bir cihazda sürdürmek için “Kaydet > Medyayla birlikte kaydet” ile .veditor dosyasını indirin: videolar, sesler ve yazı tipleri içindedir, “Aç” ile kaldığınız yerden devam edersiniz. Projenizin yerine başka bir proje açılırsa önceki proje üst çubuktaki “Kayıtlı projeler”de durur.'],
    ['Canlı TV ve radyo', 'Canlı TV sayfasında dünyayı sürükleyerek döndürün, tekerlekle veya iki parmakla yakınlaşın. Bir ülkeye tıklayınca o ülkenin kanalları kalır; bir noktaya tıklayınca kanal açılır (kırmızı: TV, yeşil: radyo). Açılmayan kanallar dünyadan ve listeden kaldırılır. Telefonda seçtiğiniz kanal tam ekran açılır; ekrana dokununca önceki ve sonraki kanal düğmeleri gelir (Filtreler bölümünden kapatılabilir). “Canlı TV” başlığına dokunmak menüyü katlar. Listeyi kart görünümüne çevirip kart boyutunu ve sütun sayısını seçebilirsiniz. Kayıtlarınız siz silene kadar “Kayıtlarım”da kalır; “Editörde aç” açık projenizi silmez.'],
  ],
  en: [
    ['Quick start: a video from a template', 'Press “Templates” in the top bar and pick one of 50. Choose your files with “Add photos and videos”; the shots fill in order. Change the texts, add your own music if you like, and press “Create the video”. The result is an ordinary project: every clip, text and transition can still be changed.'],
    ['Making a video from scratch', 'Add videos, sounds and photos with “Import”, or drop them on the window. Drag a file to the timeline or press its +. Shorten clips by their edges, split with S, drag to reorder. Click a clip and its speed, colour, effect, mask and text settings open in the Properties panel.'],
    ['Automatic captions', 'Press “Auto captions” above the timeline, pick the spoken language and a look. What is said becomes timed captions. The language model is downloaded on first use (41–249 MB); the sound never leaves your device. Click a caption to correct a word that was misheard. If all you have is a sound file such as an mp3, pick it under “Listen to”.'],
    ['Song lyrics', 'Press “Lyrics” above the timeline and paste the lyrics or take them from a file (.lrc, .txt, .srt, .vtt). They are timed in one of three ways: by the times in the file, automatically by listening to the song, or by tapping at the start of each line while it plays. If all of them are early or late, select the caption track and use “Shift all texts”.'],
    ['Speed, reverse and freeze frame', 'Select a video clip; the “Speed” section of the Properties panel has speeds from 0.1× to 10×, speed curves, reverse and freeze frame.'],
    ['Green screen, masks and effects', 'Select the clip on the upper layer and turn on “Chroma key”: the background colour disappears and the layer below shows. Masks cut the picture to a circle, a heart or a star. Fourteen video effects and colour grading are in the same panel.'],
    ['Vertical video (Reels, Shorts, TikTok)', 'Pick 9:16 in the menu under the preview. To fill the space above and below a landscape video, set “Canvas background” to “Blur”.'],
    ['Saving the video', 'Press “Export” at the top right: the sizes open (480p, 720p, 1080p, 4K). Tap one and the video is made on your device and downloads by itself when it is done. Format, quality and frame rate are in the same window. How long it takes depends on your device; a smaller size is usually done sooner. Keep the tab open meanwhile.'],
    ['Can I lose my work?', 'The project and its files are saved in this browser about a second after every change. If the tab closes, the next visit offers “Restore”. To carry on elsewhere, download the project file with “Save”. When another project takes the place of yours, the earlier one stays under “Kept projects” in the top bar.'],
    ['Live TV and radio', 'On the Live TV page, drag the globe to turn it and zoom with the wheel or two fingers. Click a country to keep only its channels; click a point to open that channel (red: TV, green: radio). Channels that do not open are taken off the globe and the list. On a phone the channel you pick opens in full screen; tap the screen for the previous and next buttons (this can be turned off under Filters). Tapping the “Live TV” heading folds the menu. The list can also be shown as cards, with the size and number of columns you choose. Recordings stay under “My recordings” until you delete them, and “Open in editor” never replaces your project.'],
  ],
};
export const FAQ: Record<Lang, [q: string, a: string][]> = {
  tr: [
    ['Veditor ücretli mi?', 'Hayır. Üyelik gerekmez ve videoya filigran eklenmez.'],
    ['Videolarım bir sunucuya yükleniyor mu?', 'Düzenleme, altyazı ve dışa aktarma tarayıcınızda yapılır. Tek istisna: tarayıcınızın açamadığı bir video biçimi, dönüştürülmek üzere Veditor sunucusuna gönderilebilir.'],
    ['Hangi cihazlarda çalışır?', 'Güncel Chrome ve Edge’de tüm özellikler, Safari ve Firefox’ta büyük bölümü çalışır. Telefonda da kullanılabilir; uzun ve yüksek çözünürlüklü videolar için bilgisayar önerilir.'],
    ['Müziğin telifi kime ait?', 'Veditor müzik sağlamaz; eklediğiniz müzik ve görüntülerin kullanım hakkına sahip olmak sizin sorumluluğunuzdadır.'],
  ],
  en: [
    ['Is Veditor free?', 'Yes. There is no sign-up and no watermark.'],
    ['Are my videos uploaded to a server?', 'Editing, captions and export happen in your browser. One exception: a video format your browser cannot open may be sent to Veditor’s server to be converted.'],
    ['Which devices does it work on?', 'Everything works in current Chrome and Edge, most of it in Safari and Firefox. It runs on phones too; for long, high-resolution videos a computer is better.'],
    ['Who owns the music?', 'Veditor supplies no music; having the rights to the music and pictures you add is up to you.'],
  ],
};
