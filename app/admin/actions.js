'use server';

import {randomUUID} from 'node:crypto';
import {revalidatePath} from 'next/cache';
import {headers} from 'next/headers';
import {isAdmin} from '../../lib/auth.js';
import {fillTemplate} from '../../lib/email.js';
import {sendCard} from '../../lib/mailer.js';
import {showBirthday} from '../../lib/names.js';
import {importPeople, listPeople, loadTemplates, removePerson, savePerson, saveTemplate} from '../../lib/people.js';
import {checkSend, missing, planMonth, sendDue, sendOne, sentInMonth, todayVN} from '../../lib/sends.js';
import {getStore} from '../../lib/store.js';

async function requireAdmin() {
  if (!isAdmin((await headers()).get('authorization'))) throw new Error('Unauthorized');
}

const text = (form, key) => String(form.get(key) ?? '').replaceAll('\r\n', '\n');

// id theo người và tháng: hai người cùng bấm một lúc thì chỉ một thư vào được
function newSend(templates, person, date, id = `${person.id}-${date.slice(0, 7)}`) {
  const content = fillTemplate(templates[person.style], {name: person.name, birthday: showBirthday(person.birthday)});
  return {id, memberId: person.id, email: person.email, style: person.style, date, content, status: 'scheduled', error: ''};
}

export async function createSend(_prev, form) {
  await requireAdmin();
  const now = form.get('mode') === 'now';
  const today = todayVN();
  const people = await listPeople();
  const person = people.find(p => p.id === form.get('memberId'));
  if (!person) return {error: 'Chưa chọn người nhận.'};
  const lack = missing(person);
  if (lack) return {error: `${person.name} ${lack}.`};
  const again = form.get('again') === '1'; // người bấm đã thấy là có thư rồi và vẫn muốn gửi thêm
  const rec = newSend(await loadTemplates(), person, now ? today : text(form, 'date'), again ? randomUUID() : undefined);
  const error = checkSend(rec, people, today, now);
  if (error) return {error};

  const store = getStore();
  if (!again && (sentInMonth(await store.list(), person.id, rec.date) || !await store.addSend(rec))) {
    revalidatePath('/admin');
    return {error: `${person.name} vừa có thư trong tháng đó, có thể người khác đã gửi. Xem lại danh sách thư bên dưới.`};
  }
  if (again) await store.put(rec);
  const result = now ? await sendOne(store, rec.id, sendCard) : '';
  revalidatePath('/admin');
  if (result === 'error') return {error: `Chưa gửi được: ${(await store.find(rec.id)).error}`};
  return {ok: now ? `Đã gửi tới ${person.email}.` : `Đã hẹn gửi tới ${person.email}.`};
}

export async function scheduleMonth(month) {
  await requireAdmin();
  const store = getStore();
  const {ready, skipped} = planMonth(await listPeople(), await store.list(), String(month), todayVN());
  const templates = await loadTemplates();
  for (const {person, date} of ready) await store.addSend(newSend(templates, person, date));
  revalidatePath('/admin');
  return {ok: `Đã hẹn ${ready.length} thư.${skipped.length ? ` Bỏ qua: ${skipped.join(', ')}.` : ''}`};
}

export async function sendDueNow() {
  await requireAdmin();
  const {sent, error} = await sendDue(getStore(), sendCard, todayVN());
  revalidatePath('/admin');
  return error ? {error: `Đã gửi ${sent} thư, ${error} thư lỗi. Xem lý do trong danh sách thư.`} : {ok: `Đã gửi ${sent} thư.`};
}

export async function sendNow(id) {
  await requireAdmin();
  await sendOne(getStore(), id, sendCard);
  revalidatePath('/admin');
}

export async function removeSend(id) {
  await requireAdmin();
  await getStore().remove(id);
  revalidatePath('/admin');
}

export async function saveMember(form) {
  await requireAdmin();
  const result = await savePerson(Object.fromEntries(['id', 'name', 'email', 'birthday', 'style', 'photo'].map(key => [key, text(form, key)])));
  revalidatePath('/admin');
  return result;
}

export async function importMembers(rows) {
  await requireAdmin();
  const result = await importPeople(String(rows));
  revalidatePath('/admin');
  return result;
}

export async function removeMember(id) {
  await requireAdmin();
  const result = await removePerson(id);
  const store = getStore();
  if (result.ok) for (const s of await store.list()) if (s.memberId === id && s.status === 'scheduled') await store.remove(s.id);
  revalidatePath('/admin');
  return result;
}

export async function saveMailTemplate(style, form) {
  await requireAdmin();
  const result = await saveTemplate(style, Object.fromEntries(['subject', 'greeting', 'body', 'sender'].map(key => [key, text(form, key)])));
  revalidatePath('/admin');
  return result;
}
