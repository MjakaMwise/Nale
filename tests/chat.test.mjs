// The chat page in a real browser, with the rules of database.rules.json
import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { database, serve, visitor, sleep, NOW } from './helpers.mjs';

let db, site, browser;
before(async () => { db = await database('demo-chat'); site = await serve(db); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await site?.close(); });
beforeEach(async () => { await db.useRules(); await db.owner('DELETE', '/'); });
afterEach(async () => { for (const context of browser.contexts()) await context.close(); });

async function open(options) {
  const page = await visitor(browser, options);
  await page.goto(site.url);
  return page;
}
async function askToJoin(page, name) {
  await page.fill('#nameInput', name);
  await page.click('#joinBtn');
}
async function joinAs(name, options) {
  const page = await open(options);
  await askToJoin(page, name);
  await page.waitForSelector('#join', { state: 'hidden' });
  return page;
}
async function write(page, text) {
  await page.fill('#msgInput', text);
  await page.click('#sendBtn');
}
let count = 0;
const seed = (name, message, timestamp = Date.now()) =>
  db.owner('PUT', '/chats/-Nseed' + String(count++).padStart(14, '0'), { name, message, timestamp });

const texts = page => page.locator('#messages .bubble').allInnerTexts();
const names = page => page.locator('#userList .title').allInnerTexts();
// Waits until the page shows this, so that a test does not depend on the speed of the computer
async function shows(what, read, wanted) {
  let seen;
  for (let i = 0; i < 50; i++) {
    seen = await read();
    try { assert.deepEqual(seen, wanted); return; } catch { await sleep(100); }
  }
  assert.deepEqual(seen, wanted, what);
}

test('Names and messages are shown as text, never as code', async () => {
  const code = '<img src=x onerror="window.hacked=true">';
  await seed(code, code);
  await seed('<b>Bold</b>', '<script>window.hacked=true</script>');
  const page = await joinAs('Tom & Jerry');
  await shows('messages', () => texts(page), [code, '<script>window.hacked=true</script>']);
  await shows('people', async () => (await names(page)).sort(), ['<b>Bold</b>', code]);
  await page.click('#userList li:has-text("Bold")');
  await write(page, code);
  await sleep(300);
  assert.equal(await page.locator('#messages :is(img, b, script), #userList :is(img, b, script), .chat-head :is(img, b, script)').count(), 0);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  assert.equal(await page.innerText('#meName'), 'Tom & Jerry');
});

test('Join with the Enter key, and hear why a name does not work', async () => {
  const page = await open();
  assert.equal(await page.isDisabled('#joinBtn'), true);
  await page.fill('#nameInput', '   ');
  assert.equal(await page.isDisabled('#joinBtn'), true);
  await askToJoin(page, 'a<b>');
  assert.match(await page.innerText('#joinError'), /signs/);
  await page.fill('#nameInput', '  Wanjiru \u200B  K ');
  await page.press('#nameInput', 'Enter');
  await page.waitForSelector('#join', { state: 'hidden' });
  assert.equal(await page.innerText('#meName'), 'Wanjiru K');
  await page.reload();
  await shows('still joined', () => page.innerText('#meName'), 'Wanjiru K');
  assert.equal(await page.isVisible('#join'), false);
});

test('Two people talk: every message once, own messages on the other side', async () => {
  const amina = await joinAs('Amina'), brian = await joinAs('Brian');
  await write(amina, 'Habari?');
  await shows('Brian sees it', () => texts(brian), ['Habari?']);
  await brian.fill('#msgInput', 'Nzuri!');
  await brian.press('#msgInput', 'Enter');
  for (const page of [amina, brian]) await shows('both messages', () => texts(page), ['Habari?', 'Nzuri!']);
  await amina.reload();
  await sleep(1500);
  assert.deepEqual(await texts(amina), ['Habari?', 'Nzuri!']);
  assert.deepEqual(await amina.locator('.msg.right .bubble').allInnerTexts(), ['Habari?']);
  assert.deepEqual(await brian.locator('.msg.right .bubble').allInnerTexts(), ['Nzuri!']);
  assert.deepEqual(await names(amina), ['Brian', 'Amina']);
});

