import nodemailer from 'nodemailer';
import {buildEmail} from './email.js';
import {loadConfig} from './people.js';

export async function sendCard(rec) {
  const {GMAIL_USER: user, GMAIL_APP_PASSWORD: pass} = process.env;
  if (!user || !pass) throw new Error('Chưa đặt GMAIL_USER và GMAIL_APP_PASSWORD, xem README.');
  const config = loadConfig();
  const member = config.members.find(m => m.id === rec.memberId);
  if (!member) throw new Error(`Không còn "${rec.memberId}" trong members.json.`);
  await checkOnline(config, member);
  await nodemailer
    .createTransport({
      service: 'gmail',
      auth: {user, pass: pass.replace(/\s/g, '')},
      connectionTimeout: 10000,
      socketTimeout: 20000,
    })
    .sendMail({
      from: {name: 'ITUS', address: user},
      to: rec.email,
      ...buildEmail(config, member, rec.style, {content: rec.content}),
    });
}

// Ảnh và link trong thư nằm trên web: người mới thêm hay vừa đổi ảnh mà chưa deploy thì thư sẽ hỏng hoặc sai người
export async function checkOnline(config, member) {
  const res = await fetch(`${config.siteUrl.replace(/\/+$/, '')}/members.json`, {cache: 'no-store', signal: AbortSignal.timeout(10000)});
  if (!res.ok) throw new Error(`Không đọc được danh sách trên web (lỗi ${res.status}).`);
  const online = (await res.json()).members.find(m => m.id === member.id);
  if (JSON.stringify(online) !== JSON.stringify(member)) {
    throw new Error(`Thiệp của ${member.name} trên web chưa có hoặc còn cũ. Đưa bản mới lên Vercel rồi gửi lại.`);
  }
}
