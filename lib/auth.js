import {createHash, timingSafeEqual} from 'node:crypto';

const sha = s => createHash('sha256').update(s).digest();

export function sameSecret(given, expected) {
  return Boolean(expected) && timingSafeEqual(sha(String(given ?? '')), sha(expected));
}

// HTTP Basic: tên đăng nhập gõ gì cũng được, chỉ xét mật khẩu
export function isAdmin(authorization) {
  // npm run dev chỉ mở cho chính máy này (-H 127.0.0.1) nên không hỏi mật khẩu
  if (process.env.NODE_ENV === 'development') return true;
  const [scheme, value = ''] = String(authorization ?? '').split(' ');
  if (scheme.toLowerCase() !== 'basic') return false;
  const pair = Buffer.from(value, 'base64').toString('utf8');
  return sameSecret(pair.slice(pair.indexOf(':') + 1), process.env.ADMIN_PASSWORD);
}
