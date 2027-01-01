import {getPersonByToken} from '../../../lib/people.js';
import {getStore} from '../../../lib/store.js';

const TYPES = {avatar: 'image/png', gif: 'image/gif'};

// Link có ?v= đổi theo mỗi lần vẽ lại nên cho nhớ lâu, đỡ tốn lượt đọc kho
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const kind = params.get('kind');
  if (!Object.hasOwn(TYPES, kind)) return new Response('Not found', {status: 404});
  const person = await getPersonByToken(params.get('c') ?? '');
  if (!person || person.photo !== 'store') return new Response('Not found', {status: 404});
  const data = (await getStore().get('images', person.id))?.[kind];
  if (!data) return new Response('Not found', {status: 404});
  return new Response(Buffer.from(data, 'base64'), {headers: {
    'Content-Type': TYPES[kind], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=86400, s-maxage=604800',
  }});
}
