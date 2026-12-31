import {isAdmin} from './lib/auth.js';

export function proxy(request) {
  if (isAdmin(request.headers.get('authorization'))) return;
  const hint = process.env.ADMIN_PASSWORD ? 'Cần đăng nhập.' : 'Chưa đặt ADMIN_PASSWORD, xem README.';
  return new Response(hint, {
    status: 401,
    headers: {'WWW-Authenticate': 'Basic realm="ITUS admin", charset="UTF-8"', 'Content-Type': 'text/plain; charset=utf-8'},
  });
}

export const config = {matcher: '/admin/:path*'};
