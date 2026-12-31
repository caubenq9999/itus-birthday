import {execFile} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {promisify} from 'node:util';
import bundled from '../public/members.json' with {type: 'json'};
import {styleOf, templateOf} from './email.js';
import {parseBirthday, showBirthday, slug} from './names.js';
import {STYLES, checkContent, isEmail, parsePhoto} from './sends.js';

// Sửa danh sách cần ghi file và chạy Python nên chỉ làm được khi chạy npm run dev
export const canEditPeople = () => process.env.NODE_ENV === 'development';

const at = (...parts) => path.join(/*turbopackIgnore: true*/ process.cwd(), ...parts);
// members.json nằm trên web công khai; email và ngày sinh để riêng ở .data, không đưa lên web hay GitHub
const publicFile = () => at('public', 'members.json');
const privateFile = () => at('.data', 'people.json');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const readPrivate = () => fs.existsSync(privateFile()) ? read(privateFile()) : {};

export const loadConfig = () => canEditPeople() ? read(publicFile()) : bundled;

export function listPeople() {
  const extra = readPrivate();
  return read(publicFile()).members.map(m => ({
    id: m.id, name: m.name, accent: m.accent, photo: m.photo ?? '', v: m.v, style: styleOf(m),
    email: extra[m.id]?.email ?? '', birthday: extra[m.id]?.birthday ?? '',
  }));
}

export function newId(name, members) {
  const base = slug(name) || 'nguoi';
  let id = base;
  for (let n = 2; members.some(m => m.id === id); n++) id = base + n;
  return id;
}

const buildAssets = id => promisify(execFile)('python', ['build_assets.py', ...(id ? [id] : [])], {
  cwd: at(), timeout: 120000, env: {...process.env, PYTHONIOENCODING: 'utf-8'},
});

// Ghi cả hai file rồi tạo ảnh; hỏng ở đâu thì trả lại như cũ
async function commit(config, extra, build, id = '--data') {
  const before = [publicFile(), privateFile()].map(file => [file, fs.existsSync(file) ? fs.readFileSync(file) : null]);
  try {
    fs.mkdirSync(at('.data'), {recursive: true});
    fs.writeFileSync(publicFile(), JSON.stringify(config, null, 2) + '\n');
    fs.writeFileSync(privateFile(), JSON.stringify(extra, null, 2) + '\n');
    await build(id);
    return '';
  } catch (e) {
    for (const [file, data] of before) data === null ? fs.rmSync(file, {force: true}) : fs.writeFileSync(file, data);
    console.error(e);
    return 'Chưa lưu được. Xem lỗi trong terminal (cần Python và pillow).';
  }
}

function checkPerson({name, email, birthday, style}) {
  if (!name || name.length > 40) return 'Tên cần từ 1 đến 40 ký tự.';
  if (email && !isEmail(email)) return `Email "${email}" chưa đúng.`;
  if (birthday && !parseBirthday(birthday)) return `Ngày sinh "${birthday}" chưa đúng, cần dạng ngày/tháng như 25/12.`;
  return Object.hasOwn(STYLES, style) ? '' : 'Chưa chọn loại ĐKLCH hoặc CDCH.';
}

const newMember = (name, members) => ({id: newId(name, members), candles: 7, accent: '#0874a8', dateLabel: 'HAPPY BIRTHDAY'});

function setPerson(member, extra, {name, email, birthday, style}) {
  if (member.name !== name) Object.assign(member, {name, shortName: name, polaroidCaption: name, v: Date.now()});
  member.style = style;
  extra[member.id] = {email, birthday: parseBirthday(birthday)};
}

