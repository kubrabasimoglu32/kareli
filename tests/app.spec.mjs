import { test, expect } from '@playwright/test';

const NOW = new Date('2026-12-24T12:00:00+03:00');
const errors = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) errors.push(m.text()); });
  await page.clock.setFixedTime(NOW);
  await page.route('https://geocoding-api.open-meteo.com/**', (r) => r.fulfill({ json: { results: [{ name: 'İstanbul', latitude: 41, longitude: 29 }] } }));
  await page.route('https://api.open-meteo.com/**', (r) => r.fulfill({ json: { current: { temperature_2m: 9.4, weather_code: 2 }, daily: { temperature_2m_max: [11.2], temperature_2m_min: [5.6] } } }));
});
test.afterEach(() => { expect(errors).toEqual([]); });

const login = async (page, name = 'ayse', pass = 'deneme1') => { await page.goto('/'); await page.fill('#login-name', name); await page.fill('#login-pass', pass); await page.click('.login-card button'); };
const ask = async (page, text) => { await page.fill('#prompt', text); await page.press('#prompt', 'Enter'); };
const add = async (page, text) => { await ask(page, text); await page.click('#yes'); await expect(page.locator('.pending')).toHaveCount(0); };
const box = (page, title) => page.locator('.box', { has: page.locator('h3', { hasText: title }) });
const drag = async (page, loc, dx, dy) => { const b = await loc.boundingBox(); const x = b.x + Math.min(40, b.width / 2), y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(250); };

