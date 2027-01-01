import fs from 'node:fs';
import path from 'node:path';

// Mỗi loại dữ liệu là một bảng "tên bảng -> khóa -> giá trị", sửa từng khóa nên nhiều người làm cùng lúc không đè nhau.
// Bảng: people, images, templates, sends (lịch gửi), claims (chống gửi trùng)
function redisTables(url, token) {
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
    all: async table => {
      const flat = await cmd('HGETALL', table) ?? [];
      return Object.fromEntries(Array.from({length: flat.length / 2}, (_, i) => [flat[2 * i], JSON.parse(flat[2 * i + 1])]));
    },
    get: async (table, key) => JSON.parse(await cmd('HGET', table, key)),
    set: (table, entries) => cmd('HSET', table, ...Object.entries(entries).flatMap(([key, value]) => [key, JSON.stringify(value)])),
    add: async (table, key, value) => (await cmd('HSETNX', table, key, JSON.stringify(value))) === 1,
    del: (table, key) => cmd('HDEL', table, key),
  };
}

// Chỉ để chạy thử trên máy
function fileTables(file) {
  const read = () => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const change = fn => {
    const db = read();
    const result = fn(db);
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, JSON.stringify(db));
    return result;
  };
  return {
    all: async table => read()[table] ?? {},
    get: async (table, key) => read()[table]?.[key] ?? null,
    set: async (table, entries) => change(db => { db[table] = {...db[table], ...entries}; }),
    add: async (table, key, value) => change(db => {
      if (Object.hasOwn(db[table] ?? {}, key)) return false;
      db[table] = {...db[table], [key]: value};
      return true;
    }),
    del: async (table, key) => change(db => { delete db[table]?.[key]; }),
  };
}

const withSends = db => ({
  ...db,
  list: async () => Object.values(await db.all('sends')),
  find: id => db.get('sends', id),
  put: rec => db.set('sends', {[rec.id]: rec}),
  addSend: rec => db.add('sends', rec.id, rec),
  remove: async id => { await db.del('sends', id); await db.del('claims', id); },
  claim: id => db.add('claims', id, 1),
  release: id => db.del('claims', id),
});

export const fileStore = file => withSends(fileTables(file));

function redisEnv() {
  const candidates = [
    ['KV_REST_API_URL', 'KV_REST_API_TOKEN'],
    ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'],
  ];
  for (const key of Object.keys(process.env)) {
    if (key.endsWith('_REST_API_URL')) candidates.push([key, key.slice(0, -3) + 'TOKEN']);
    else if (key.endsWith('_REDIS_REST_URL')) candidates.push([key, key.slice(0, -3) + 'TOKEN']);
  }
  for (const [urlKey, tokenKey] of candidates) {
    const url = process.env[urlKey];
    const token = process.env[tokenKey];
    if (url && token) return {url, token};
  }
  return null;
}

export const hasRedis = () => Boolean(redisEnv());

export function getStore() {
  const env = redisEnv();
  if (env) return withSends(redisTables(env.url, env.token));
  if (process.env.VERCEL) throw new Error('Chưa nối Upstash Redis vào project Vercel, xem README.');
  return fileStore(path.join(/*turbopackIgnore: true*/ process.cwd(), '.data', 'db.json'));
}
