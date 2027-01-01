import {createHmac, randomBytes} from 'node:crypto';
import bundled from '../public/members.json' with {type: 'json'};
import {drawCard} from './draw.js';
import {assetUrl, siteBase, styleOf, templateOf} from './email.js';
import {parseBirthday, slug} from './names.js';
import {STYLES, checkContent, isEmail, parsePhoto} from './sends.js';
import {getStore, hasRedis} from './store.js';

// members.json chỉ còn lời chúc mẫu và người có sẵn. Người thêm từ trang admin nằm trong kho chung (lib/store.js).
export const config = bundled;

const seeds = Object.fromEntries(bundled.members.map(m => [m.id, m]));

const makeToken = () => randomBytes(12).toString('base64url');
const ensureToken = m => m.token || (m.id
  ? createHmac('sha256', process.env.ADMIN_PASSWORD || process.env.CRON_SECRET || 'itus-card-v1')
      .update(m.id).digest('base64url').slice(0, 16)
  : '');

const toPerson = m => ({
  ...m, token: ensureToken(m), photo: m.photo ?? '', style: styleOf(m), email: m.email ?? '', birthday: m.birthday ?? '',
});

// Người đã xóa để lại {deleted: true}: id không bị dùng lại nên link cũ không mở nhầm thiệp của người khác
const everyone = async store => ({...seeds, ...await store.all('people')});

export async function listPeople(store = getStore()) {
  return Object.values(await everyone(store)).filter(m => !m.deleted).map(toPerson);
}

const seedOnlyStore = {all: async () => ({}), get: async () => null};
const readStore = store => store ?? (process.env.VERCEL && !hasRedis() ? seedOnlyStore : getStore());

export async function getPerson(id, store) {
  const db = readStore(store);
  const found = await db.get('people', id) ?? (Object.hasOwn(seeds, id) ? seeds[id] : null);
  return found && !found.deleted ? toPerson(found) : null;
}

export async function getPersonByToken(token, store) {
  if (!token || typeof token !== 'string') return null;
  const db = readStore(store);
  const found = Object.values(await everyone(db)).find(m => !m.deleted && ensureToken(m) === token);
  return found ? toPerson(found) : null;
}

// Phần ai mở thiệp cũng thấy, không có email và ngày sinh
export function publicPerson(p) {
  const {id, token, name, shortName, polaroidCaption, candles, accent, style, wall, wish, from, isPhoto} = p;
  return {id, token, name, shortName, polaroidCaption, candles, accent, style, wall, wish, from, isPhoto, avatarPath: p.photo ? assetUrl(p, 'avatar') : ''};
}

function checkPerson({name, email, birthday, style}) {
  if (!name || name.length > 40) return 'Tên cần từ 1 đến 40 ký tự.';
  if (email && !isEmail(email)) return `Email "${email}" chưa đúng.`;
  if (birthday && !parseBirthday(birthday)) return `Ngày sinh "${birthday}" chưa đúng, cần dạng ngày/tháng như 25/12.`;
  return Object.hasOwn(STYLES, style) ? '' : 'Chưa chọn loại ĐKLCH hoặc CDCH.';
}

const update = (old, {name, email, birthday, style}) => ({
  candles: 7,
  accent: '#0874a8',
  ...old,
  token: old.token || (old.id ? ensureToken(old) : makeToken()),
  name,
  shortName: name,
  polaroidCaption: name,
  email,
  birthday: parseBirthday(birthday),
  style,
});

function freeId(name, taken) {
  const base = slug(name) || 'nguoi';
  let id = base;
  for (let n = 2; Object.hasOwn(taken, id); n++) id = base + n;
  return id;
}

// Ảnh mới, hoặc đổi tên người đã có ảnh (tên nằm trong GIF) thì vẽ lại. Trả về phần cần ghi thêm vào người đó
async function redraw(store, person, old, photo, draw) {
  if (!photo && !(person.photo && old.name !== person.name)) return {};
  const avatar = photo ? undefined : (await store.get('images', person.id))?.avatar ?? await seedAvatar(person);
  const {isPhoto, ...images} = await draw({name: person.name, photo, avatar});
  await store.set('images', {[person.id]: images});
  return {photo: 'store', isPhoto, v: Date.now()};
}

async function seedAvatar(person) {
  const res = await fetch(siteBase(config) + assetUrl(person, 'avatar'), {signal: AbortSignal.timeout(10000)});
  if (!res.ok) throw new Error(`Không tải được ảnh cũ (${res.status})`);
  return Buffer.from(await res.arrayBuffer()).toString('base64');
}