// id rỗng là thêm người mới. Trả về {error} hoặc {id, ok}
export async function savePerson({id, name, email, birthday, style, photo}, build = buildAssets) {
  const input = {name: name.trim(), email: email.trim(), birthday: birthday.trim(), style};
  const error = checkPerson(input);
  if (error) return {error};
  const image = photo ? parsePhoto(photo) : null;
  if (photo && !image) return {error: 'Ảnh không dùng được. Thử ảnh JPG hoặc PNG khác.'};

  const config = read(publicFile()), extra = readPrivate();
  let member = config.members.find(m => m.id === id);
  if (id && !member) return {error: 'Không còn người này trong danh sách.'};
  if (!member) config.members.push(member = newMember(input.name, config.members));
  setPerson(member, extra, input);

  // Tên file có thời gian nên không ghi đè ảnh cũ
  const file = image && `photos/${member.id}-${Date.now()}.${image.type === 'png' ? 'png' : 'jpg'}`;
  if (file) {
    fs.mkdirSync(at('photos'), {recursive: true});
    fs.writeFileSync(at(file), image.bytes);
    Object.assign(member, {photo: file, v: Date.now()});
  }
  const failed = await commit(config, extra, build, member.id);
  if (failed) {
    if (file) fs.rmSync(at(file), {force: true});
    return {error: failed};
  }
  return {id: member.id, ok: `Đã lưu ${input.name}.`};
}

// Dán từ Excel hoặc Google Sheets: Tên, Email, Ngày sinh, Loại. Trùng email thì cập nhật người cũ
export async function importPeople(text, build = buildAssets) {
  const rows = text.split(/\r?\n/).map(line => line.split('\t').map(cell => cell.trim())).filter(cells => cells.some(Boolean));
  if (rows.length && !rows[0].some(cell => cell.includes('@'))) rows.shift(); // dòng tiêu đề
  if (!rows.length) return {error: 'Chưa có dòng nào. Bôi đen các ô trong Excel hoặc Google Sheets rồi dán vào đây.'};

  const config = read(publicFile()), extra = readPrivate();
  const seen = new Set();
  let added = 0;
  for (const [i, [name = '', email = '', birthday = '', type = '']] of rows.entries()) {
    const style = {dklch: 'fancy', cdch: 'simple'}[slug(type)];
    const input = {name, email, birthday, style};
    const error = !email ? 'thiếu email.' : !birthday ? 'thiếu ngày sinh.' : seen.has(email.toLowerCase()) ? `email ${email} bị trùng với dòng trên.` : checkPerson(input);
    if (error) return {error: `Dòng ${i + 1} (${name || 'chưa có tên'}): ${error} Chưa lưu dòng nào.`};
    seen.add(email.toLowerCase());
    let member = config.members.find(m => extra[m.id]?.email.toLowerCase() === email.toLowerCase());
    if (!member) {
      config.members.push(member = newMember(name, config.members));
      added++;
    }
    setPerson(member, extra, input);
  }
  // Có thể có người ĐKLCH đổi tên nên vẽ lại tất cả
  const failed = await commit(config, extra, () => build(...(added === rows.length ? ['--data'] : [])));
  return failed ? {error: failed} : {ok: `Đã thêm ${added} người, cập nhật ${rows.length - added} người.`};
}

export async function removePerson(id, build = buildAssets) {
  const config = read(publicFile()), extra = readPrivate();
  config.members = config.members.filter(m => m.id !== id);
  delete extra[id];
  const failed = await commit(config, extra, build);
  return failed ? {error: failed} : {ok: 'Đã xóa khỏi danh sách.'};
}

export const loadTemplates = () => {
  const config = loadConfig();
  return Object.fromEntries(Object.keys(STYLES).map(style => [style, templateOf(config, style)]));
};

export function saveTemplate(style, template) {
  const error = !Object.hasOwn(STYLES, style) ? 'Loại thư không hợp lệ.' : checkContent(template);
  if (error) return {error};
  const config = read(publicFile());
  config.templates = {...config.templates, [style]: template};
  fs.writeFileSync(publicFile(), JSON.stringify(config, null, 2) + '\n');
  return {ok: `Đã lưu mẫu thư ${STYLES[style]}.`};
}
