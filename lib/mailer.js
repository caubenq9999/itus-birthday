import nodemailer from 'nodemailer';
import {buildEmail} from './email.js';
import {config, getPerson} from './people.js';
import {hasRedis} from './store.js';

export async function sendCard(rec) {
  const {GMAIL_USER: user, GMAIL_APP_PASSWORD: pass} = process.env;
  if (!user || !pass) throw new Error('Chưa đặt GMAIL_USER và GMAIL_APP_PASSWORD, xem README.');
  // Không có kho chung thì ảnh và thiệp chỉ nằm trên máy này, người nhận mở ra sẽ hỏng
  if (!hasRedis()) throw new Error('Máy này chưa nối kho chung nên không gửi được. Gửi từ trang admin trên web.');
  const member = await getPerson(rec.memberId);
  if (!member) throw new Error('Người này đã bị xóa khỏi danh sách.');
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
