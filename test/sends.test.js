import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {isAdmin, sameSecret} from '../lib/auth.js';
import {wallPhotos} from '../lib/drive.js';
import {buildEmail, cardPath, checkTokens, fillTemplate, siteBase} from '../lib/email.js';
import {parseBirthday} from '../lib/names.js';
import {config, getPerson, getPersonByToken, importPeople, listPeople, publicPerson, removePerson, savePerson} from '../lib/people.js';
import {birthdayDate, checkContent, checkSend, parsePhoto, planMonth, sendDue, sendOne, todayVN} from '../lib/sends.js';
import {fileStore, hasRedis} from '../lib/store.js';

const tmpStore = () => fileStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'itus-')), 'db.json'));
const rec = (id, date, status = 'scheduled') => ({id, date, status, email: `${id}@x.vn`, error: ''});
const png = 'data:image/png;base64,' + Buffer.from('\x89PNG....', 'latin1').toString('base64');
const template = {subject: 'Mừng {{tên}}', greeting: 'Chào {{ TÊN }},', body: 'Sinh nhật {{ngày sinh}}\nvui vẻ', sender: 'ITUS'};

test('chỉ gửi thư đến hạn, mỗi thư một lần', async () => {
  const store = tmpStore(), sent = [];
  const send = async r => { sent.push(r.id); };
  for (const r of [rec('lo', '2026-01-01'), rec('nay', '2026-01-02'), rec('mai', '2026-01-03'), rec('cu', '2026-01-01', 'sent')]) await store.put(r);
  await Promise.all([sendDue(store, send, '2026-01-02'), sendDue(store, send, '2026-01-02')]);
  await sendDue(store, send, '2026-01-02');
  assert.deepEqual(sent.sort(), ['lo', 'nay']);
  assert.equal((await store.find('mai')).status, 'scheduled');
});

test('gửi lỗi thì ghi lại và gửi lại được', async () => {
  const store = tmpStore();
  await store.put(rec('a', '2026-01-01'));
  assert.equal(await sendOne(store, 'a', async () => { throw new Error('SMTP hỏng'); }), 'error');
  assert.equal((await store.find('a')).error, 'SMTP hỏng');
  assert.equal(await sendOne(store, 'a', async () => {}), 'sent');
  assert.equal(await sendOne(store, 'a', async () => assert.fail('gửi trùng')), 'skipped');
});

test('kiểm tra dữ liệu gửi và ngày', () => {
  const ok = {memberId: 'a', email: 'a@b.vn', style: 'simple', date: '2026-01-03'};
  const check = (x, now) => checkSend({...ok, ...x}, [{id: 'a'}], '2026-01-02', now);
  assert.equal(check({}), '');
  assert.equal(check({date: '2026-01-02'}, true), '');
  for (const bad of [{memberId: 'z'}, {email: 'a@b.vn, c@d.vn'}, {style: 'toString'}, {date: '2026-01-02'}, {date: '2026-02-31'}, {date: ''}]) {
    assert.notEqual(check(bad), '', JSON.stringify(bad));
  }
  assert.equal(todayVN(new Date('2026-01-01T17:00:00Z')), '2026-01-02');
  for (const [text, want] of [['25/12', '12-25'], ['5/6/2004', '06-05'], ['2004-12-25', '12-25'], ['29/2', '02-29'], ['31/2', ''], ['12/25/2004', ''], ['', ''], ['abc', '']]) {
    assert.equal(parseBirthday(text), want, text);
  }
  assert.equal(birthdayDate('12-25', '2026-12-31'), '2026-12-25');
  assert.equal(birthdayDate('01-05', '2026-12-31'), '2027-01-05');
  assert.equal(birthdayDate('02-29', '2026-01-01'), '2026-02-28');
});

test('hẹn cả tháng: bỏ người thiếu thông tin, đã qua, đã có thư', () => {
  const p = (id, birthday, more) => ({id, name: id, email: 'a@b.vn', style: 'simple', photo: '', birthday, ...more});
  const people = [p('ok', '12-20'), p('qua', '12-01'), p('nay', '12-10'), p('coroi', '12-21'), p('thieuanh', '12-22', {style: 'fancy'}), p('thieumail', '12-23', {email: ''}), p('thangkhac', '11-20'), p('chuaco', '')];
  const {ready, skipped} = planMonth(people, [{memberId: 'coroi', date: '2026-12-21'}, {memberId: 'ok', date: '2025-12-20'}], '12', '2026-12-10');
  assert.deepEqual(ready.map(r => [r.person.id, r.date]), [['ok', '2026-12-20']]);
  assert.equal(skipped.length, 5);
});

