# Veditor – Çok Kanallı Tarayıcı Video Editörü (React + shadcn/ui)

[![CI](https://github.com/tansuozcelebi/Veditor/actions/workflows/ci.yml/badge.svg)](https://github.com/tansuozcelebi/Veditor/actions/workflows/ci.yml)

Veditor, tamamen tarayıcıda çalışan çok kanallı bir video editörüdür. Birden fazla video/ses kanalını aynı anda
oynatır, kliplerinizi keser/böler/taşır, ses ekleyip mikserler, seslendirme kaydeder, geçiş efektleri ve yazı
katmanları ekler ve sonucu tek bir video dosyası olarak dışa aktarır. Medya hiçbir zaman makinenizden çıkmaz.

Aynı uygulamada ayrıca bir **Canlı TV** sayfası vardır: [iptv-org](https://github.com/iptv-org/iptv)
listesindeki açık yayınları filtreleyip izler, ekran paylaşımı yapar ve izlediğinizi kaydedip tek tıkla
editöre aktarır ([Canlı TV](#canlı-tv-oynatıcı-sayfası)).

Uygulama **React 19 + TypeScript + Vite + Tailwind CSS v4 + shadcn/ui (new-york)** ile yazılmıştır ve
`src/features/video-editor` altında **kendi kendine yeten bir özellik modülü** olarak paketlenmiştir. Bu sayede
başka bir shadcn tabanlı uygulamaya (örneğin **KREAWMS-FRONTEND-SHADCN**) bir menü sayfası / rota olarak
kopyalanıp takılabilir. Ayrıntılar için [Başka bir uygulamaya entegrasyon](#başka-bir-uygulamaya-entegrasyon-wms) bölümüne bakın.

> English summary: Veditor is a browser-only multi-track video editor built with React 19, TypeScript, Vite,
> Tailwind v4 and shadcn/ui. It composites several video layers (full-frame or picture-in-picture), mixes multiple
> audio tracks with volume/fades, records voice-overs, adds text and magnifier layers, crop/rotate, blend modes, colour effects, keyframe animation and clip transitions, and exports via
> `MediaRecorder` (WebM VP9/VP8 + Opus, or MP4 where supported). The editor ships as a self-contained feature
> module (`src/features/video-editor`) that can be mounted as a route inside any shadcn-based host app.

![Veditor screenshot](docs/screenshot.png)

## Özellikler

| Alan | Özellik |
| --- | --- |
| **Çok kanallı oynatıcı** | Sınırsız video ve ses kanalı. Video kanalları katman olarak (üstteki kanal öne) Canvas üzerinde birleştirilir; **Kanal Izgarası** modu tüm kanalları yan yana gösterir. Web Audio API ile tüm kanallar aynı anda miks edilir. |
| **Medya** | **İçe Aktarılan Medya** paneli: video, ses ve görsel içe aktarma (sürükle-bırak veya dosya seçici); **Ses Dosyası** düğmesi yalnızca ses seçiciyi açar, böylece telefonda cihazdaki müzik ve ses kayıtlarına ulaşılır. Küçük resimler, dalga formu, süre/çözünürlük analizi. |
| **Düzenleme** | Sürükleyerek taşıma (kanallar arası dahil), uçlardan kırpma, oynatma kafasında bölme (**S**), çoğaltma, silme, yapışma (snap), çakışma engelleme, geri al / yeniden yap (100 adım), sağ tık menüsü. |
| **Ses ekleme** | Ses dosyası ekleme, **mikrofonla seslendirme kaydı** (zaman çizelgesi oynatılırken), video klibin **sesini ayrı kanala kopyalama**, klip ve kanal bazında ses seviyesi, sessiz, solo, fade-in / fade-out. |
| **Görüntü** | Klip ve **katman (kanal) başına opaklık**, sığdırma modu (sığdır/kapla/esnet), ölçek ve konum; seçili katman **önizlemede sürüklenerek taşınır, köşelerinden boyutlandırılır** (fare ve dokunmatik); hazır **PiP** ve yarım ekran yerleşimleri. |
| **Geçiş efektleri** | Klip başına giriş/çıkış geçişi, 31 tür: çapraz erime, siyaha/beyaza geçiş, kaydırma, itme (push), açığa çıkarma (reveal), dört yönde silme, kapı (barn door), daire (iris), elmas, saat, jaluzi, yakınlaş/uzaklaş, çapraz zoom, döndür, çevir (flip), bulanıklık, pikselleştir. Zaman çizelgesinde bitişik iki klip arasındaki işaretle geçiş doğrudan açılır. Bitişik önceki klip varsa iki klip harmanlanır (önceki klip uzatılır, sesler çapraz geçer); yoksa klip alttaki katmandan belirir. |
| **Yazı katmanı** | Video kanallarına yazı klipleri (**T** tuşu veya "Yazı Ekle"): çok satırlı metin, **yazı tipi seçimi** (sistem yazı tipleri + Google Fonts, kendi TTF/OTF/WOFF dosyanızı yükleme, önizleme), boyut, **renk** (renk seçici + hazır renkler), kalın/italik, hizalama, harf ve satır aralığı, arka plan kutusu, kontur, **gölge** (renk, opaklık, yumuşaklık, X/Y kayması), **yansıma** (opaklık, uzunluk, boşluk); konum/ölçek/opaklık ve geçişler tüm kliplerde olduğu gibi çalışır. |
| **Kırp, döndür, çevir** | Video/görsel katmanlarında **kırpma** (dört kenar; Özellikler panelinden ya da önizlemede kırpma modunda kenar/köşe tutamaçlarıyla), "kırpılanı ekrana sığdır" ile kırpılan bölgeyi ölçekleyip ortalama, **döndürme** (önizlemedeki yuvarlak tutamaç, Shift ile 15° adım, ±90° düğmeleri) ve yatay/dikey **çevirme**. Döndürme yazı ve büyüteç katmanlarında da çalışır. |
| **Efektler** | After Effects tarzı **karışım modları** (Çarp, Ekran, Kaplama, Fark, Renk… 16 mod), parlaklık, kontrast, doygunluk, ton, bulanıklık, sepya, siyah-beyaz ve hazır görünümler (Siyah-beyaz, Sepya, Canlı, Soluk, Soğuk, Sıcak). |
| **Keyframe animasyonu** | Konum, ölçek, döndürme ve opaklık için keyframe'ler: "Animasyonu başlat" ile açılır, açıkken yapılan her değişiklik (panelden veya önizlemede sürükleyerek) oynatma kafasında keyframe oluşturur; geçiş eğrileri (doğrusal, Easy Ease, yavaş başla/bitir, tut), önceki/sonraki keyframe'e atlama, zaman çizelgesinde elmas işaretleri ve hazır hareketler (Ken Burns yakınlaş/uzaklaş, sola/sağa kaydır, dönerek gel, zıplayarak gel). |
| **Büyüteç katmanı** | "Büyüteç" düğmesiyle eklenen katman, altındaki tüm katmanları mercek içinde büyütür: büyütme oranı, mercek boyutu, şekil (daire, yuvarlak köşeli, kare), çerçeve rengi/kalınlığı ve gölge; önizlemede taşınır, keyframe'le hareket ettirilebilir. |
| **Renk düzenleme (Lumetri)** | Video/görsel katmanlarında GPU (WebGL2) üzerinde çalışan renk paneli: **Temel düzeltme** (sıcaklık, tint, pozlama, kontrast, parlak alanlar, gölgeler, beyazlar, siyahlar, doygunluk), **Yaratıcı** (canlılık, solmuş film, yaratıcı doygunluk, gölge/parlak alan tonlama) ve **Vinyet** (miktar, orta nokta, yuvarlaklık, yumuşaklık); **Eğriler**: ana + kırmızı/yeşil/mavi RGB eğrileri, grafiğe tıklayıp nokta ekleme, sürükleme, çift tıkla silme (monoton kübik, taşma yok) ve 8 hazır eğri; her bölüm ayrı açılıp kapanır, 13 hazır görünüm. Matematik FilmCraft'tan uyarlandı (aşağıya bakın). |
| **Ses efektleri** | Ses içeren her klipte: alçak/yüksek kesme filtreleri, 3 bantlı EQ (bas, ayarlanabilir orta, tiz), kompresör (eşik, oran, atak, bırakma, kazanç), yankı (süre, tekrar, miktar), reverb (süre, miktar) ve pan; 12 hazır ayar (ses netliği, podcast, telefon, radyo, salon…). Önizlemede ve dışa aktarımda aynı duyulur. |
| **Scope ve ses ölçer** | Ayrı panel: dalga formu (luma), RGB parade, vektörskop (renk hedefleri ve ten çizgisi) ve histogram; karışımın **EBU R128 / BS.1770** ses yüksekliği: anlık, kısa süreli ve entegre LUFS, sol/sağ tepe, hedef seçimi (−14 YouTube/Spotify, −16, −23 yayın, −24). |
| **İşaretçiler** | **M** ile oynatma kafasına işaretçi, cetvelde renkli bayrak ve ad; tıklayınca seçilir, Özellikler panelinde ad/renk/süre/not düzenlenir, **Shift+M** / **Ctrl+Shift+M** ile sonraki/önceki; tüm işaretçiler **CSV** olarak dışa aktarılır. |
| **Ripple düzenleme** | **Ripple Sil** (Shift+Delete: silinen klibin boşluğu kapanır), **Boşluğu Kapat**, **Q / W** ile oynatma kafasına kadar ripple kırpma, **Ctrl+K** ile tüm kanallarda kesme. |
| **Üç noktalı düzenleme** | Import Oynatıcı'da **I / O** ile giriş/çıkış işaretlenir; **Ekle** (`,`) aralığı oynatma kafasına yerleştirip sonrasını tüm açık kanallarda iter, **Üzerine yaz** (`.`) hedef kanaldakinin yerine koyar. Zaman çizelgesinde de I / O işaretlenir (son kullanılan monitöre göre); her iki In/Out varsa süreyi zaman çizelgesi aralığı belirler. **Kaldır** (`;`) aralığı boşluk bırakarak, **Çıkar** (`'`) boşluğu kapatarak siler; Alt+X işaretleri temizler. Her düzenleme tek Geri Al adımıdır. |
| **Otomatik kayıt ve kurtarma** | Her değişiklikten yaklaşık 1 sn sonra proje ve medya dosyaları tarayıcının IndexedDB deposuna yazılır (üst çubukta "Otomatik kaydedildi 12:03"); sekme kapanır, çöker ya da sayfa yenilenirse bir sonraki açılışta "Son oturum bulundu – Geri yükle" bandı çıkar. Özellikler panelinden kapatılabilir veya kayıtlı oturum silinebilir; hiçbir şey sunucuya gönderilmez. |
| **Hız ve hız eğrisi** | 0,1×–10× hız, ses perdesini koruma, 6 hazır hız eğrisi (montaj, kahraman anı, mermi, atlama, hızlı giriş/çıkış). Süre değişince kanaldaki sonraki klipler birlikte kayar; bölünen ve kırpılan parçalar aynı kareleri gösterir. **Ters oynat** klibin kullanılan bölümünü ffmpeg.wasm ile ters yazar (uzun kliplerde önce bölmek gerekir); **Kareyi dondur** oynatma kafasındaki kareyi 3 sn tutar. |
| **Tuval ve en-boy oranı** | Önizlemenin altından 16:9, 9:16, 1:1, 4:5, 4:3, 21:9; kareyi doldurmayan görüntünün arkasında bulanık kopyası veya düz renk. |
| **Video efektleri, yeşil perde, maske** | 14 hareketli efekt (glitch, RGB ayrışma, VHS, gren, eski film, sarsıntı, ritmik zoom, flaş, ışık sızması, dalga, ayna, kaleydoskop, mozaik, neon), renk benzerliği/kenar/taşma ayarlı chroma key, 6 maske şekli (yumuşak kenar, ters çevirme). WebGL2 gerekir; önizleme ve dışa aktarım aynıdır. |
| **Yazı animasyonu ve çıkartmalar** | 8 giriş, 6 çıkış, 7 sürekli animasyon (daktilo, kelime kelime, harf harf, dalga, gökkuşağı, karaoke kelime vurgusu…), 8 tek tıkla yazı stili, 48 emoji çıkartması. |
| **Ritim işaretleme** | Klibin sesindeki vuruşları bulup zaman çizelgesine işaretçi koyar; klipler işaretçilere yapışır. |
| **Altyazı (SRT / WebVTT)** | "Altyazı" düğmesiyle SRT veya VTT dosyası yeni bir altyazı kanalına (her satır bir yazı klibi, altyazı biçiminde) aktarılır; bir kanalın yazı klipleri Özellikler panelinden SRT veya WebVTT olarak dışa aktarılır. Dışa aktarılan videoya yakılmış olarak çıkar. |
| **Otomatik altyazı** | "Oto. altyazı" düğmesi konuşmayı yazıya döker (21 dil) ve kelime zamanlı altyazı olarak ekler: karaoke, sosyal veya klasik görünüm. Whisper modeli (41 / 77 / 249 MB) ilk kullanımda indirilir ve WebAssembly ile tarayıcıda çalışır; ses cihazdan çıkmaz. Türkçe için "büyük" model önerilir; özel adlar elle düzeltme isteyebilir. |
| **Şarkı sözü** | Yapıştırılan ya da dosyadan (LRC, TXT, SRT, VTT) alınan sözler şarkıyla eşlenir: dosyadaki zamanlarla, tanınan kelimelerle hizalanarak otomatik veya şarkı çalarken dokunarak. Altyazı kanalının tamamı ±0,1 / ±0,5 sn kaydırılabilir. Otomatik altyazı gibi, yalnızca kitaplıkta duran bir mp3 ile de çalışır. |
| **50 şablon** | Sosyal medya, iş, kutlama, gezi ve eğitim için hazır kurgular (9:16, 1:1, 4:5, 16:9, 21:9). Fotoğraf ve videolar kareleri sırayla doldurur, yazılar ve müzik değiştirilir, canlı önizlenir; sonuç tek Geri Al adımıyla eklenen normal bir projedir. |
| **Öğretici ve Yardım** | İlk açılışta 9 adımlık tur (Geç, Esc, noktalarla atlama); **Yardım** düğmesinde rehber, kısayollar, Hakkında ve turu yeniden başlatma. |
| **Dışa aktarma** | WebM (VP9/VP8 + Opus) ya da tarayıcı destekliyorsa MP4 (H.264 + AAC); yalnızca ses (Opus / AAC). Çözünürlük (1080p, 720p, 4K, dikey, kare, özel), kare hızı, bit hızı, ilerleme çubuğu, önizleme ve indirme. WebM çıktısına süre bilgisi otomatik eklenir. |
| **Dockable paneller** | İçe Aktarılan Medya, Composer / Editör, Özellikler, Import Oynatıcı ve Zaman Çizelgesi birer panel: sekmesinden tutup başka bir kenara sürüklenebilir, üst üste sekme hâline getirilebilir, kenarlarından boyutlandırılabilir, kapatılıp **Yerleşim** menüsünden geri açılabilir. Düzen tarayıcıda saklanır, menü geçişlerinde ve yeniden açılışta korunur; tek tıkla varsayılana dönülür. |
| **Kaynak oynatıcı** | Ayarların altındaki ikinci oynatıcı: seçilen, içe aktarılan ya da üzerine sürükleyip bıraktığınız klibi tek başına, kendi kontrolleriyle oynatır ve **Ekle** ile oynatma kafasına yerleştirir. Zaman çizelgesi oynarken sesler çakışmaz; hangisi başlarsa diğeri durur. |
| **Canlı TV (Oynatıcı)** | `iptv-org` listesinden binlerce açık yayın: arama, grup / kategori / ülke / **dil** filtresi, sıralama, favoriler (tarayıcıda kalıcı), son izlenenler, yetişkin içeriği gizleme. HLS yayınları hls.js ile oynatılır; **ekran paylaşımı** ve **yayın/ekran kaydı** vardır; kayıt her zaman **.mp4** olarak verilir (MPEG-TS/WebM kayıtlar tarayıcıda kayıpsız MP4'e aktarılır, gerekirse H.264/AAC'ye dönüştürülür; orijinali de indirilebilir) ve tek tıkla editöre aktarılır. |
| **Dünya görünümü** | `/player` açılışında three.js ile çizilen dünya: gerçek güneş konumuna göre gece/gündüz, bulut, atmosfer. TV (kırmızı) ve radyo (yeşil) kanalları ülkelerinde birer nokta; fare / parmak ile döndürülür, seçilen kanal açılır, açılmayan kaldırılır. |
| **Kayıt güvenliği** | Biten her kayıt tarayıcıda saklanır (**Kayıtlarım**). "Editörde aç" dolu bir projede sorar: sonuna ekle ya da projeyi saklayıp yeni projede aç (**Kayıtlı projeler**). |
| **Mobil** | 900 px altındaki ekranlarda önizleme üstte, Zaman Çizelgesi / Özellikler / Medya / Kaynak Oynatıcı sekmeler hâlinde; menü alt çubuğa iner, düğmeler simgeye küçülür. |
| **Proje** | Proje ayarları (çözünürlük, FPS, arka plan), projeyi medyası ve yazı tipleriyle tek `.veditor` dosyasına kaydetme (başka cihazda oynatma kafası, yakınlaştırma, seçim ve işaretlere kadar kaldığı yerden açılır) ya da yalnızca düzenlemeyi `.json` olarak kaydetme, TR / EN arayüz. |

## Çalıştırma

```bash
npm install
npm run dev          # Vite geliştirme sunucusu: http://localhost:8080 (tarayıcıyı açar)
npm run build        # tip denetimi + üretim derlemesi → dist/
npm run preview      # dist/ klasörünü http://localhost:8080 üzerinden sunar
```

Geliştirme kabuğu (`src/app/App.tsx`) bir yan menü ile üç rota içerir; editör `/video-editor` altındadır.
**Chrome / Edge** (Chromium tabanlı tarayıcılar) önerilir; Firefox'ta dışa aktarma WebM ile sınırlıdır, Safari'de
MediaRecorder desteği kısıtlıdır. Node 20+ gerekir.

## Kullanım

1. **İçe Aktar** ile video / ses / görsel dosyalarını ekleyin (ya da sol panele veya zaman çizelgesine sürükleyin).
2. Medya kartındaki **＋** ile oynatma kafasına ekleyin, çift tıklayın ya da doğrudan istediğiniz kanala sürükleyin.
   Ses dosyaları otomatik olarak ses kanalına gider; video bir ses kanalına bırakılırsa yalnızca sesi kullanılır.
3. Klipleri sürükleyin, uçlarından kırpın, **S** ile bölün. Sağ tık menüsünde tüm işlemler vardır.
4. Bir klibi seçince **Özellikler** panelinde ses, fade, opaklık, ölçek, konum, kırpma/döndürme, efektler, keyframe animasyonu, geçişler ve yazı/büyüteç ayarları görünür.
   Seçtiğiniz medya aynı anda soldaki **Kaynak Oynatıcı**'da açılır; oradan izleyip **Ekle** ile zaman çizelgesine koyabilirsiniz.
5. **Ses Kaydet** ile mikrofondan seslendirme kaydedin; kayıt oynatma kafasından başlar ve durdurunca ses kanalına eklenir.
6. **Dışa Aktar**'a basın; bir boyut (480p … 4K) seçin; video hazırlanır ve bitince kendiliğinden iner. Biçim, FPS ve kalite aynı penceredeki listelerdedir.
   Tarayıcı WebCodecs destekliyorsa kareler gerçek zamandan bağımsız işlenir (`engine/offline.ts`, mediabunny); desteklemiyorsa video oynatılarak
   kaydedilir ve videonun süresi kadar sürer.

### Canlı TV (Oynatıcı sayfası)

Sol menüdeki **Canlı TV** (`/player`) sayfası [iptv-org](https://github.com/iptv-org/iptv) topluluk
listesini açar: `index.m3u` yayınları, iptv-org API'si de kanal bilgilerini (ülke, kategori, dil,
yetişkin işareti, logo) verir. İkisi `tvg-id` üzerinden eşleştirilir.

- **Arama** ad, ülke, kategori ve dil üzerinde birlikte çalışır (birden çok kelime yazılabilir).
- **Filtreler:** Grup (listenin kendi `group-title` değeri), Kategori, Ülke ve **Dil**. Her seçenek
  yanında kaç kanal olduğunu gösterir. **Yetişkin içeriği gizle** her açılışta yeniden açılır; diğer
  bütün ayarlar (filtre, sıralama, ses, görünüm, panel genişliği) son bırakıldığı gibidir.
- **Dünya:** ülkeye tıklayınca o ülke seçilir, noktaya tıklayınca kanal açılır. Listeler kanalın ülke
  içindeki yerini vermez; konum bildiren radyolar dışında noktalar ülkeye eşit dağıtılır. "Açılmayanları
  otomatik bul" açıkken seçilen ülkenin en çok 300 TV kanalı arka planda denenir. `http://` yayınlar
  güvenli sayfada açılamadığından gizlenir.
- **Radyo:** [radio-browser.info](https://www.radio-browser.info/) dizininden en çok dinlenen 3000
  istasyon; ülke seçilince o ülkenin tümü.
- **Liste / kart görünümü:** kart boyutu, sütun sayısı, bilgi satırı ve panel genişliği ayarlanabilir.
- **Sıralama:** ad A→Z / Z→A, gruba göre, ülkeye göre, **son izlenenler**, liste sırası.
- **Favoriler:** satırdaki yıldız; "Yalnızca favoriler" ile süzülür. Favoriler ve son izlenenler
  tarayıcıda (`localStorage`) kalır, liste yenilense de kaybolmaz.
- **Oynatma:** HLS (`.m3u8`) yayınları [hls.js](https://github.com/video-dev/hls.js) ile, diğerleri
  doğrudan oynatılır. Ses, tam ekran, küçük pencere (PiP), adresi kopyalama ve yeni sekmede açma.
- **Ekran paylaşımı:** "Ekran Paylaş" ile ekranınız/pencereniz oynatıcıya alınır (tarayıcının kendi
  seçicisi çıkar). Paylaşımı tarayıcıdan durdurduğunuzda kanal geri gelir.
- **Kayıt:** "Kaydet" o an ekranda olanı (kanal ya da paylaşılan ekran) WebM olarak kaydeder;
  biten kayıt **Kayıtlarım**'da saklanır, kayıt sürerken sayfadan çıkılırsa da kaybolmaz; süre bilgisi dosyaya yazılır, böylece kayıt sarılabilir ve **Editörde aç** ile tek tıkla video
  editörüne medya olarak eklenir.
- **Kendi listeniz:** `/player?playlist=<m3u adresi>&api=<iptv-org api adresi>` ile başka bir liste
  yüklenebilir (`&radio=<radio-browser adresi>` radyoları da ekler; `api` boş bırakılırsa yalnızca listenin kendi grupları kullanılır).
- **Telefonda:** menü akordiyondur: **Filtreler** ve **Kanallar** bölümlerinden biri açılınca diğeri
  kapanır, **Canlı TV** başlığı menünün tamamını katlar ve yerini dünya / video doldurur. Seçilen kanal
  tam ekran açılır (Filtreler > "Kanalı tam ekran aç" ile kapatılabilir).
- **Tam ekran:** önceki / sonraki kanal, dünya, ses ve çıkış düğmeleri ekrandadır; birkaç saniye sonra
  gizlenir, dokununca geri gelir. Yalnızca `<video>` için tam ekran veren iPhone'da oynatıcı sayfayı kaplar.

Liste birkaç MB'tır; ilk yüklemeden sonra IndexedDB'de 12 saat saklanır, sağ üstteki yenile
düğmesiyle tazelenir.

> **Not:** Yayınlar üçüncü tarafların sunucularındadır. Tarayıcıdan oynatılabilmeleri için sunucunun
> CORS izni vermesi gerekir; vermeyen kanallarda "tarayıcıdan erişime izin vermiyor (CORS)" uyarısı
> çıkar ve adres harici bir oynatıcıda (VLC vb.) açılabilir. Yayın içeriğinden ve kullanım
> haklarından iptv-org listesi değil, yayıncılar sorumludur.

### Panel yerleşimi

Ekrandaki beş panelin (Medya, Önizleme, Özellikler, Kaynak Oynatıcı, Zaman Çizelgesi) hepsi **dockable**'dır:

- Panelin **sekmesinden tutup sürükleyin**; bırakma sırasında hedef alan vurgulanır. Bir panelin kenarına
  bırakırsanız yan yana/alt alta yerleşir, ortasına bırakırsanız sekme olarak o panelin üzerine eklenir.
- Panellerin arasındaki **ayraçları sürükleyerek** boyutlandırın.
- Sekmedeki **×** ile paneli kapatın; üst çubuktaki **Yerleşim** menüsünden işaretleyerek geri açın.
- **Yerleşim → Varsayılan yerleşime dön** ilk açılıştaki düzeni geri getirir.

Düzen tarayıcıda (`localStorage`, `veditor.layout.v1`) saklanır: menüler arasında gezinseniz de sayfayı
kapatıp açsanız da paneller bıraktığınız yerde kalır. Varsayılan düzen: solda **Özellikler** ve altında
**Kaynak Oynatıcı**, ortada **Önizleme**, sağda **Medya**, altta tam genişlikte **Zaman Çizelgesi**.

### Kısayollar

| Tuş | İşlev |
| --- | --- |
| `Space` | Oynat / Duraklat |
| `S` | Seçili klibi (yoksa oynatma kafası altındaki klipleri) böl |
| `T` | Oynatma kafasına yazı katmanı ekle |
| `Delete` / `Backspace` | Seçili klipleri sil |
| `Ctrl+Z` / `Ctrl+Y` | Geri al / Yeniden yap |
| `Ctrl+D` | Çoğalt |
| `Ctrl+A` | Tüm klipleri seç |
| `M` | Seçili klibi sessize al / aç |
| `← / →` (+`Shift`) | Kare kare (1 sn) ilerle |
| `J` / `K` / `L` | 5 sn geri / duraklat / 5 sn ileri |
| `Home` / `End` | Başa / sona git |
| `+` / `-`, `Ctrl+Tekerlek` | Yakınlaştır / uzaklaştır |
| `Ctrl+S` / `Ctrl+E` | Projeyi kaydet / Dışa aktar |

## Mimari

```
index.html                         Vite giriş sayfası (#root)
src/main.tsx                       React kökü
src/index.css                      Tailwind v4 + shadcn tema değişkenleri (oklch), dark variant
src/app/App.tsx                    Geliştirme kabuğu: yan menü + react-router rotaları (host uygulamayı taklit eder)
src/lib/utils.ts                   shadcn `cn()` yardımcısı
src/components/ui/                 shadcn/ui bileşenleri (new-york): button, input, textarea, label, separator, badge,
                                   switch, slider, select, native-select, dialog, dropdown-menu, context-menu, tooltip,
                                   scroll-area, sonner
src/features/iptv/                 ▶ CANLI TV MODÜLÜ (/player rotası)
  index.ts                         Genel API: <IptvViewer />, loadCatalog, parseM3u, prefs
  components/IptvViewer.tsx        Sayfa: katalog yükleme, filtre/sıralama, liste + oynatıcı
  components/FilterBar.tsx         Arama, grup/kategori/ülke/dil, sıralama, favori ve yetişkin anahtarları
  components/ChannelList.tsx       Pencereli (virtualized) kanal listesi – on binlerce satır için
  components/StreamPlayer.tsx      hls.js + yerel oynatma, ekran paylaşımı, kayıt
  engine/m3u.ts                    Genişletilmiş M3U ayrıştırıcı (EXTINF/EXTVLCOPT/EXTGRP)
  engine/catalog.ts                Liste + iptv-org API birleştirme, önbellek, filtre değerleri
  engine/prefs.ts                  Favoriler, son izlenenler, görünüm ayarları (localStorage)
  engine/recorder.ts               MediaRecorder sarmalayıcı (+ WebM süre yaması)
  engine/idb.ts                    Küçük IndexedDB anahtar/değer deposu (katalog önbelleği)
  engine/i18n.ts                   TR / EN çeviriler (dil anahtarı editörle ortak)
src/features/video-editor/         ▶ ÖZELLİK MODÜLÜ (host uygulamaya kopyalanacak klasör)
  index.ts                         Genel API: <VideoEditor />, Store, Player, Exporter, i18n, tipler
  editor.css                       Zaman çizelgesi / klip / medya kartı stilleri (.veditor altında, shadcn değişkenlerini kullanır)
  components/VideoEditor.tsx       Ana bileşen: düzen, düzenleme komutları, kısayollar, diyaloglar
  components/EditorDock.tsx        Dockable panel düzeni (dockview): varsayılan yerleşim, kalıcılık, Yerleşim menüsü
  components/SourcePlayer.tsx      Kaynak oynatıcı (seçilen / sürüklenen klibi tek başına oynatır)
  components/TopBar.tsx            Proje adı, aç/kaydet, dil, dışa aktar
  components/MediaLibrary.tsx      Medya kitaplığı (içe aktarma, sürükle-bırak, kayıt)
  components/Preview.tsx           Canvas önizleme, taşıma kontrolleri, görünüm modu, monitör sesi
  components/TimelinePanel.tsx     Araç çubuğu + zaman çizelgesi (Radix ContextMenu ile sağ tık menüsü)
  components/Inspector.tsx         Klip / kanal / proje özellik paneli
  components/ExportDialog.tsx      Dışa aktarma diyaloğu (ilerleme, önizleme, indirme)
  components/RecordDialog.tsx      Mikrofon kayıt diyaloğu
  components/OpenProjectDialog.tsx Proje açarken medya eşleştirme
  hooks/useEditor.tsx              EditorSession (createEditorSession / getDefaultEditorSession), EditorProvider (attach/destroy),
                                   useEditor, useStoreEvents, usePlayerTime, useI18n
  hooks/useImportFiles.ts          Bildirimli dosya içe aktarma
  engine/types.ts                  Track, Clip, Project, MediaItem, Export* tipleri
  engine/state.ts                  Proje modeli, seçim, geri al / yeniden yap, yerleşim/çakışma, bölme, biçimlendirme
  engine/media.ts                  İçe aktarma, metadata, küçük resimler, dalga formu, dönüştürücü seçimi
  engine/transcode.ts              Tarayıcıda dönüştürme (ffmpeg.wasm): çekirdek yükleme, yeniden deneme merdiveni
  engine/serverTranscode.ts        Sunucuda dönüştürme istemcisi (yükle → sorgula → indir), sağlık yoklaması
  engine/diagnostics.ts            Konsol ortam raporu ve içe aktarma izi
  engine/csp.ts                    Güvenlik politikası ihlallerinin kaydı
  engine/player.ts                 Oynatma motoru: AudioContext saati, Web Audio miks grafı, Canvas kompozit, geçişler, yazı, kırpma/döndürme, efektler, büyüteç
  engine/keyframes.ts              Keyframe animasyonu: ara değerleme, otomatik keyframe, hazır hareketler
  engine/grade.ts                  Renk düzenleme (WebGL2, FilmCraft Lumetri hesaplarından uyarlandı)
  engine/loudness.ts               EBU R128 / BS.1770 ses yüksekliği ölçümü
  engine/audiofx.ts                Klip ses efektleri zinciri (Web Audio)
  engine/autosave.ts               Otomatik kayıt ve kurtarma (IndexedDB)
  engine/speed.ts                  Hız ve hız eğrisi: klip zamanı ↔ kaynak zamanı
  engine/reverse.ts                Ters oynatma (ffmpeg.wasm)
  engine/pixelfx.ts                Video efektleri, chroma key ve maskeler (WebGL2)
  engine/textanim.ts               Yazı animasyonları, stiller ve çıkartmalar
  engine/beats.ts                  Vuruş bulma
  engine/captions.ts               SRT / WebVTT okuma ve yazma
  engine/lyrics.ts                 Şarkı sözü: LRC okuma, duyulan kelimelerle hizalama
  engine/projectfile.ts            .veditor dosyası: proje, medya ve yazı tipleri bir arada
  engine/view.ts                   Oynatma kafası, yakınlaştırma, seçim ve işaretler
  engine/timeline.ts               Zaman çizelgesi DOM motoru (cetvel, sürükleme/kırpma/yapışma) – React ref ile sarılır
  engine/exporter.ts               Dışa aktarma: hızlı yol, olmazsa MediaRecorder
  engine/offline.ts                Kare kare hızlı dışa aktarma (WebCodecs)
  engine/mediafile.ts              Dosyadan doğrudan kare ve ses okuma
  engine/webm-fix.ts               WebM çıktısına Duration alanı ekleyen EBML yamalayıcı
  engine/i18n.ts                   TR / EN çeviriler
public/api/convert.php             Sunucu tarafı dönüştürme uç noktası (PHP + ffmpeg, işler halinde)
public/api/config.example.php      Sunucu dönüştürme ayarları örneği (yol, sınırlar, token)
test/                              Playwright uçtan uca duman testi (üretim derlemesine karşı) ve fikstür üretici
test/fixtures/iptv/                Canlı TV testleri için sahte iptv-org listesi ve API dosyaları
test/php-router.php                Testte dist/ klasörünü PHP ile sunar (SPA yedeği + gerçek API)
```

**Katmanlar:** `engine/` React'ten bağımsız, tip güvenli sınıflardan oluşur (Store olay yayar, Player/Exporter
bu Store'u kullanır). Bu nesneler bir `EditorSession` içinde React ağacının dışında yaşar; `EditorProvider`
bağlanırken motoru `attach()`, ayrılırken `destroy()` eder (proje korunur, medya öğeleri serbest bırakılır); bileşenler
`useStoreEvents([...])` ile yalnızca ilgili olaylarda yeniden çizilir (`useSyncExternalStore`). Zaman çizelgesi
performans nedeniyle imperatif kalır ve `TimelinePanel` içinde bir ref üzerinden yönetilir.

**Oynatma senkronu:** Ana saat `AudioContext.currentTime`'dır. Her karede aktif kliplerin öğeleri kaynak
konumuna (`offset + (t - start)`) hizalanır; 200 ms'den fazla sapan öğe yeniden konumlanır, yaklaşan klipler
1,5 sn önceden hazırlanır. Her klip kendi `GainNode`'una, her kanal kendi kanal kazancına bağlıdır; miks hem
hoparlöre hem de dışa aktarma için `MediaStreamDestination`'a gider.

## Başka bir uygulamaya entegrasyon (WMS)

Editör, KREAWMS-FRONTEND-SHADCN gibi bir shadcn/ui uygulamasına **bir menü öğesi + rota** olarak eklenmek üzere
tasarlandı. Varsayılan host varsayımları: Vite + React + TypeScript, Tailwind CSS v4, shadcn/ui (new-york, CSS
değişkenleri, `@/` takma adı), lucide-react ikonları, react-router. Adımlar:

1. **Klasörü kopyalayın:** `src/features/video-editor/` → host uygulamada aynı yola.
2. **shadcn bileşenlerini sağlayın:** Host'ta yoksa `npx shadcn@latest add button input textarea label separator
   badge switch slider select dialog dropdown-menu context-menu tooltip scroll-area sonner` çalıştırın. `native-select`
   shadcn kayıt defterinde yeni bir bileşendir; yoksa `src/components/ui/native-select.tsx` dosyasını kopyalayın.
   Modül yalnızca `@/components/ui/*` ve `@/lib/utils` yollarına bağımlıdır.
3. **Bağımlılıklar:** `react-router-dom` hariç `package.json` içindeki `dependencies` (radix-ui, lucide-react,
   sonner, clsx, tailwind-merge, class-variance-authority, panel yerleşimi için **dockview-react**, kodek
   dönüştürme için **@ffmpeg/ffmpeg**, **@ffmpeg/util**, **@ffmpeg/core**, Canlı TV için **hls.js**)
   host'ta bulunmalıdır. Yalnızca editörü alıyorsanız `hls.js` gerekmez. Host shadcn'in eski
   `@radix-ui/react-*` paketlerini kullanıyorsa `src/components/ui` içindeki `from 'radix-ui'` içe aktarmaları
   host'un kendi bileşenleriyle değiştirilebilir; editör bileşenleri Radix'e doğrudan bağımlı değildir.
4. **Rota ve menü:**

   ```tsx
   import { VideoEditor } from '@/features/video-editor';

   // Rota (react-router örneği)
   <Route path="/video-editor" element={<VideoEditor embedded />} />

   // Menü öğesi (sidebar)
   { title: 'Video Editörü', url: '/video-editor', icon: Clapperboard }
   ```

   Editör, kendisini saran kapsayıcının yüksekliğini doldurur; sayfa kapsayıcısına `h-full min-h-0`
   (ya da `h-[calc(100vh-…)]`) vermeniz yeterlidir. `embedded` özelliği üst çubuktaki markayı gizler.
5. **Tema:** Editör koyu temada çalışacak şekilde kök öğesine `dark` sınıfını ekler ve yalnızca shadcn CSS
   değişkenlerini (`--background`, `--primary`, `--sidebar` …) kullanır; host'un renk paleti otomatik uygulanır.
   Host'ta `@custom-variant dark (&:is(.dark *))` (Tailwind v4 shadcn varsayılanı) tanımlı olmalıdır.
6. **Geri çağrılar:** `onExport(result, fileName)` ile dışa aktarılan dosyayı WMS'e yükleyebilir,
   `onReady(ctx)` ile `store`/`player`/`exporter` nesnelerine erişebilirsiniz.
7. **Menü geçişlerinde proje korunur:** Proje, medya, geri al geçmişi ve oynatma kafası bir **editör
   oturumunda** (`EditorSession`) yaşar; bu nesne React ağacının dışındadır. Kullanıcı başka bir menü
   sayfasına geçip geri döndüğünde editör aynı oturuma yeniden bağlanır, hiçbir şey kaybolmaz (video/ses
   öğeleri ve AudioContext ayrılırken serbest bırakılır, dönüşte yeniden kurulur). Varsayılan olarak paylaşılan
   tek bir oturum kullanılır; kontrolü elinize almak için oturumu bir kez oluşturup `session` özelliği ile verin:

   ```tsx
   import { VideoEditor, createEditorSession, resetDefaultEditorSession } from '@/features/video-editor';

   const editorSession = createEditorSession();   // modül düzeyinde: uygulama ömrü boyunca tek örnek
   <Route path="/video-editor" element={<VideoEditor embedded session={editorSession} />} />

   // Çıkış yaparken paylaşılan varsayılan oturumu boşaltmak için:
   resetDefaultEditorSession();
   ```

Host uygulamanın `package.json` ve `components.json` dosyaları paylaşılırsa bileşen sürümleri ve takma adlar
birebir hizalanabilir.

## Arama motorları ve yapay zekâ asistanları

`npm run build`, `vite build` ardından `scripts/prerender.mjs` çalıştırır: `/`, `/en`, `/templates`, `/help`, `/about` ve
`/player` için kendi başlığı, açıklaması, canonical adresi, JSON-LD verisi ve metni olan statik HTML ile `sitemap.xml`,
`robots.txt`, `llms.txt` ve `llms-full.txt` yazar. Sayfa listesi `src/app/seo.ts`, yardım metinleri
`src/features/video-editor/engine/help.ts` içindedir.

| Derleme değişkeni | Anlamı |
| --- | --- |
| `VITE_SITE_URL` | Sitenin açık adresi (varsayılan `https://veditor.krea.tr`) |
| `VITE_GSC_VERIFICATION` | İsteğe bağlı: Google Search Console "HTML etiketi" kodu |

## Test ve CI

```bash
npm install
npx playwright install chromium
npm run lint          # ESLint (typescript-eslint, react-hooks, react-refresh)
npm run build         # tsc + vite build
npm test              # Playwright testleri (dist/ üzerinden): smoke, effects, site
```

Aynı adımlar GitHub Actions üzerinde her push ve pull request için otomatik çalışır (`.github/workflows/ci.yml`);
ekran görüntüsü ve dışa aktarılan örnek video iş akışı çıktısı olarak yüklenir.

Test, üretim derlemesini yerel bir sunucudan (SPA yedeği ile) başsız Chromium'da açar; deterministik fikstürler
(iki VP8 video, WAV ton, PNG) üretir, içe aktarma → yerleştirme → bölme/geri alma → fare ile sürükleme/kırpma →
oynatma/kompozit/ızgara → sesi ayırma → sahte mikrofonla seslendirme kaydı → geçişler → yazı katmanı → sağ tık
menüsü → proje kaydet/aç → dışa aktarma akışını doğrular ve çıktıyı Playwright ile gelen ffmpeg ile kontrol eder.
Canlı TV sayfası, `test/fixtures/iptv/` altındaki sahte bir iptv-org listesine karşı sınanır (hiçbir
genel yayına bağlanılmaz): listenin ayrıştırılması (grup adındaki virgül, `#EXTGRP`, `#EXTVLCOPT`,
URL'siz satır), API birleştirmesi (ülke/dil/kategori), dil filtresi, yetişkin süzgeci, sıralama,
arama, favorinin yeniden yüklemeden sonra kalması, kanalın oynaması, kaydın **editöre klip olarak**
düşmesi, erişilemeyen yayının kendini açıklaması, ekran paylaşımının (tarayıcı seçicisi taklit
edilerek) hem görüntülenip hem kaydedilmesi ve **telefon boyutunda** listenin yeterli yüksekliği
alıp filtrelerin menü düğmesiyle açılıp kapanması. Panel yerleşimi de gerçek fare ile sınanır: bir panel sekmesi sürüklenip başka bir panelin üzerine bırakılır,
**Yerleşim** menüsünden panel gizlenip geri açılır, düzenin saklandığı ve varsayılana dönüldüğü doğrulanır;
kaynak oynatıcının seçilen klibi oynattığı, üzerine bırakılan dosyayı içe aktardığı ve zaman çizelgesi ile
aynı anda ses vermediği kontrol edilir. Ayrıca ayrı tarayıcı oturumlarında gerçek tıklama ile oynatma, dar bir
CSP altındaki davranış ve – makinede PHP varsa – `dist/` klasörünü PHP ile sunarak **sunucu tarafında
dönüştürme** uçtan uca sınanır (sunucu dönüştürür,
editör sunucuyu tercih eder, sunucu reddettiğinde tarayıcıya düşülür, işler sunucuda temizlenir).
Çıktılar `test/output/` altına yazılır.

### Otomatik birleştirme (auto-merge)

Özel depolarda ücretsiz planda dal koruma kuralı olmadığı için GitHub'ın kendi auto-merge'i CI'yı bekleyemez.
Bu yüzden iş akışında CI'ya bağlı bir `automerge` işi vardır: **`automerge` etiketi** taşıyan ve taslak olmayan bir
pull request, test işi yeşil olur olmaz merge commit ile `main` dalına birleştirilir. Etiketi kaldırmak veya PR'ı
taslağa çevirmek otomatik birleştirmeyi durdurur.

## Desteklenen dosyalar (tüm kodekler)

Tarayıcılar yalnızca kendi derlemelerinde bulunan kodekleri açar: telifli kodekler olmadan derlenmiş Chromium
sürümleri **H.264/AAC** dosyalarını (telefon ve WhatsApp videolarının neredeyse tamamı) reddeder, HEVC/H.265,
ProRes, DivX ve WMV'yi ise hiçbir tarayıcı açmaz. Veditor bu boşluğu kendi kodek setiyle kapatır: tarayıcı bir
dosyayı çözemezse dosya WebM'e (VP8 + Vorbis) dönüştürülüp öyle eklenir: sitenin sunucusunda `ffmpeg` varsa
**sunucuda** (hızlı yol, aşağıya bakın), yoksa tarayıcıda **ffmpeg.wasm** ile (açık kaynak, `@ffmpeg/core`).
Kullanıcı yalnızca bir ilerleme bildirimi görür; başka bir işlem yapması gerekmez.

| Tür | Doğrudan açılanlar | Otomatik dönüştürülenler |
| --- | --- | --- |
| Video | WebM (VP8/VP9/AV1), MP4/MOV (H.264 + AAC, tarayıcı destekliyorsa) | H.264/AAC (desteklenmiyorsa), HEVC/H.265, ProRes, MPEG-2 (.mts/.m2ts), AVI/DivX, WMV, FLV, 3GP, VOB, MXF |
| Ses | MP3, WAV, M4A/AAC, OGG/Opus, FLAC | WMA, AC3, AMR, AIFF, CAF |
| Görsel | PNG, JPEG, GIF, WebP, AVIF, SVG | — (HEIC/HEIF dönüştürülmez) |

**Nasıl çalışır**

- Kodek çekirdeği (`ffmpeg-core.js` + `ffmpeg-core.wasm`, ~31 MB) derleme sırasında `node_modules`'tan
  `public/ffmpeg/` altına kopyalanır (`scripts/copy-ffmpeg-core.mjs`, `npm run build`/`dev` öncesinde otomatik
  çalışır) ve sitenin kendi alan adından sunulur. Dosya yoksa unpkg/jsDelivr'a düşülür.
- Çekirdek yalnızca ilk dönüştürmede indirilir, sonra tarayıcı önbelleğinde kalır; hiç dönüştürme gerekmezse
  hiç indirilmez. Her dağıtımdan sonra çekirdeğin sitede gerçekten sunulduğu HTTP ile denetlenir.
- Dönüştürme tek iş parçacıklı WebAssembly'de çalışır: kabaca gerçek zamanın 0,5–1 katı hızında ilerler
  (6 saniyelik klip ≈ 4 saniye). Görüntü en fazla 1080p'ye ölçeklenir ve 8 bit 4:2:0'a çevrilir (HDR/10 bit
  kaynaklar için gerekli). Bildirimde geçen ve tahmini süre görünür; uzun dönüşümler **İptal** ile durdurulabilir.
- Bir deneme başarısız olursa sırayla daha ucuz ayarlarla tekrar denenir: 1080p → 720p → yalnızca video
  (ses akışı çevrilemiyorsa). Bellek hatasından sonra kodek çekirdeği sıfırlanır, böylece sonraki dosya
  önceki çöküşten etkilenmez. Çıktıda görüntü akışı yoksa ya da dosya boşsa bu bir hata olarak bildirilir.
- Dosya türü MIME tipinden, uzantıdan ya da (ikisi de yoksa) dosyanın ilk baytlarından belirlenir; uzantısız
  kamera dosyaları da tanınır.
- Dönüştürme de başarısız olursa bildirim nedenini söyler (bozuk dosya, okunamadı, süre doldu). 400 MB'tan büyük
  dosyalarda dalga formu çizilmez; klip yine de normal kullanılır.

### Sunucu tarafında dönüştürme (hızlı yol)

Tarayıcıdaki dönüştürme her yerde çalışır ama tek iş parçacıklı WebAssembly'de koştuğu için uzun bir HEVC
klibi dakikalar sürebilir. Sitenin kendi sunucusunda `ffmpeg` varsa Veditor aynı işi **sunucuda** yaptırır;
tarayıcı yalnızca dosyayı yükler ve sonucu indirir. Sunucu yoksa, meşgulse, dosya limitin üstündeyse ya da
dönüştürme başarısız olursa otomatik olarak tarayıcıdaki dönüştürücüye düşülür – kullanıcı fark etmez,
yalnızca bildirim metni "sunucuda dönüştürülüyor" yerine "dönüştürülüyor" der.

Uç nokta derlemeyle birlikte gider: `public/api/convert.php` → `dist/api/convert.php`.

| İstek | Yanıt |
| --- | --- |
| `GET api/convert.php?action=health` | `{ok, ffmpeg, reason, formats, maxBytes, maxJobs, tokenRequired}` |
| `POST api/convert.php?action=start` (multipart `file`, `formats=webm,mp4`) | `{ok, job, format}` |
| `GET api/convert.php?action=status&job=…` | `{state: running\|done\|error, progress, log}` |
| `GET api/convert.php?action=result&job=…` | dönüştürülmüş WebM dosyası |
| `POST api/convert.php?action=cancel&job=…` | işi durdurur ve dosyaları siler |

**Hangi biçime dönüştürülür**

Sunucu, kendi ffmpeg'inin gerçekten yazabildiği kapsayıcıları `health` yanıtında `formats` altında bildirir.
Encoder'ın listede görünmesi yetmez — `h264_v4l2m2m`, `h264_vaapi` gibi donanım encoder'ları derlemede bulunur
ama paylaşımlı sunucuda arkalarında aygıt yoktur. Bu yüzden sunucu, aday encoder ile 0,3 saniyelik siyah bir
test klibi üretmeyi dener ve yalnızca **çıkış kodu 0** ile tamamlananı duyurur (MP4 ilk kareden önce başlığı
yazdığı için "dosya oluştu mu" sorusu yeterli değildir). Sonuç bir gün önbelleklenir. Kendi test klibini
üretemeyen çok dar derlemelerde deneme sonuçsuz sayılır ve `formats` içindeki `tested: false` ile bildirilir
(deploy çıktısında `not verifiable on this build`). Bu durumda yalnızca **yazılım** encoder'ları (libx264,
libvpx, libopenh264, AV1 …) listeye güvenilerek kabul edilir; `h264_v4l2m2m`, `h264_vaapi` gibi donanım
encoder'ları elenir — listenin en çok yanıldığı yer tam olarak orasıdır.
Duyurulan kapsayıcılar:
`webm` (VP8/VP9 – telifli kodekler olmadan derlenmiş tarayıcılar dahil her yerde oynar) ve/veya `mp4`
(H.264 – Chrome, Edge, Safari). Tarayıcı `canPlayType` ile kendi oynatabildiklerini belirler ve yalnızca
**iki tarafın da desteklediği** biçimi ister. Ortak biçim yoksa dosya sunucuya **hiç yüklenmez**; doğrudan
tarayıcıdaki dönüştürücü çalışır. (SiteGround'un sistem ffmpeg'i 9.0 sürümünde `libvpx` ve `libx264` yok; yalnızca
aygıtsız bir donanım encoder'ı (`h264_v4l2m2m`) listeliyor ve kendi test klibini de üretemediği için bu
encoder elenip `no-encoder` bildiriliyor — bu yüzden aşağıdaki statik derleme gerekir.)

**Sunucuda açmak için**

1. Barındırmada PHP çalışıyor olmalı (SiteGround'da varsayılan olarak çalışır) ve `proc_open`/`shell_exec`
   kapalı olmamalı. `action=health` çıktısındaki `reason` alanı eksik olanı söyler.
2. Sunucuda `ffmpeg` yoksa **ya da sistemdeki derleme `libvpx`/`libx264` içermiyorsa** (SiteGround'da
   durum budur), **tam** bir statik Linux derlemesini `public_html/api/bin/ffmpeg` konumuna yükleyip
   `chmod 755 bin/ffmpeg` yapın (ör. johnvansickle.com/ffmpeg statik derlemeleri; bunlarda libvpx, libvorbis
   ve libx264 bulunur). Betik önce `bin/ffmpeg`, sonra sistem yollarını, en son `PATH`'i dener.
   Kodek desteği olmayan bir ffmpeg `health` yanıtında `ok:false, reason:"no-encoder"` döner; editör bunu
   görür ve hiç yükleme yapmadan tarayıcıda dönüştürür.
3. Gerekirse `public/api/config.example.php` dosyasını `config.php` olarak kopyalayıp yol, boyut sınırı,
   eşzamanlı iş sayısı ve (uç nokta herkese açık olmasın isterseniz) `token` değerini ayarlayın.
   `.htaccess` hem `config.php`'yi hem de `bin/ffmpeg` dosyasını HTTP'ye kapatır.
4. Her dağıtımdan sonra `npm run deploy` çıktısı sunucunun ne sunduğunu yazar:
   `✔ server-side conversion: ffmpeg n6.1 → webm (libvpx + libvorbis), mp4 (libx264 + aac), up to 64 MB per file`
   ya da neden kullanılamadığı. Tarayıcı konsolundaki ortam raporunda da aynı satır bulunur.

İşler geçici bir klasörde tutulur, biten/terk edilen işler 30 dakika sonra (veya istemci dosyayı aldıktan
hemen sonra) silinir; aynı anda en fazla `max_jobs` dönüştürme çalışır ve iptal edilen bir iş sunucuda
gerçekten sonlandırılır. İstemciden gelen hiçbir metin kabuk komutuna girmez: dosya adı sunucuda üretilir,
tüm parametreler `escapeshellarg` ile kaçırılır.

### Konsol tanılaması

Her içe aktarma tarayıcıda olup bittiği için hata ayıklama bilgisi konsola yazılır (F12 → Console):

- Açılışta bir **ortam raporu**: tarayıcının çözebildiği kodekler tablosu, `blob:` oynatmanın çalışıp
  çalışmadığı, WebAssembly desteği, kodek çekirdeğine erişilip erişilemediği ve o ana kadarki CSP ihlalleri.
- Her dosya için adım adım **içe aktarma izi**: türün nasıl belirlendiği (MIME / uzantı / dosya başlığı),
  metadata sonucu, tarayıcı reddettiyse `MediaError` kodu ve mesajı, dönüştürme kararı, dönüştürme ilerlemesi
  ve sonucu, küçük resim / dalga formu sayıları. Başarısız içe aktarmalar katlanmamış bir grup olarak açılır.
- `window.veditor.diagnostics()` ile ortam raporunu istediğiniz an tekrar alabilirsiniz;
  `window.veditor` ayrıca `store`, `player`, `importFiles`, `ffmpeg` (tarayıcı dönüştürücüsü) ve
  `server` (sunucu dönüştürücüsü: `probeServer()`, `transcodeOnServer()`, `setServerToken()`) verir.

Bir dosya açılmıyorsa konsoldaki `[veditor] import ✖ …` grubu nedeni doğrudan gösterir: kodek desteği yok,
dosya bozuk, süre doldu ya da sayfanın güvenlik politikası engelliyor.

### Güvenlik politikası (CSP)

Editör yerel dosyaları `blob:` adresleriyle oynatır, küçük resimleri `data:` olarak üretir ve kodek çekirdeğini
WebAssembly ile derler. Barındırma panellerinin sıkça eklediği `default-src 'self'` gibi dar bir
**Content-Security-Policy** bunların hepsini engeller ve hata mesajları dosya bozukmuş gibi görünür. Derlemeyle
giden `.htaccess` çalışan bir politika yazar (Apache'de `Header set`, üst düzeyde tanımlı başlığı değiştirir):

```
media-src 'self' blob: data: https:   img-src 'self' data: blob: https:
worker-src 'self' blob:               script-src ... 'wasm-unsafe-eval' blob:
connect-src 'self' blob: data: https:
```

`https:` izinleri Canlı TV sayfası içindir: yayınlar ve kanal logoları rastgele üçüncü taraf
sunuculardan gelir, adresleri önceden bilinemez. Canlı TV'yi kullanmayacaksanız bu üç yönergeyi
`'self' blob: data:` ile sınırlayabilirsiniz.

Politika yine de engelliyorsa başlık Apache'den **sonra** ekleniyordur (CDN/proxy ya da barındırma paneli); o
zaman oradan düzeltilmelidir. Uygulama bu durumu tanır ve "sitenin güvenlik politikası engelliyor" uyarısını
gösterir; her dağıtımdan sonra sunucunun gönderdiği CSP başlığı ayrıca denetlenir.

> Lisans notu: `@ffmpeg/core` **GPL-2.0-or-later** ile dağıtılır ve bir worker içinde ayrı bir program olarak
> (ffmpeg komut satırı aracını çağırmak gibi) çalıştırılır; Veditor'un kendi kodu MIT olarak kalır. GPL
> istemeyen bir dağıtım için `public/ffmpeg/` klasörünü boş bırakıp dönüştürmeyi devre dışı bırakabilir ya da
> LGPL bir derleme (ör. libav.js) kullanabilirsiniz.

## Yayınlama (SiteGround'a dağıtım)

Uygulama statik bir derlemedir (`dist/`); SiteGround'a **FTPS** ile yüklenir. Tek bir dağıtım betiği hem yerelde hem
CI'da kullanılır: `scripts/deploy-siteground.mjs`.

### Otomatik: her commit'te

`main` dalına düşen her commit (auto-merge dahil) `.github/workflows/ci.yml` içindeki **Deploy to SiteGround** işini
tetikler: lint + derleme + uçtan uca test yeşil olduktan sonra uygulama derlenir ve yüklenir. Gerekli **repository
secrets**:

| Secret | Açıklama |
| --- | --- |
| `SITEGROUND_FTP_HOST` | FTP sunucu adresi (Site Tools → Site → FTP Accounts'ta gösterilir) |
| `SITEGROUND_FTP_USER` | FTP kullanıcı adı |
| `SITEGROUND_FTP_PASSWORD` | FTP parolası |
| `SITEGROUND_REMOTE_DIR` | Hedef klasör, örn. `public_html` ya da `public_html/veditor` (FTP hesabının kök dizinine göre) |
| `SITEGROUND_FTP_PORT` | `21` (FTP / açık FTPS) |

İsteğe bağlı ayarlar (repository **variable** ya da **secret** olarak, ikisi de okunur): `SITEGROUND_SITE_URL` (yayın adresi; verilirse yükleme sonrası ana sayfa,
`assets/` dosyaları ve `/video-editor` rotası HTTP ile doğrulanır), `SITEGROUND_BASE_PATH` (uygulama alt klasörde
yayınlanıyorsa URL **yolu**, örn. `/veditor/`; site kökündeyse hiç eklemeyin, tam adres yazılırsa yalnızca yol kısmı
kullanılır), `SITEGROUND_FTP_SECURE` (`true` = açık FTPS, varsayılan; `false` = düz FTP; `implicit` = örtük FTPS),
`SITEGROUND_VERIFY` (`auto` = varsayılan: yanlış/eksik dosya işi kırmızı yapar, SiteGround bot korumasının 202 ara sayfası yalnızca
uyarır; `strict` = her hata kırmızı; `warn` = yalnızca uyar; `off` = kontrol yok). İş elle de başlatılabilir (Actions → CI → Run workflow).

### Elle: `npm run deploy`

```bash
cp .env.deploy.example .env.deploy   # değerleri doldurun (.env.deploy git'e girmez)
npm run deploy:dry                   # derler, nelerin yükleneceğini/silineceğini gösterir, değişiklik yapmaz
npm run deploy                       # derler ve yükler
```

Betik `dist/` içeriğini yükler (önce varlıklar, en son `index.html`; böylece ziyaretçi eksik varlığa işaret eden bir
sayfa görmez), `assets/` altında artık kullanılmayan eski paketleri siler (`--no-prune` ile kapatılır), geçici ağ
hatalarında yeniden dener ve `SITEGROUND_SITE_URL` verilmişse yayını HTTP üzerinden doğrular. Derlemeyle birlikte
gelen `public/.htaccess` SPA yönlendirmesini (`/video-editor` → `index.html`), önbellek başlıklarını ve MIME
türlerini ayarlar; hedef klasör bu uygulamaya ayrılmış olmalıdır.

## Sınırlamalar

- Dışa aktarma gerçek zamanlıdır (MediaRecorder); arka plandaki sekmelerde kare üretimi durur.
- MP4 çıktısı yalnızca tarayıcı `MediaRecorder` ile `video/mp4` destekliyorsa listelenir (Chrome 126+ birçok platformda destekler).
- Tarayıcı, seçilen bir dosyanın bilgisayardaki tam yolunu sayfaya vermez. Bu yüzden `.veditor` dosyası medyanın kendisini taşır; `.json` dosyası ise medyayı kitaplıkta ve tarayıcı deposunda ad ve boyutla arar, bulamadığını sorar.
- Hız değiştirme (yavaş/hızlı çekim) bu sürümde yoktur.

## Teşekkür: dünya görünümü

Dünya dokuları: [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0; three.js
örneklerinden alınıp küçültülerek WebP'ye çevrildi). Ülke sınırları: [Natural Earth](https://www.naturalearthdata.com/)
(kamu malı; world-atlas). Radyo dizini: [radio-browser.info](https://www.radio-browser.info/).

## Teşekkür: FilmCraft

Renk düzenleme ve eğriler, ses efektleri, üç noktalı düzenleme, otomatik kayıt, scope'lar, ses yüksekliği ölçümü, işaretçiler, ripple düzenleme ve altyazı içe/dışa
aktarma, [FilmCraft](https://github.com/storytold/filmcraft)'tan (ArtCraft ekibi; MIT veya Apache-2.0
lisanslı, Rust ile yazılmış açık kaynak profesyonel video editörü) örnek alınarak eklendi. Renk
düzenleme shader'ı FilmCraft'ın `crates/render/src/effects.rs` içindeki Lumetri hesaplarından,
hazır renk görünümleri `crates/render/src/lumetri_presets.rs` değerlerinden uyarlanmıştır
(Copyright (c) 2026 ArtCraft Team and the FilmCraft contributors, MIT License – lisans metni: [`licenses/filmcraft-MIT.txt`](licenses/filmcraft-MIT.txt)).

## Lisans

MIT
