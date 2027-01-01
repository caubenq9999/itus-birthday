import {getPersonByToken, publicPerson} from '../../../lib/people.js';

// Tấm thiệp lấy tên, ảnh của người nhận ở đây qua token khó đoán (?c=<token>)
export async function GET(request) {
  const token = new URL(request.url).searchParams.get('c') ?? '';
  const person = await getPersonByToken(token);
  return person ? Response.json(publicPerson(person), {headers: {'Cache-Control': 'no-store'}}) : new Response('Not found', {status: 404});
}
