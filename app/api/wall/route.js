import {wallPhotos} from '../../../lib/drive.js';
import {loadConfig} from '../../../lib/people.js';

// ?id=<người> trả danh sách ảnh; thêm &file=<ảnh> trả chính ảnh đó.
// Ảnh đi vòng qua đây vì link thumbnail của Drive chỉ sống vài giờ.
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const member = loadConfig().members.find(m => m.id === params.get('id'));
  if (!member) return new Response('Not found', {status: 404});
  let photos;
  try {
    photos = await wallPhotos(member.name);
  } catch (e) {
    console.error(e);
    return Response.json({photos: []}, {status: 502});
  }
  const file = params.get('file');
  if (!file) {
    return Response.json({photos: photos.map(p => `/api/wall?file=${encodeURIComponent(p.id)}&id=${encodeURIComponent(member.id)}`)});
  }
  const photo = photos.find(p => p.id === file);
  if (!photo) return new Response('Not found', {status: 404});
  const res = await fetch(photo.thumbnailLink.replace(/=s\d+$/, '=w800'), {cache: 'no-store', signal: AbortSignal.timeout(15000)});
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !type.startsWith('image/')) return new Response('Bad gateway', {status: 502});
  return new Response(res.body, {headers: {'Content-Type': type, 'Cache-Control': 'public, max-age=86400, s-maxage=604800'}});
}