test('demo akışı: Z1–Z7', async ({ page }) => {
  await login(page);
  await expect(page.locator('#canvas')).toBeVisible();
  await expect(page.locator('.box')).toHaveCount(0); // Z2

  await ask(page, 'Final sınavıma geri sayım koy, 15 Ocak 2027 saat 09:00'); // Z3
  await expect(page.locator('#confirm')).toContainText('Saklayayım mı?'); // Z4
  await expect(page.locator('.pending')).toHaveCount(1); await expect(page.locator('#prompt')).toHaveAttribute('placeholder', /Evet, hayır/);
  await page.click('#yes');
  await add(page, 'Bugünkü yapılacaklarım: rapor yaz, kitap oku');
  await add(page, 'Not al: hocaya proje konusunu sor');
  await ask(page, 'Tokyo saati'); await page.click('#no'); // Hayır
  await expect(page.locator('.box')).toHaveCount(3);

  const final = box(page, 'Final sınavı'); // Z5
  const a = await final.boundingBox();
  await drag(page, final.locator('.head'), 200, 300);
  const b = await final.boundingBox();
  expect(b.x - a.x).toBeGreaterThan(150); expect(b.y - a.y).toBeGreaterThan(250);
  const grip = await final.locator('.grip').boundingBox();
  await page.mouse.move(grip.x + 13, grip.y + 13); await page.mouse.down(); await page.mouse.move(grip.x + 213, grip.y + 113, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(250);
  const c = await final.boundingBox();
  expect(c.width).toBeGreaterThan(b.width + 100); expect(c.height).toBeGreaterThan(b.height + 50);

  await add(page, 'geri sayıma ilerleme çubuğu ekle'); // Z6
  await expect(final.locator('.track')).toBeVisible();
  await box(page, 'Not').getByRole('button', { name: 'Bu kutuyu sil' }).click();
  await expect(page.locator('.box')).toHaveCount(2);
  await page.getByRole('checkbox').first().check();

  const before = await final.boundingBox(); // Z7
  await page.reload();
  await expect(page.locator('.box')).toHaveCount(2);
  expect(await final.boundingBox()).toEqual(before);
  await expect(page.getByRole('checkbox').first()).toBeChecked();

  await page.click('#logout'); // Z1
  await login(page, 'mehmet'); await expect(page.locator('#app')).toBeVisible(); await expect(page.locator('.box')).toHaveCount(0);
  await page.click('#logout'); await login(page, 'ayse', 'yanlis'); await expect(page.locator('#login-error')).toContainText('eşleşmiyor');
  await login(page); await expect(page.locator('.box')).toHaveCount(2);
});

test('önizleme konuşarak değişir, evet/hayır yazılabilir, silme geri alınır', async ({ page }) => {
  await login(page);
  await ask(page, 'Final sınavıma geri sayım koy');
  await page.locator('.pending input').fill('2027-01-15T09:00'); await page.locator('.pending form button').click();
  await ask(page, 'kırmızı yap'); await expect(page.locator('.pending')).toHaveAttribute('data-color', 'red');
  await ask(page, 'evet'); await expect(page.locator('.pending')).toHaveCount(0); await expect(page.locator('.count')).toBeVisible();
  await ask(page, 'geri sayımı sil'); await expect(page.locator('#confirm')).toContainText('Sileyim mi?'); await ask(page, 'hayır'); await expect(page.locator('.box')).toHaveCount(1);
  await ask(page, 'geri sayımı sil'); await page.click('#yes'); await expect(page.locator('.box')).toHaveCount(0);
  await page.getByRole('button', { name: 'Geri al' }).click(); await expect(page.locator('.box')).toHaveCount(1);
  await ask(page, 'geri sayımı sağa taşı'); await expect(page.locator('.box')).toHaveCSS('--x', '3');
});

const withKey = async (page) => { await login(page); await page.click('#engine'); await page.fill('#key', 'test-anahtari'); await page.click('#settings button[type=submit]'); };
const GEMINI = 'https://generativelanguage.googleapis.com/**';
const answer = (o) => ({ json: { candidates: [{ content: { parts: [{ text: typeof o === 'string' ? o : JSON.stringify(o) }] } }] } });
test('Gemini yolu ve Z9: hatalar sayfayı çökertmez', async ({ page }) => {
  await withKey(page);
  await expect(page.locator('#engine')).toContainText('Yapay zekâ açık');
  let mode;
  await page.route(GEMINI, (r) => mode === 'net' ? r.abort() : typeof mode === 'number' ? r.fulfill({ status: mode, body: '{}' }) : r.fulfill(answer(mode)));
  for (const [m, text] of [[429, 'sınırına ulaşıldı'], [500, 'yanıt veremiyor'], [403, 'anahtarı kabul edilmedi'], ['net', 'bağlanılamadı'], ['{bozuk', 'geçerli bir kutu'], [{ action: 'create', message: '', widget: { type: 'html', text: '<img onerror=alert(1)>' } }, 'geçerli bir kutu']]) {
    mode = m; await ask(page, 'bana bir şey yap'); await expect(page.locator('#toast')).toContainText(text); await expect(page.locator('.box')).toHaveCount(0);
  }
  mode = { action: 'create', message: 'Hazır.', widget: { type: 'note', title: 'XSS', text: '<img src=x onerror=alert(1)>' } };
  await ask(page, 'not'); await page.click('#yes');
  await expect(page.locator('.note')).toHaveText('<img src=x onerror=alert(1)>'); await expect(page.locator('.box img')).toHaveCount(0);
});
test('zaman aşımı mesajı', async ({ page }) => {
  await page.clock.install({ time: NOW });
  await withKey(page);
  await page.route(GEMINI, () => {});
  await ask(page, 'not'); await expect(page.locator('#send')).toHaveText('Durdur');
  await page.clock.fastForward(31_000);
  await expect(page.locator('#toast')).toContainText('zamanında yanıt vermedi');
});
test('bozuk kayıt sayfayı çökertmez', async ({ page }) => {
  await login(page); await add(page, 'Not al: sağlam');
  await page.evaluate(() => { const k = 'kareli:canvas:ayse'; const v = JSON.parse(localStorage[k]); localStorage[k] = JSON.stringify([...v, { type: 'x' }, null, 5]); });
  await page.reload();
  await expect(page.locator('.box')).toHaveCount(1); await expect(page.locator('#toast')).toContainText('3 kayıtlı kutu');
});

test('ekran görüntüsü: boş ve dolu tuval', async ({ page }) => {
  await login(page);
  await expect(page.locator('#app')).toBeVisible(); await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot('bos-tuval.png');
  if (process.env.DOCS) await page.screenshot({ path: 'docs/bos-tuval.png' });
  await ask(page, 'Final sınavıma geri sayım koy, 15 Ocak 2027 saat 09:00');
  if (process.env.DOCS) await page.screenshot({ path: 'docs/onizleme.png' });
  await page.click('#yes');
  for (const t of ['Bugünkü yapılacaklarım: rapor yaz, YZM301 testlerini bitir, kitap oku', 'İstanbul hava durumu yeşil', 'Vizem 45, finalden kaç almalıyım? kırmızı', 'Çalışma saatlerimin sütun grafiği mor: Pzt 3, Sal 5, Çar 2, Per 4', '50 dakika çalışma 10 dakika mola pomodoro sarı', 'geri sayıma ilerleme çubuğu ekle']) await add(page, t);
  await page.getByRole('checkbox').first().check();
  await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
  await expect(page.locator('#toast')).toBeHidden({ timeout: 12000 });
  await expect(page).toHaveScreenshot('dolu-tuval.png');
  if (process.env.DOCS) await page.screenshot({ path: 'docs/dolu-tuval.png' });
});
test('telefon: yatay taşma yok', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 740 });
  await login(page); await add(page, 'Vizem 45, finalden kaç almalıyım?'); await add(page, 'yılbaşına geri sayım');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(380);
  const send = await page.locator('#send').boundingBox(); expect(send.x + send.width).toBeLessThanOrEqual(380);
  if (process.env.DOCS) await page.screenshot({ path: '/tmp/tel.png' });
});
test('çift tıklama isteği durdurmaz', async ({ page }) => {
  await withKey(page);
  await page.route(GEMINI, async (r) => { await new Promise((ok) => setTimeout(ok, 600)); await r.fulfill(answer({ action: 'create', message: '', widget: { type: 'note', text: 'a' } })); });
  await page.fill('#prompt', 'not'); await page.dblclick('#send');
  await expect(page.locator('#confirm')).toContainText('Saklayayım mı?');
});