test('Read the messages of one person, and go back to all', async () => {
  const now = Date.now();
  await seed('Otieno', 'One', now - 3000);
  await seed('Wanjiru', 'Two', now - 2000);
  await seed('Otieno', 'Three', now - 1000);
  const page = await joinAs('Amina');
  await shows('all', () => texts(page), ['One', 'Two', 'Three']);
  await page.click('#userList li:has-text("Otieno")');
  assert.deepEqual(await texts(page), ['One', 'Three']);
  assert.equal(await page.innerText('#peerName'), 'Otieno');
  await seed('Wanjiru', 'Four');
  await sleep(500);
  assert.deepEqual(await texts(page), ['One', 'Three']);
  await page.click('#allBtn');
  assert.deepEqual(await texts(page), ['One', 'Two', 'Three', 'Four']);
  await page.click('#userList li:has-text("Otieno")');
  await page.click('#userList li:has-text("Otieno")');
  assert.equal((await texts(page)).length, 4);
  await page.click('#userList li:has-text("Wanjiru")');
  await write(page, 'Five');
  await shows('the own message', async () => (await texts(page)).at(-1), 'Five');
  assert.equal((await texts(page)).length, 5);
});

test('Search the list of people', async () => {
  await seed('Otieno', 'One');
  await seed('Wanjiru', 'Two');
  const page = await joinAs('Amina');
  await shows('all', async () => (await names(page)).sort(), ['Otieno', 'Wanjiru']);
  await page.fill('#searchUsers', 'WAN');
  assert.deepEqual(await names(page), ['Wanjiru']);
  await page.fill('#searchUsers', 'xyz');
  assert.deepEqual(await names(page), []);
  assert.equal((await texts(page)).length, 2);
  await page.fill('#searchUsers', '');
  assert.equal((await names(page)).length, 2);
});

test('A name that is in use cannot be taken', async () => {
  const amina = await joinAs('Amina');
  const other = await open();
  await askToJoin(other, 'aMINA');
  await other.waitForSelector('#joinError:not([hidden])');
  assert.equal(await other.isVisible('#join'), true);
  await askToJoin(other, 'Brian');
  await other.waitForSelector('#join', { state: 'hidden' });

  // Free again after leaving
  await amina.click('#logoutBtn');
  await amina.waitForSelector('#join', { state: 'visible' });
  const third = await joinAs('Amina');
  await write(third, 'A new Amina');
  await shows('the message', () => texts(third), ['A new Amina']);
});

test('A name is free after 3 minutes away, and the first holder is told', async () => {
  const first = await joinAs('Amina');
  await write(first, 'Before');
  await shows('the message', () => texts(first), ['Before']);
  await db.owner('PUT', '/chatNames/amina/seen', Date.now() - 181_000);
  const second = await joinAs('Amina');
  await write(first, 'After');
  await first.waitForSelector('#joinError:not([hidden])');
  assert.equal(await first.inputValue('#msgInput'), 'After');
  assert.deepEqual(await texts(second), ['Before']);
});

test('Messages of another day show the date', async () => {
  await seed('Otieno', 'Old', Date.UTC(2025, 5, 8, 9));
  await seed('Otieno', 'New');
  const page = await joinAs('Amina');
  await shows('days', () => page.locator('#messages .day').allInnerTexts(), ['Sun, 8 Jun 2025', 'Today']);
  await seed('Wanjiru', 'Older', Date.UTC(2025, 5, 7, 9));
  await shows('people', () => page.locator('#userList .sub').allInnerTexts().then(list => list.at(-1)), 'Sat, 7 Jun 2025');
});

test('A message that could not be sent is not shown as sent', async () => {
  const page = await joinAs('Amina');
  await shows('ready', () => page.innerText('#liveChip'), 'LIVE');
  await db.closeAll();
  await write(page, 'Important');
  await page.waitForSelector('#notice:not([hidden])');
  await shows('text is back', () => page.inputValue('#msgInput'), 'Important');
  assert.deepEqual(await texts(page), []);
});

