import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {isAdmin, sameSecret} from '../lib/auth.js';
import {wallPhotos} from '../lib/drive.js';
import {buildEmail, checkTokens, fillTemplate} from '../lib/email.js';
import {parseBirthday} from '../lib/names.js';
import {importPeople, removePerson, savePerson} from '../lib/people.js';
import {birthdayDate, checkContent, checkSend, parsePhoto, planMonth, sendDue, sendOne, todayVN} from '../lib/sends.js';
import {fileStore} from '../lib/store.js';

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
  assert.equal((await store.get('mai')).status, 'scheduled');
});

test('gửi lỗi thì ghi lại và gửi lại được', async () => {
  const store = tmpStore();
  await store.put(rec('a', '2026-01-01'));
  assert.equal(await sendOne(store, 'a', async () => { throw new Error('SMTP hỏng'); }), 'error');
  assert.equal((await store.get('a')).error, 'SMTP hỏng');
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
  const fancy = buildEmail(config, {id: 'a', name: 'An <b>', photo: 'a.png', v: 7}, 'fancy', {content}).html;
  assert.equal(fancy.split('email-polaroid.gif?v=7').length, 2);
  assert.ok(fancy.indexOf('Sinh nhật 25/12<br>vui vẻ') < fancy.indexOf('email-polaroid'));
  assert.doesNotMatch(fancy, /An <b>|\{\{/);
  const simple = buildEmail(config, {id: 'a', name: 'An'}, 'simple', {content: fillTemplate(template, {name: 'An', birthday: ''})}).html;
  assert.match(simple, /href="https:\/\/x\.vn\/index\.html\?id=a&amp;style=simple"/);
  assert.match(simple, /email-cdch\.gif/);
  assert.doesNotMatch(simple, /polaroid/);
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

test('thêm, sửa, nhập, xóa người; lỗi thì trả lại như cũ; không lộ email', async () => {
  const home = process.cwd(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'itus-'));
  fs.mkdirSync(path.join(dir, 'public'));
  fs.writeFileSync(path.join(dir, 'public', 'members.json'), JSON.stringify({members: [{id: 'minhanh', name: 'Minh Anh', photo: 'cu.png'}]}));
  process.chdir(dir);
  const pub = () => fs.readFileSync('public/members.json', 'utf8');
  const members = () => JSON.parse(pub()).members;
  const extra = () => JSON.parse(fs.readFileSync('.data/people.json', 'utf8'));
  const done = async () => {};
  const fail = async () => { throw new Error('thử lỗi, không sao'); };
  const person = {id: '', name: 'Minh Ánh', email: 'anh@x.vn', birthday: '25/12/2004', style: 'fancy', photo: png};
  try {
    assert.equal((await savePerson(person, done)).id, 'minhanh2');
    assert.equal(members()[0].photo, 'cu.png');
    assert.deepEqual(extra().minhanh2, {email: 'anh@x.vn', birthday: '12-25'});
    assert.doesNotMatch(pub(), /anh@x\.vn|12-25/);
    await savePerson({...person, id: 'minhanh', name: 'Đào', email: 'dao@x.vn', photo: ''}, done);
    assert.deepEqual([members()[0].name, members()[0].photo], ['Đào', 'cu.png']);

    const before = [pub(), extra(), fs.readdirSync('photos').length];
    assert.ok((await savePerson({...person, name: 'Lỗi'}, fail)).error);
    assert.ok((await importPeople('A\ta@x.vn\t1/2\tCDCH\nB\tb@x.vn\t31/2\tCDCH', done)).error.startsWith('Dòng 2'));
    assert.ok((await importPeople('A\ta@x.vn\t1/2\tCDCH\nB\tA@x.vn\t1/3\tCDCH', done)).error.startsWith('Dòng 2'));
    assert.deepEqual([pub(), extra(), fs.readdirSync('photos').length], before);

    const pasted = 'Họ tên\tEmail\tNgày sinh\tLoại\r\nMinh Ánh Mới\tANH@x.vn\t26/12\tcdch\r\nBình\tb@x.vn\t2004-01-05\tĐKLCH\r\n';
    assert.equal((await importPeople(pasted, done)).ok, 'Đã thêm 1 người, cập nhật 1 người.');
    assert.deepEqual(members().map(m => [m.id, m.name, m.style]), [['minhanh', 'Đào', 'fancy'], ['minhanh2', 'Minh Ánh Mới', 'simple'], ['binh', 'Bình', 'fancy']]);
    await removePerson('binh', done);
    assert.equal(members().length, 2);
    assert.equal(extra().binh, undefined);
  } finally {
    process.chdir(home);
  }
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
