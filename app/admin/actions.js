'use server';

import {randomUUID} from 'node:crypto';
import {revalidatePath} from 'next/cache';
import {headers} from 'next/headers';
import {isAdmin} from '../../lib/auth.js';
import {fillTemplate} from '../../lib/email.js';
import {sendCard} from '../../lib/mailer.js';
import {showBirthday} from '../../lib/names.js';
import {canEditPeople, importPeople, listPeople, loadTemplates, removePerson, savePerson, saveTemplate} from '../../lib/people.js';
import {checkSend, missing, planMonth, sendDue, sendOne, todayVN} from '../../lib/sends.js';
import {getStore} from '../../lib/store.js';

async function requireAdmin() {
  if (!isAdmin((await headers()).get('authorization'))) throw new Error('Unauthorized');
}

async function requireLocal() {
  await requireAdmin();
  if (!canEditPeople()) throw new Error('Chỉ làm được khi chạy trên máy.');
}

const text = (form, key) => String(form.get(key) ?? '').replaceAll('\r\n', '\n');

function newSend(person, date) {
  const content = fillTemplate(loadTemplates()[person.style], {name: person.name, birthday: showBirthday(person.birthday)});
  return {id: randomUUID(), memberId: person.id, email: person.email, style: person.style, date, content, status: 'scheduled', error: ''};
}

export async function createSend(_prev, form) {
  await requireLocal();
  const now = form.get('mode') === 'now';
  const today = todayVN();
  const people = listPeople();
  const person = people.find(p => p.id === form.get('memberId'));
  if (!person) return {error: 'Chưa chọn người nhận.'};
  const lack = missing(person);
  if (lack) return {error: `${person.name} ${lack}.`};
  const rec = newSend(person, now ? today : text(form, 'date'));
  const error = checkSend(rec, people, today, now);
  if (error) return {error};

  const store = getStore();
  await store.put(rec);
  const result = now ? await sendOne(store, rec.id, sendCard) : '';
  revalidatePath('/admin');
  if (result === 'error') return {error: `Chưa gửi được: ${(await store.get(rec.id)).error}`};
  return {ok: now ? `Đã gửi tới ${person.email}.` : `Đã hẹn gửi tới ${person.email}.`};
}

export async function scheduleMonth(month) {
  await requireLocal();
  const store = getStore();
  const {ready, skipped} = planMonth(listPeople(), await store.list(), String(month), todayVN());
  for (const {person, date} of ready) await store.put(newSend(person, date));
  revalidatePath('/admin');
  return {ok: `Đã hẹn ${ready.length} thư.${skipped.length ? ` Bỏ qua: ${skipped.join(', ')}.` : ''}`};
}

export async function sendDueNow() {
  await requireLocal();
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
  await requireLocal();
  const result = await savePerson(Object.fromEntries(['id', 'name', 'email', 'birthday', 'style', 'photo'].map(key => [key, text(form, key)])));
  revalidatePath('/admin');
  return result;
}

export async function importMembers(rows) {
  await requireLocal();
  const result = await importPeople(String(rows));
  revalidatePath('/admin');
  return result;
}

export async function removeMember(id) {
  await requireLocal();
  const result = await removePerson(id);
  const store = getStore();
  if (result.ok) for (const s of await store.list()) if (s.memberId === id && s.status === 'scheduled') await store.remove(s.id);
  revalidatePath('/admin');
  return result;
}

export async function saveMailTemplate(style, form) {
  await requireLocal();
  const result = saveTemplate(style, Object.fromEntries(['subject', 'greeting', 'body', 'sender'].map(key => [key, text(form, key)])));
  revalidatePath('/admin');
  return result;
}