// id rỗng là thêm người mới. Trả về {error} hoặc {id, ok}
export async function savePerson({id, name, email, birthday, style, photo}, {store = getStore(), draw = drawCard} = {}) {
  const input = {name: name.trim(), email: email.trim(), birthday: birthday.trim(), style};
  const error = checkPerson(input);
  if (error) return {error};
  const image = photo ? parsePhoto(photo) : null;
  if (photo && !image) return {error: 'Ảnh không dùng được. Thử ảnh JPG hoặc PNG khác.'};

  const all = await everyone(store);
  const old = id ? all[id] : {};
  if (!old || old.deleted) return {error: 'Người này vừa bị xóa khỏi danh sách.'};
  const twin = input.email && Object.values(all).find(m => !m.deleted && m.id !== id && m.email?.toLowerCase() === input.email.toLowerCase());
  if (twin) return {error: `Email này đang là của ${twin.name}.`};

  let person = update(old, input);
  if (!id) {
    // Giữ chỗ id trước, phòng hai người cùng thêm một tên
    do {
      person.id = freeId(input.name, all);
      all[person.id] = person;
    } while (!await store.add('people', person.id, person));
  }
  try {
    person = {...person, ...await redraw(store, person, old, image?.bytes.toString('base64'), draw)};
  } catch (e) {
    console.error(e);
    if (!id) await store.del('people', person.id);
    return {error: 'Chưa vẽ được ảnh nên chưa lưu. Thử lại hoặc đổi ảnh khác.'};
  }
  await store.set('people', {[person.id]: person});
  return {id: person.id, ok: `Đã lưu ${input.name}.`};
}

// Dán từ Excel hoặc Google Sheets: Tên, Email, Ngày sinh, Loại. Trùng email thì cập nhật người cũ
export async function importPeople(text, {store = getStore(), draw = drawCard} = {}) {
  const rows = text.split(/\r?\n/).map(line => line.split('\t').map(cell => cell.trim())).filter(cells => cells.some(Boolean));
  if (rows.length && !rows[0].some(cell => cell.includes('@'))) rows.shift(); // dòng tiêu đề
  if (!rows.length) return {error: 'Chưa có dòng nào. Bôi đen các ô trong Excel hoặc Google Sheets rồi dán vào đây.'};

  const all = await everyone(store), changed = {}, seen = new Set(), old = {};
  let added = 0;
  for (const [i, [name = '', email = '', birthday = '', type = '']] of rows.entries()) {
    const style = {dklch: 'fancy', cdch: 'simple'}[slug(type)];
    const input = {name, email, birthday, style};
    const error = !email ? 'thiếu email.' : !birthday ? 'thiếu ngày sinh.' : seen.has(email.toLowerCase()) ? `email ${email} bị trùng với dòng trên.` : checkPerson(input);
    if (error) return {error: `Dòng ${i + 1} (${name || 'chưa có tên'}): ${error} Chưa lưu dòng nào.`};
    seen.add(email.toLowerCase());
    const found = Object.values(all).find(m => !m.deleted && m.email?.toLowerCase() === email.toLowerCase());
    if (!found) added++;
    const id = found?.id ?? freeId(name, all);
    old[id] = found ?? {};
    all[id] = changed[id] = {...update(found ?? {}, input), id};
  }
  try {
    // shortcut: đổi tên hàng chục người đã có ảnh trong một lần dán có thể quá 60 giây, khi đó chia nhỏ ra
    await Promise.all(Object.values(changed).map(async p => Object.assign(p, await redraw(store, p, old[p.id], '', draw))));
  } catch (e) {
    console.error(e);
    return {error: 'Chưa vẽ lại được ảnh cho người đổi tên nên chưa lưu. Thử lại nhé.'};
  }
  const updates = {};
  for (const p of Object.values(changed)) {
    if (old[p.id].id) updates[p.id] = p;
    else while (!await store.add('people', p.id, p)) all[p.id = freeId(p.name, all)] = p;
  }
  if (Object.keys(updates).length) await store.set('people', updates);
  return {ok: `Đã thêm ${added} người, cập nhật ${rows.length - added} người.`};
}

export async function removePerson(id, store = getStore()) {
  await store.set('people', {[id]: {id, deleted: true}});
  await store.del('images', id);
  return {ok: 'Đã xóa khỏi danh sách.'};
}

export async function loadTemplates(store = getStore()) {
  const saved = await store.all('templates');
  return Object.fromEntries(Object.keys(STYLES).map(style => [style, saved[style] ?? templateOf(config)]));
}

export async function saveTemplate(style, template, store = getStore()) {
  const error = !Object.hasOwn(STYLES, style) ? 'Loại thư không hợp lệ.' : checkContent(template);
  if (error) return {error};
  await store.set('templates', {[style]: template});
  return {ok: `Đã lưu mẫu thư ${STYLES[style]}.`};
}
