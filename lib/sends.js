import {checkTokens} from './email.js';

export const STYLES = {fancy: 'ĐKLCH', simple: 'CDCH'};

// "YYYY-MM-DD" theo giờ Việt Nam
export const todayVN = (now = new Date()) => now.toLocaleDateString('sv-SE', {timeZone: 'Asia/Ho_Chi_Minh'});

const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);

const MAX_PHOTO = 3 * 1024 * 1024; // Vercel chỉ nhận tối đa 4,5 MB mỗi lần gửi lên, base64 làm nặng thêm 1/3

export function parsePhoto(url) {
  const [, type, data] = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+=*)$/.exec(url) ?? [];
  if (!type) return null;
  const bytes = Buffer.from(data, 'base64');
  const magic = type === 'png' ? '\x89PNG' : '\xff\xd8\xff';
  return bytes.length <= MAX_PHOTO && bytes.toString('latin1', 0, magic.length) === magic ? {type, bytes} : null;
}

export const isEmail = s => /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(s);

const LIMITS = {subject: ['Tiêu đề', 200], greeting: ['Lời chào', 200], body: ['Nội dung', 5000], sender: ['Chữ ký', 500]};

export function checkContent(content) {
  for (const [key, [label, max]] of Object.entries(LIMITS)) {
    if (!content[key].trim()) return `${label} đang để trống.`;
    if (content[key].length > max) return `${label} dài quá ${max} ký tự.`;
  }
  return checkTokens(content);
}

export function checkSend({memberId, email, style, date}, members, today, now) {
  if (!members.some(m => m.id === memberId)) return 'Chưa chọn người nhận.';
  if (!isEmail(email)) return 'Email chưa đúng.';
  if (!Object.hasOwn(STYLES, style)) return 'Kiểu thiệp không hợp lệ.';
  if (now) return '';
  if (!isDate(date)) return 'Chưa chọn ngày gửi.';
  if (date <= today) return 'Ngày hẹn phải từ ngày mai trở đi. Muốn gửi hôm nay thì bấm Gửi ngay.';
  return '';
}

// Còn thiếu gì thì chưa gửi được
export const missing = person => !person.email ? 'chưa có email' : person.style === 'fancy' && !person.photo ? 'chưa có ảnh' : '';

// Ngày sinh nhật kế tiếp của một tháng: tháng này hoặc sau thì năm nay, tháng đã qua thì năm sau
export function birthdayDate(mmdd, today) {
  const year = Number(today.slice(0, 4)) + (mmdd.slice(0, 2) < today.slice(5, 7) ? 1 : 0);
  const leap = new Date(Date.UTC(year, 1, 29)).getUTCDate() === 29;
  return `${year}-${mmdd === '02-29' && !leap ? '02-28' : mmdd}`;
}

export const sentInMonth = (sends, id, date) => sends.find(s => s.memberId === id && s.date.slice(0, 7) === date.slice(0, 7));

export function planMonth(people, sends, month, today) {
  const ready = [], skipped = [];
  for (const person of people.filter(p => p.birthday.startsWith(month))) {
    const date = birthdayDate(person.birthday, today);
    const reason = sentInMonth(sends, person.id, date) ? 'đã có thư' : missing(person)
      || (date === today ? 'sinh nhật hôm nay, bấm Gửi ngay' : date < today ? 'đã qua ngày' : '');
    if (reason) skipped.push(`${person.name} (${reason})`);
    else ready.push({person, date});
  }
  return {ready, skipped};
}

// claim là thao tác nguyên tử: cron và nút Gửi ngay có chạy cùng lúc cũng chỉ gửi một thư.
// Gửi xong mà ghi trạng thái lỗi thì claim vẫn còn, nên thư không bị gửi lại.
export async function sendOne(store, id, send) {
  if (!await store.claim(id)) return 'skipped';
  const rec = await store.find(id);
  if (!rec || rec.status === 'sent') {
    await store.release(id);
    return 'skipped';
  }
  await store.put({...rec, status: 'sending', error: ''});
  try {
    await send(rec);
  } catch (e) {
    await store.put({...rec, status: 'error', error: String(e?.message || e).slice(0, 300)});
    await store.release(id);
    return 'error';
  }
  await store.put({...rec, status: 'sent', error: '', sentAt: new Date().toISOString()});
  return 'sent';
}

// date <= today để ngày nào cron bị lỡ thì hôm sau gửi bù
export async function sendDue(store, send, today) {
  const count = {sent: 0, error: 0, skipped: 0};
  for (const rec of await store.list()) {
    if (rec.status === 'scheduled' && rec.date <= today) count[await sendOne(store, rec.id, send)]++;
  }
  return count;
}
