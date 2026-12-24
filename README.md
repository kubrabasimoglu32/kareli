# Kareli

Konuştukça dolan, kişiye özel AI-native tuval. Kullanıcı boş bir kareli sayfayla başlar, ne istediğini yazar ya da söyler, yapay zekâ bunu bir kutuya çevirir ve sorar: **"Saklayayım mı?"**

- **Canlı link:** https://kareli-puce.vercel.app
- **Demo videosu:** BURAYA_YOUTUBE_LINKI
- **Hazırlayan:** AD SOYAD, ÖĞRENCİ NO (YZM301 bonus ödevi)

| Boş tuval | Dolu tuval |
|---|---|
| ![Boş tuval](docs/bos-tuval.png) | ![Dolu tuval](docs/dolu-tuval.png) |

![Önizleme ve onay](docs/onizleme.png)

Ekran görüntüleri otomatik testten alındı; hava durumu değeri örnek veridir.

## Neler yapabiliyor?

Dokuz kutu türü var: not, yapılacaklar, geri sayım, saat, hava durumu, bağlantı, grafik, pomodoro ve **geçme notu** ("Vizem 45, finalden kaç almalıyım?").

| Örnek istek | Sonuç |
|---|---|
| `Final sınavıma geri sayım koy, 15 Ocak 09:00` | Yeni kutu önizlemesi |
| `geri sayıma ilerleme çubuğu ekle` | Var olan kutuyu iyileştirir |
| `geri sayımı büyüt` / `sağa taşı` | Boyut ve konum |
| `notu sil` | Onay sorup siler, geri alınabilir |

| # | Özellik | Nasıl karşılandı? |
|---|---|---|
| Z1 | Giriş | Kullanıcı adı ve parola ile yerel oturum; her kullanıcının tuvali ayrı |
| Z2 | Boş tuval | İlk girişte kutu yok |
| Z3 | Niyetten kutu | Yazılı istek, destekleyen tarayıcılarda sesli istek (Web Speech API) |
| Z4 | Onay | Kesikli çerçeveli önizleme ve "Saklayayım mı?" |
| Z5 | Pin, taşı, boyutlandır | Izgaraya oturan sürükleme; klavyede ok tuşları ve Shift + ok |
| Z6 | Düzenle ve sil | Kalem düğmesi ya da doğrudan yazarak; × ile silme |
| Z7 | Kalıcılık | localStorage |
| Z8 | Canlı yayın | Vercel ya da GitHub Pages |
| Z9 | Hata yönetimi | Kota, anahtar, ağ, zaman aşımı ve bozuk çıktı için ayrı mesaj, tekrar deneme |

## Mimari

```mermaid
flowchart LR
  A[Kullanıcının isteği] --> B{Bağlantı}
  B -->|kendi anahtarı| C[OpenRouter ya da Gemini]
  B -->|Vercel| D[api/intent.js] --> C
  B -->|anahtar yok| E[Yerel kurallar]
  C --> F[JSON karar]
  E --> F
  F --> G{Şema doğrulama}
  G -->|geçersiz| H[Hata mesajı]
  G -->|geçerli| I[Önizleme] --> J{Saklayayım mı?}
  J -->|Evet| K[Tuval ve localStorage]
```

**Decision, not generate:** LLM HTML ya da kod üretmez. `src/schema.js` içindeki katalogdan bir tür seçip parametrelerini doldurur. Çıktı şemaya uymazsa reddedilir. Kutuları `src/widgets.js` çizer ve metni yalnızca `textContent` ile yazar; ayrıca bir Content Security Policy satır içi script'i engeller.

**Yerel kurallar yapay zekâ değildir.** Anahtar yokken sayfanın yine de denenebilmesi için yazılmış basit bir kural motorudur. Hangi yolun kullanıldığı üst çubukta yazar.