test('ký hiệu trong mẫu thư', () => {
  const content = fillTemplate({...template, body: template.body + ' {{ảnh}}'}, {name: 'An <b>', birthday: '25/12'});
  assert.deepEqual([content.subject, content.greeting], ['Mừng An <b>', 'Chào An <b>,']);
  const config = {siteUrl: 'https://x.vn/'};
  const fancy = buildEmail(config, {id: 'a', token: 'tok1234567890abc', name: 'An <b>', photo: 'a.png', v: 7}, 'fancy', {content}).html;
  assert.equal(fancy.split('email-polaroid.gif?v=7').length, 2);
  assert.match(fancy, /href="https:\/\/x\.vn\/c\/tok1234567890abc"/);
  assert.ok(fancy.indexOf('Sinh nhật 25/12<br>vui vẻ') < fancy.indexOf('email-polaroid'));
  assert.doesNotMatch(fancy, /An <b>|\{\{/);
  const simple = buildEmail(config, {id: 'a', token: 'tok1234567890abc', name: 'An'}, 'simple', {content: fillTemplate(template, {name: 'An', birthday: ''})}).html;
  assert.match(simple, /href="https:\/\/x\.vn\/c\/tok1234567890abc\?s=1"/);
  assert.match(simple, /email-cdch\.gif/);
  assert.doesNotMatch(simple, /polaroid/);
  assert.equal(cardPath({id: '', token: ''}, 'simple'), '/');
  assert.match(buildEmail(config, {id: '', name: 'X'}, 'fancy', {content}).html, /email-dklch-mau\.gif/);
  assert.equal(checkTokens(template), '');
  assert.equal(checkContent(template), '');
  assert.notEqual(checkTokens({body: '{{tuổi}}'}), '');
  assert.notEqual(checkTokens({subject: '{{ảnh}}'}), '');
  assert.notEqual(checkContent({...template, body: ' '}), '');
});

test('chỉ nhận ảnh PNG, JPEG thật', () => {
  assert.equal(parsePhoto(png).type, 'png');
  for (const bad of ['data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,AAAA', 'https://x.vn/a.png', png + '!']) assert.equal(parsePhoto(bad), null);
});

test('thêm, sửa, nhập, xóa người; vẽ lỗi thì không lưu; không lộ email', async () => {
  const store = tmpStore(), jobs = [];
  const draw = async job => { jobs.push(job); return {avatar: 'QQ==', gif: 'Qg==', isPhoto: false}; };
  const fail = async () => { throw new Error('thử lỗi, không sao'); };
  const person = {id: '', name: 'Minh Ánh', email: 'anh@x.vn', birthday: '25/12/2004', style: 'fancy', photo: png};
  const seedIds = new Set(config.members.map(m => m.id));
  const added = async () => (await listPeople(store)).filter(p => !seedIds.has(p.id));

  assert.equal((await savePerson(person, {store, draw})).id, 'minhanh');
  assert.ok((await savePerson(person, {store, draw})).error); // trùng email
  const twins = await Promise.all([1, 2].map(n => savePerson({...person, email: `sinhdoi${n}@x.vn`, photo: ''}, {store, draw})));
  assert.deepEqual(twins.map(t => t.id).sort(), ['minhanh2', 'minhanh3']);
  const saved = await getPerson('minhanh', store);
  assert.deepEqual([saved.birthday, saved.photo], ['12-25', 'store']);
  assert.match(saved.token, /^[A-Za-z0-9_-]{16}$/);
  assert.notEqual(saved.token, 'minhanh');
  assert.equal((await getPersonByToken(saved.token, store)).id, 'minhanh');
  assert.equal(await getPersonByToken('minhanh', store), null);
  assert.equal(await getPersonByToken('xuanhuy', store), null);
  assert.equal(await getPersonByToken('', store), null);
  assert.equal((await getPersonByToken('xh7p9k2m4v8q1n5r', store)).id, 'xuanhuy');
  assert.doesNotMatch(JSON.stringify(publicPerson(saved)), /anh@x\.vn|12-25/);
  assert.equal(publicPerson(saved).style, 'fancy');
  assert.match(publicPerson(saved).avatarPath, new RegExp(`^/api/image\\?c=${saved.token}&kind=avatar&v=\\d+$`));

  jobs.length = 0;
  await savePerson({...person, id: 'minhanh', name: 'Đào', photo: ''}, {store, draw});
  assert.deepEqual(jobs, [{name: 'Đào', photo: undefined, avatar: 'QQ=='}]); // đổi tên thì vẽ lại từ người đã có
  await savePerson({...person, id: 'minhanh', name: 'Đào', birthday: '1/1', photo: ''}, {store, draw});
  assert.equal(jobs.length, 1);
  assert.equal((await getPerson('minhanh', store)).token, saved.token); // sửa thông tin vẫn giữ nguyên token

  const before = await listPeople(store);
  assert.ok((await savePerson({...person, name: 'Lỗi', email: 'loi@x.vn'}, {store, draw: fail})).error);
  assert.ok((await importPeople('A\ta@x.vn\t1/2\tCDCH\nB\tb@x.vn\t31/2\tCDCH', {store, draw})).error.startsWith('Dòng 2'));
  assert.ok((await importPeople('A\ta@x.vn\t1/2\tCDCH\nB\tA@x.vn\t1/3\tCDCH', {store, draw})).error.startsWith('Dòng 2'));
  assert.deepEqual(await listPeople(store), before);

  const pasted = 'Họ tên\tEmail\tNgày sinh\tLoại\r\nĐào Mới\tANH@x.vn\t26/12\tcdch\r\nBình\tb@x.vn\t2004-01-05\tĐKLCH\r\n';
  assert.equal((await importPeople(pasted, {store, draw})).ok, 'Đã thêm 1 người, cập nhật 1 người.');
  assert.deepEqual((await added()).map(p => [p.id, p.name, p.style]).sort(), [
    ['binh', 'Bình', 'fancy'], ['minhanh', 'Đào Mới', 'simple'], ['minhanh2', 'Minh Ánh', 'fancy'], ['minhanh3', 'Minh Ánh', 'fancy']]);

  const binhToken = (await getPerson('binh', store)).token;
  await removePerson('binh', store);
  await removePerson('xuanhuy', store);
  assert.equal(await getPerson('binh', store), null);
  assert.equal(await getPerson('xuanhuy', store), null);
  assert.equal(await getPersonByToken(binhToken, store), null);
  assert.equal(await getPersonByToken('xh7p9k2m4v8q1n5r', store), null);
  assert.equal((await savePerson({...person, name: 'Bình', email: 'b2@x.vn', photo: ''}, {store, draw})).id, 'binh2'); // không dùng lại id cũ
  assert.ok((await savePerson({...person, id: 'binh'}, {store, draw})).error);
});

test('hai người cùng gửi cho một người thì chỉ một thư vào được', async () => {
  const store = tmpStore();
  const results = await Promise.all([1, 2].map(() => store.addSend(rec('an-2026-12', '2026-12-31'))));
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal((await store.list()).length, 1);
});

test('ảnh Drive: thư mục trùng tên thì dùng riêng, không thì dùng chung', async t => {
  const image = id => ({id, name: id, mimeType: 'image/jpeg', thumbnailLink: 'https://x/' + id});
  const files = {
    goc123: [image('chung'), {id: 'f1', name: 'minh anh', mimeType: 'application/vnd.google-apps.folder'}, {id: 'f2', name: 'Bình', mimeType: 'application/vnd.google-apps.folder'}, {id: 'doc', name: 'x', mimeType: 'text/plain'}],
    f1: [image('rieng')], f2: [],
  };
  t.mock.method(globalThis, 'fetch', async url => Response.json({files: files[/'([^']+)' in/.exec(new URL(url).searchParams.get('q'))[1]]}));
  Object.assign(process.env, {DRIVE_API_KEY: 'k', DRIVE_FOLDER: 'https://drive.google.com/drive/folders/goc123?usp=sharing'});
  const ids = async name => (await wallPhotos(name)).map(p => p.id);
  assert.deepEqual(await ids('Minh Ánh'), ['rieng']);
  assert.deepEqual(await ids('Bình'), ['chung']);
  assert.deepEqual(await ids('Người khác'), ['chung']);
});

test('không có mật khẩu thì luôn khóa', () => {
  const basic = p => 'Basic ' + Buffer.from('admin:' + p).toString('base64');
  delete process.env.ADMIN_PASSWORD;
  assert.equal(isAdmin(basic('')), false);
  process.env.ADMIN_PASSWORD = 'mật:khẩu';
  assert.equal(isAdmin(basic('mật:khẩu')), true);
  assert.equal(isAdmin(basic('sai')), false);
  assert.equal(sameSecret('', undefined), false);
  process.env.NODE_ENV = 'production';
  assert.equal(isAdmin(null), false);
  process.env.NODE_ENV = 'development';
  assert.equal(isAdmin(null), true);
});

test('nhận diện biến môi trường Redis (KV, UPSTASH, tiền tố tùy chỉnh)', () => {
  const keys = [
    'KV_REST_API_URL', 'KV_REST_API_TOKEN',
    'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN',
    'MY_KV_REST_API_URL', 'MY_KV_REST_API_TOKEN',
  ];
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const clear = () => keys.forEach(k => delete process.env[k]);
  try {
    clear();
    assert.equal(hasRedis(), false);

    process.env.KV_REST_API_URL = 'https://kv.example';
    process.env.KV_REST_API_TOKEN = 'tok';
    assert.equal(hasRedis(), true);

    clear();
    process.env.UPSTASH_REDIS_REST_URL = 'https://upstash.example';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'tok';
    assert.equal(hasRedis(), true);

    clear();
    process.env.MY_KV_REST_API_URL = 'https://custom.example';
    process.env.MY_KV_REST_API_TOKEN = 'tok';
    assert.equal(hasRedis(), true);
  } finally {
    clear();
    for (const [k, v] of Object.entries(saved)) {
      if (v !== undefined) process.env[k] = v;
    }
  }
});

test('bản ghi cũ chưa có token vẫn tạo được token ổn định và từ chối slug', async () => {
  const store = tmpStore();
  await store.set('people', {legacy: {id: 'legacy', name: 'Người Cũ', style: 'simple'}});
  const first = await getPerson('legacy', store);
  const second = await getPerson('legacy', store);
  assert.match(first.token, /^[A-Za-z0-9_-]{16}$/);
  assert.equal(first.token, second.token);
  assert.notEqual(first.token, 'legacy');
  assert.equal((await getPersonByToken(first.token, store)).id, 'legacy');
  assert.equal(await getPersonByToken('legacy', store), null);
});

test('siteBase ưu tiên SITE_URL, rồi VERCEL_PROJECT_PRODUCTION_URL, cuối cùng config.siteUrl', () => {
  const keys = ['SITE_URL', 'VERCEL_PROJECT_PRODUCTION_URL'];
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const clear = () => keys.forEach(k => delete process.env[k]);
  try {
    clear();
    assert.equal(siteBase({siteUrl: 'https://a.vn/'}), 'https://a.vn');

    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'itus-birthday.vercel.app';
    assert.equal(siteBase({siteUrl: 'https://a.vn/'}), 'https://itus-birthday.vercel.app');

    process.env.SITE_URL = 'https://custom.vn/';
    assert.equal(siteBase({siteUrl: 'https://a.vn/'}), 'https://custom.vn');
  } finally {
    clear();
    for (const [k, v] of Object.entries(saved)) {
      if (v !== undefined) process.env[k] = v;
    }
  }
});

test('3 thành viên CDCH có token riêng, không lưu email/ngày sinh, và đọc được trên Vercel khi chưa nối Redis', async () => {
  const ids = ['sampidieu', 'nguyenvanlebao', 'nguyengiakhanh'];
  const keys = ['VERCEL', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'];
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const clear = () => keys.forEach(k => delete process.env[k]);
  try {
    clear();
    process.env.VERCEL = '1';
    for (const id of ids) {
      const m = config.members.find(x => x.id === id);
      assert.ok(m, `thiếu ${id}`);
      assert.match(m.token, /^[A-Za-z0-9_-]{16}$/);
      assert.equal(m.style, 'simple');
      assert.equal(m.email, undefined);
      assert.equal(m.birthday, undefined);
      assert.equal((await getPersonByToken(m.token)).id, id);
      assert.equal(await getPersonByToken(id), null);
    }
  } finally {
    clear();
    for (const [k, v] of Object.entries(saved)) {
      if (v !== undefined) process.env[k] = v;
    }
  }
});
