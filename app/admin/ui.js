'use client';

import {useEffect, useRef, useState, useTransition} from 'react';
import {useFormStatus} from 'react-dom';
import {buildEmail, cardPath, checkTokens, fillTemplate} from '../../lib/email.js';
import {showBirthday} from '../../lib/names.js';
import {STYLES, birthdayDate, missing, sentInMonth} from '../../lib/sends.js';
import {createSend, importMembers, removeMember, saveMailTemplate, saveMember, scheduleMonth, sendDueNow} from './actions.js';

const STATUS = {scheduled: 'Đã hẹn', sending: 'Đang gửi', sent: 'Đã gửi', error: 'Lỗi'};
const MONTHS = Array.from({length: 12}, (_, i) => String(i + 1).padStart(2, '0'));

export function ConfirmButton({ask, children, ...props}) {
  const {pending} = useFormStatus();
  return (
    <button type="submit" disabled={pending} onClick={e => { if (!confirm(ask)) e.preventDefault(); }} {...props}>
      {children}
    </button>
  );
}

// Chạy một thao tác trên server, giữ lời báo kết quả
function useServer() {
  const [state, setState] = useState({});
  const [pending, start] = useTransition();
  const run = (work, done) => start(async () => {
    try {
      const result = await work();
      setState(result);
      if (!result.error) done?.(result);
    } catch (e) {
      setState({error: e.message});
    }
  });
  const message = <p role="status" className={state.error ? 'error' : 'sent'}>{pending ? 'Đang xử lý…' : state.error || state.ok}</p>;
  return {run, pending, message};
}

// Thu ảnh về tối đa 1200px; giữ PNG để không mất nền trong suốt
async function readPhoto(file) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Không đọc được ảnh này. Thử ảnh JPG hoặc PNG.'); });
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return file.type === 'image/jpeg' ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png');
}

function PersonForm({person, server, onSaved, onRemoved}) {
  const [style, setStyle] = useState(person?.style ?? 'fancy');
  const {run, pending} = server;
  const submit = e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = form.get('file');
    form.delete('file');
    form.set('id', person?.id ?? '');
    run(async () => {
      if (file?.size) form.set('photo', await readPhoto(file));
      return saveMember(form);
    }, onSaved);
  };
  return (
    <form onSubmit={submit} className="panel">
      <label>Tên
        <input name="name" required maxLength={40} defaultValue={person?.name} />
      </label>
      <label>Email
        <input name="email" type="email" defaultValue={person?.email} />
      </label>
      <label>Ngày sinh (ngày/tháng)
        <input name="birthday" placeholder="25/12" defaultValue={showBirthday(person?.birthday)} />
      </label>
      <label>Loại
        <select name="style" value={style} onChange={e => setStyle(e.target.value)}>
          <option value="fancy">ĐKLCH (có khung ảnh)</option>
          <option value="simple">CDCH (chỉ có bánh)</option>
        </select>
      </label>
      {style === 'fancy' && (
        <label className="wide">{person?.photo ? 'Đổi ảnh trong khung (để trống thì giữ ảnh cũ)' : 'Ảnh trong khung'}
          <input name="file" type="file" accept="image/png,image/jpeg,image/webp" />
          <small>Chọn ảnh chụp một người, rõ mặt, thấy từ ngực trở lên. Web tự vẽ thành pixel, đội nón và bỏ vào khung.</small>
        </label>
      )}
      <div className="row">
        <button className="primary" disabled={pending}>{person ? 'Lưu người này' : 'Thêm người này'}</button>
        {person && (
          <button type="button" disabled={pending} onClick={() => {
            if (confirm(`Xóa ${person.name} khỏi danh sách và hủy thư đang hẹn?`)) run(() => removeMember(person.id), onRemoved);
          }}>Xóa</button>
        )}
      </div>
    </form>
  );
}

// Thay nội dung ngay trong iframe để gõ chữ không làm khung xem trước nhảy về đầu
function EmailPreview({html}) {
  const frame = useRef(null);
  const draw = () => { if (frame.current?.contentDocument?.body) frame.current.contentDocument.body.innerHTML = html; };
  useEffect(draw, [html]);
  return <iframe ref={frame} title="Xem trước email" onLoad={draw} srcDoc="<!DOCTYPE html><body style='margin:0'></body>" sandbox="allow-same-origin allow-popups" />;
}

