import {spawn} from 'node:child_process';
import path from 'node:path';
import config from '../public/members.json' with {type: 'json'};
import {siteBase} from './email.js';

// {name, photo} hoặc {name, avatar} (base64) -> {avatar, gif, isPhoto}. Trên Vercel là hàm Python api/draw.py, trên máy thì gọi Python.
export async function drawCard(input) {
  const body = JSON.stringify(input);
  if (!process.env.VERCEL) return JSON.parse(await runPython(body));
  const res = await fetch(`${siteBase(config)}/api/draw`, {
    method: 'POST',
    headers: {Authorization: 'Basic ' + Buffer.from(`draw:${process.env.ADMIN_PASSWORD ?? ''}`).toString('base64')},
    body,
    signal: AbortSignal.timeout(50000),
  });
  if (!res.ok) throw new Error(`Vẽ ảnh lỗi ${res.status}`);
  return res.json();
}

const runPython = body => new Promise((resolve, reject) => {
  const child = spawn('python', [path.join(/*turbopackIgnore: true*/ process.cwd(), 'api', 'draw.py')], {
    env: {...process.env, PYTHONIOENCODING: 'utf-8'}, timeout: 60000,
  });
  let out = '', err = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { err += d; });
  child.on('error', reject);
  child.on('close', code => code === 0 ? resolve(out) : reject(new Error(err || `python: ${code}`)));
  child.stdin.end(body);
});