**Teknolojiler:** Derleme adımı olmayan HTML, CSS ve JavaScript modülleri; OpenRouter ya da Gemini API; Open-Meteo (anahtarsız hava durumu); Vercel Functions; Node test runner; Playwright.

## Kurulum

Node.js 22 ya da üstü gerekir.

```bash
npm install
npm start        # http://localhost:4173
```

Yerelde yapay zekâ ile çalıştırmak için sunucuyu `OPENROUTER_API_KEY` ya da `GEMINI_API_KEY` ortam değişkeniyle başlat ya da anahtarı uygulamadaki ayar penceresine gir.

### Vercel (önerilen)

1. Repoyu Vercel'de içe aktar. Framework: **Other**. Build ayarı gerekmez.
2. Settings → Environment Variables bölümüne `OPENROUTER_API_KEY` ekle (ya da `GEMINI_API_KEY`; ikisi de varsa OpenRouter kullanılır) ve yeniden yayınla.

Anahtar yalnızca sunucuda durur. Uç nokta istek boyutunu sınırlar ve başka sitelerden gelen tarayıcı isteklerini reddeder; kullanıcı başına hız sınırı yoktur, bu yüzden faturalandırması kapalı bir anahtar kullan.

### GitHub Pages

Settings → Pages → Deploy from a branch → `main` / root. Pages'te sunucu olmadığı için kullanıcı kendi anahtarını arayüzden girer; girmezse yerel kurallar çalışır.

## Maliyet

OpenRouter'da varsayılan model `z-ai/glm-5.3:free`: sorgu başına maliyet **0 $**, günlük istek sınırı var.

Gemini anahtarı kullanılırsa model `gemini-3.1-flash-lite`; ücretsiz katmanı var, ücretli katmanda yaklaşık 2.000 giriş ve 150 çıkış token **tahminiyle** sorgu başına yaklaşık 0,0007 $ eder (1 milyon token: 0,25 $ giriş, 1,50 $ çıkış).

Tuval doldukça giriş artar. `npm run test:ai` gerçek token ortalamasını yazdırır.

## Testler

```bash
npm test                                # şema, yerleşim, hata kodları, golden set
npx playwright install chromium
npm run test:e2e                        # tarayıcı ve ekran görüntüsü testleri
OPENROUTER_API_KEY=... npm run test:ai  # golden set, gerçek yapay zekâ ile
```

- **Determinizm:** `temperature: 0`, sabit model, sabit istem ve şema. OpenRouter'da asıl model meşgulse sıradaki yedek modele geçilir; o durumda çıktı değişebilir.
- **Golden set:** `tests/golden.json`, 10 niyet ve beklenen kutu tanımı.
- **Ekran görüntüsü:** sabit saat ve sabit hava verisiyle Playwright `toHaveScreenshot`. Referans görüntüler Linux içindir; başka sistemde önce `npx playwright test --update-snapshots` çalıştır.

| Test | Sonuç |
|---|---|
| Birim testleri ve golden set (yerel kurallar) | 21/21 |
| Tarayıcı testleri (yapay zekâ yanıtları taklit edilerek) | 8/8 |
| Golden set (gerçek yapay zekâ) | Henüz çalıştırılmadı |

## Sınırlar

- Hesap ve kutular yalnızca aynı tarayıcıda durur, cihazlar arasında eşitlenmez. Yerel giriş kullanıcıları ayırır ama bilgisayara erişen birine karşı gerçek bir güvenlik sağlamaz.
- Yapay zekâ kullanılırken istek ve tuvaldeki kutuların içeriği OpenRouter'a (ve modeli barındıran servise) ya da Google'a gönderilir. Kutulara kişisel bilgi yazma.
- 960 pikselden dar ekranlarda kutular alt alta dizilir; sürükleme ve boyutlandırma geniş ekranda çalışır.

Geliştirme sırasında Claude'dan yardım alındı. Yazı tipleri (Bricolage Grotesque, Instrument Sans) SIL Open Font License ile dağıtılır.