export function Board({people, templates, sends, today, manual, wall}) {
  const [month, setMonth] = useState(today.slice(5, 7));
  const [selected, setSelected] = useState(() => (people.find(p => p.birthday.startsWith(today.slice(5, 7))) ?? people[0])?.id ?? '');
  const [draftStyle, setDraftStyle] = useState('fancy');
  const [drafts, setDrafts] = useState({});
  const [rows, setRows] = useState('');
  const [view, setView] = useState('');
  const dialog = useRef(null);
  const list = useServer(), edit = useServer(), mailer = useServer(), sender = useServer();

  const shown = people.filter(p => !p.birthday || p.birthday.startsWith(month)).sort((a, b) => a.birthday.localeCompare(b.birthday));
  const person = people.find(p => p.id === selected);
  const style = person?.style ?? draftStyle;
  const template = {...templates[style], ...drafts[style]};
  const dirty = Object.keys(STYLES).some(s => Object.entries(drafts[s] ?? {}).some(([key, value]) => value !== templates[s][key]));
  const due = sends.filter(s => s.status === 'scheduled' && s.date <= today).length;

  const sample = person ?? {id: '', name: 'Tên người nhận', birthday: today.slice(5)};
  const content = fillTemplate(template, {name: sample.name, birthday: showBirthday(sample.birthday)});
  const mail = buildEmail({}, sample, style, {content, base: ''});
  const lack = person && missing(person);
  const nextDate = person?.birthday ? birthdayDate(person.birthday, today) : '';
  const already = person && sentInMonth(sends, person.id, today);

  const field = key => ({
    name: key,
    required: true,
    value: template[key],
    onChange: e => { const {value} = e.target; setDrafts(old => ({...old, [style]: {...old[style], [key]: value}})); },
  });
  const show = v => { setView(v); dialog.current.showModal(); };
  const send = (e, mode) => {
    const form = new FormData(e.currentTarget.form);
    form.set('memberId', person.id);
    form.set('mode', mode);
    sender.run(() => createSend({}, form));
  };

  return (
    <div className="board">
      <div>
        <h2>1. Danh sách sinh nhật</h2>
        <div className="row bar">
          <label>Tháng
            <select value={month} onChange={e => setMonth(e.target.value)}>
              {MONTHS.map(m => <option key={m} value={m}>Tháng {Number(m)} ({people.filter(p => p.birthday.startsWith(m)).length})</option>)}
            </select>
          </label>
          <button type="button" className="primary" disabled={list.pending || dirty} onClick={() => list.run(() => scheduleMonth(month))}>Hẹn gửi cả tháng {Number(month)}</button>
          {manual && due > 0 && (
            <button type="button" disabled={list.pending} onClick={() => { if (confirm(`Gửi ${due} thư đến hạn ngay bây giờ?`)) list.run(sendDueNow); }}>Gửi {due} thư đến hạn</button>
          )}
        </div>
        {list.message}
        <div className="scroll">
          <table className="people">
            <thead><tr><th>Ngày sinh</th><th>Tên</th><th>Loại</th><th>Thư</th></tr></thead>
            <tbody>
              {shown.map(p => {
                const mailOf = p.birthday && sentInMonth(sends, p.id, birthdayDate(p.birthday, today));
                return (
                  <tr key={p.id} className={p.id === selected ? 'on' : ''}>
                    <td>{showBirthday(p.birthday) || 'Chưa có'}</td>
                    <td>
                      <button type="button" className="link" aria-pressed={p.id === selected} onClick={() => setSelected(p.id)}>{p.name}</button>
                      <span className="muted">{p.email}</span>
                    </td>
                    <td>{STYLES[p.style]}</td>
                    <td>{mailOf ? <b className={mailOf.status}>{STATUS[mailOf.status]}</b> : missing(p) ? <span className="error">{missing(p)}</span> : 'Chưa hẹn'}</td>
                  </tr>
                );
              })}
              {!shown.length && <tr><td colSpan={4}>Không có ai sinh nhật tháng {Number(month)}.</td></tr>}
            </tbody>
          </table>
        </div>
        <details>
          <summary>Nhập danh sách từ Excel hoặc Google Sheets</summary>
          <label>Xếp 4 cột theo thứ tự Tên, Email, Ngày sinh (ngày/tháng), Loại (ĐKLCH hoặc CDCH), rồi bôi đen, copy và dán vào đây
            <textarea rows={5} value={rows} onChange={e => setRows(e.target.value)} placeholder={'Nguyễn Văn An\tan@gmail.com\t25/12\tĐKLCH'} />
          </label>
          <button type="button" disabled={list.pending || !rows.trim()} onClick={() => list.run(() => importMembers(rows), () => setRows(''))}>Nhập danh sách</button>
        </details>

        <h2>2. {person ? person.name : 'Thêm người mới'}</h2>
        {person && <button type="button" className="bar" onClick={() => setSelected('')}>+ Thêm người mới</button>}
        <PersonForm
          key={`${person?.id}-${person?.v}-${person?.email}-${person?.birthday}-${person?.style}`}
          person={person}
          server={edit}
          onSaved={r => setSelected(r.id)}
          onRemoved={() => setSelected('')}
        />
        {edit.message}
        <p className="muted">Ảnh dán tường: {wall}</p>

        <h2>3. Mẫu thư {STYLES[style]}</h2>
        {!person && (
          <label className="bar">Sửa mẫu của loại
            <select value={draftStyle} onChange={e => setDraftStyle(e.target.value)}>
              {Object.entries(STYLES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        )}
        <p className="muted">
          Mẫu này dùng cho mọi người thuộc loại {STYLES[style]}. Gõ <code>{'{{tên}}'}</code> và <code>{'{{ngày sinh}}'}</code> để tự đổi theo từng người.
          Ảnh nằm đầu thư, muốn chuyển chỗ thì gõ <code>{'{{ảnh}}'}</code> trong Nội dung thư.
        </p>
        <form className="panel" onSubmit={e => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          mailer.run(() => saveMailTemplate(style, form), () => setDrafts(old => ({...old, [style]: undefined})));
        }}>
          <label className="wide">Tiêu đề email <input {...field('subject')} maxLength={200} /></label>
          <label className="wide">Lời chào <input {...field('greeting')} maxLength={200} /></label>
          <label className="wide">Nội dung thư <textarea {...field('body')} rows={6} maxLength={5000} /></label>
          <label className="wide">Chữ ký <textarea {...field('sender')} rows={3} maxLength={500} /></label>
          <div className="row">
            <button className="primary" disabled={mailer.pending}>Lưu mẫu {STYLES[style]}</button>
            {dirty && <span className="error">Mẫu thư chưa lưu. Lưu xong mới gửi được.</span>}
          </div>
        </form>
        {mailer.message}
      </div>

      <aside>
        <h2>Xem trước</h2>
        <p className={checkTokens(template) ? 'error' : ''}>{checkTokens(template) || <>Tiêu đề: <b>{mail.subject}</b></>}</p>
        {lack === 'chưa có ảnh' && <p className="error">{person.name} chưa có ảnh nên đang hiện khung mẫu.</p>}
        <EmailPreview html={mail.html} />
        {person && (
          <>
            <div className="row"><button type="button" onClick={() => show(style)}>Xem web {STYLES[style]}</button></div>
            <form className="row" key={person.id + nextDate}>
              <label>Ngày gửi <input name="date" type="date" defaultValue={nextDate > today ? nextDate : ''} /></label>
              <button type="button" className="primary" disabled={sender.pending || dirty || Boolean(lack)} onClick={e => send(e, 'later')}>Hẹn gửi</button>
              <button type="button" disabled={sender.pending || dirty || Boolean(lack)} onClick={e => {
                if (confirm(`${already ? `${person.name} đã có thư trong tháng này. ` : ''}Gửi thư tới ${person.email} ngay bây giờ?`)) send(e, 'now');
              }}>Gửi ngay</button>
            </form>
            {lack && <p className="error">Chưa gửi được: {person.name} {lack}.</p>}
            {sender.message}
          </>
        )}
      </aside>

      {/* Đóng thì gỡ iframe để nhạc của thiệp tắt theo */}
      <dialog ref={dialog} onClose={() => setView('')} aria-label="Xem trước web">
        <div className="row">
          <b>Web {STYLES[style]}</b>
          <button type="button" onClick={() => dialog.current.close()}>Đóng</button>
        </div>
        {view && <iframe title="Trang thiệp" src={cardPath(selected, view)} allow="microphone; autoplay" />}
      </dialog>
    </div>
  );
}
