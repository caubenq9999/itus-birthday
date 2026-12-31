import fs from 'node:fs';
import path from 'node:path';

// Redis (Upstash qua Vercel Marketplace): hash "sends" giữ lịch, hash "claims" chống gửi trùng
function redisStore(url, token) {
  const cmd = async (...args) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: {Authorization: `Bearer ${token}`},
      body: JSON.stringify(args),
      cache: 'no-store',
    });
    const json = await res.json();
    if (!res.ok || json.error) throw new Error(`Redis: ${json.error || res.status}`);
    return json.result;
  };
  return {
    list: async () => (await cmd('HVALS', 'sends')).map(s => JSON.parse(s)),
    get: async id => JSON.parse(await cmd('HGET', 'sends', id)),
    put: rec => cmd('HSET', 'sends', rec.id, JSON.stringify(rec)),
    remove: async id => { await cmd('HDEL', 'sends', id); await cmd('HDEL', 'claims', id); },
    claim: async id => (await cmd('HSETNX', 'claims', id, '1')) === 1,
    release: id => cmd('HDEL', 'claims', id),
  };
}

// Chỉ để chạy thử trên máy
export function fileStore(file) {
  const read = () => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {sends: {}, claims: {}};
  const change = fn => {
    const db = read();
    const result = fn(db);
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, JSON.stringify(db, null, 2));
    return result;
  };
  return {
    list: async () => Object.values(read().sends),
    get: async id => read().sends[id] ?? null,
    put: async rec => change(db => { db.sends[rec.id] = rec; }),
    remove: async id => change(db => { delete db.sends[id]; delete db.claims[id]; }),
    claim: async id => change(db => !db.claims[id] && (db.claims[id] = true)),
    release: async id => change(db => { delete db.claims[id]; }),
  };
}

export const hasRedis = () => Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);

export function getStore() {
  if (hasRedis()) return redisStore(process.env.KV_REST_API_URL, process.env.KV_REST_API_TOKEN);
  if (process.env.VERCEL) throw new Error('Chưa nối Upstash Redis vào project Vercel, xem README.');
  return fileStore(path.join(/*turbopackIgnore: true*/ process.cwd(), '.data', 'sends.json'));
}