test('A closed chat says so', async () => {
  await db.closeAll();
  const page = await open();
  await askToJoin(page, 'Amina');
  await page.waitForSelector('#joinError:not([hidden])');
  assert.match(await page.innerText('#joinError'), /closed/);
});

test('Offline is shown, and the messages go out when the internet is back', async () => {
  const page = await joinAs('Amina');
  await shows('online', () => page.innerText('#liveChip'), 'LIVE');
  await page.evaluate(() => db.goOffline());
  await shows('offline', () => page.innerText('#liveChip'), 'OFFLINE');
  const typed = ['From the matatu', 'Still no network', 'Almost there'];
  for (const text of typed) await write(page, text);
  await shows('waiting', () => page.locator('#messages time').allInnerTexts(), typed.map(() => 'Sending…'));
  await page.evaluate(() => db.goOnline());
  await shows('sent', async () => (await page.locator('#messages time').allInnerTexts()).every(time => /^\d\d:\d\d$/.test(time)), true);
  const reader = await joinAs('Brian');
  await shows('all arrived in order', () => texts(reader), typed);
});

test('A message is there once when the connection breaks before the answer', async () => {
  const page = await visitor(browser);
  let breakIt = false;
  await page.context().routeWebSocket(/\.ws\?/, socket => {
    const server = socket.connectToServer();
    let broken = false;
    socket.onMessage(data => {
      server.send(data);
      if (!breakIt || !String(data).includes('Only once')) return;
      breakIt = false;
      broken = true;                 // the server gets the message, the page never hears of it
      setTimeout(() => { socket.close(); server.close(); }, 1000);
    });
    server.onMessage(data => { if (!broken) socket.send(data); });
  });
  await page.goto(site.url);
  await askToJoin(page, 'Amina');
  await page.waitForSelector('#join', { state: 'hidden' });
  breakIt = true;
  await write(page, 'Only once');
  await shows('it was sent', () => page.locator('#messages time').allInnerTexts().then(all => all.map(time => /^\d\d:\d\d$/.test(time))), [true]);
  assert.equal(breakIt, false);
  assert.deepEqual(await texts(page), ['Only once']);
  assert.equal(await page.isVisible('#notice'), false);
  assert.equal(await page.inputValue('#msgInput'), '');
});

test('The theme is remembered', async () => {
  const page = await joinAs('Amina');
  await page.click('#themeBtn');
  await page.reload();
  assert.equal(await page.evaluate(() => document.body.classList.contains('theme-light')), true);
});

for (const [width, height] of [[390, 844], [320, 568]]) {
  test(`On a phone (${width} wide) everything is in reach`, async () => {
    const now = Date.now();
    for (let i = 0; i < 20; i++) await seed('Otieno Kamau W.', 'https://example.org/' + 'a'.repeat(100), now - 1000);
    await seed('Wanjiru', 'Two', now);
    const page = await joinAs('Amina', { viewport: { width, height }, isMobile: true, hasTouch: true });
    const inside = async selector => {
      const box = await page.locator(selector).boundingBox();
      assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height, `${selector} is on the screen`);
    };
    await shows('messages', async () => (await texts(page)).length, 21);
    for (const selector of ['#msgInput', '#sendBtn', '#peopleBtn', '#liveChip', '.msg >> nth=-1']) await inside(selector);
    assert.ok((await page.locator('#messages').boundingBox()).width > width * 0.85);
    assert.equal(await page.isVisible('#userList'), false);
    await page.click('#peopleBtn');
    for (const selector of ['#userList', '#searchUsers', '#themeBtn', '#logoutBtn', '#chatBtn']) await inside(selector);
    assert.equal(await page.isVisible('#messages'), false);
    await page.click('#userList li:has-text("Wanjiru")');
    await shows('one person', () => texts(page), ['Two']);
    await inside('#allBtn');
    await page.click('#allBtn');
    await page.click('#peopleBtn');
    await page.click('#chatBtn');
    await inside('#msgInput');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  });
}
