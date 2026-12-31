import {sameSecret} from '../../../lib/auth.js';
import {sendCard} from '../../../lib/mailer.js';
import {sendDue, todayVN} from '../../../lib/sends.js';
import {getStore} from '../../../lib/store.js';

export const maxDuration = 60;

export async function GET(request) {
  const {CRON_SECRET} = process.env;
  const auth = request.headers.get('authorization');
  if (!CRON_SECRET || !sameSecret(auth, `Bearer ${CRON_SECRET}`)) return new Response('Unauthorized', {status: 401});
  const count = await sendDue(getStore(), sendCard, todayVN());
  // 500 để lần gửi lỗi hiện đỏ trong log của Vercel
  return Response.json(count, {status: count.error ? 500 : 200});
}
