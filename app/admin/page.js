import './admin.css';
import {connection} from 'next/server';
import {wallSummary} from '../../lib/drive.js';
import {listPeople, loadTemplates} from '../../lib/people.js';
import {STYLES, todayVN} from '../../lib/sends.js';
import {getStore, hasRedis} from '../../lib/store.js';
import {removeSend, sendNow} from './actions.js';
import {Board, ConfirmButton} from './ui.js';

export const maxDuration = 60;

const STATUS = {scheduled: 'Đang chờ', sending: 'Đang gửi', sent: 'Đã gửi', error: 'Lỗi'};
const showDate = s => s.split('-').reverse().join('/');

export default async function Admin() {
  await connection();
  if (process.env.VERCEL && !hasRedis()) {
    return (
      <main>
        <header>
          <img src="/assets/itus-logo.png" alt="ITUS" height="38" />
          <h1>Gửi thiệp sinh nhật</h1>
        </header>
        <p className="notice">
          Chưa nối <b>Upstash Redis</b> vào project Vercel (thiếu biến môi trường{' '}
          <code>UPSTASH_REDIS_REST_URL</code>/<code>UPSTASH_REDIS_REST_TOKEN</code> hoặc{' '}
          <code>KV_REST_API_URL</code>/<code>KV_REST_API_TOKEN</code>). Vào{' '}
          <b>Vercel → Storage → Upstash Redis</b> để kết nối rồi Redeploy lại nhé.
        </p>
      </main>
    );
  }
  const people = await listPeople();
  const sends = (await getStore().list()).sort((a, b) => b.date.localeCompare(a.date));
  const today = todayVN();

  return (
    <main>
      <header>
        <img src="/assets/itus-logo.png" alt="ITUS" height="38" />
        <h1>Gửi thiệp sinh nhật</h1>
      </header>
      <p className="notice">
        {hasRedis()
          ? 'Danh sách này dùng chung, ai sửa thì mọi người đều thấy. Gửi ngay là gửi thư thật. Thư đã hẹn tự gửi lúc 7h đến 8h sáng.'
          : 'Đang chạy thử trên máy: danh sách ở đây tách riêng với web và chưa gửi thư được. Muốn làm thật thì mở trang admin trên web.'}
      </p>
      <Board
        people={people}
        templates={await loadTemplates()}
        sends={sends.map(({id, memberId, date, status}) => ({id, memberId, date, status}))}
        today={today}
        wall={await wallSummary()}
      />

      <h2>Thư đã hẹn và đã gửi</h2>
      {!sends.length && <p className="muted">Chưa có thư nào.</p>}
      {sends.length > 0 && (
        <div className="scroll">
          <table>
            <thead><tr><th>Ngày gửi</th><th>Người nhận</th><th>Loại</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>
              {sends.map(s => (
                <tr key={s.id}>
                  <td>{showDate(s.date)}</td>
                  <td>
                    {people.find(m => m.id === s.memberId)?.name ?? s.memberId}
                    <span className="muted">{s.email}</span>
                  </td>
                  <td className="acts">{STYLES[s.style]}</td>
                  <td>
                    <b className={s.status}>{STATUS[s.status]}</b>
                    {s.error && <span className="muted">{s.error}</span>}
                    {s.status === 'sending' && <span className="muted">Nếu kẹt lâu, xem hộp Đã gửi của Gmail trước khi hẹn lại.</span>}
                  </td>
                  <td className="acts">
                    {(s.status === 'scheduled' || s.status === 'error') && (
                      <form action={sendNow.bind(null, s.id)}>
                        <ConfirmButton ask={`Gửi thư tới ${s.email} ngay bây giờ?`}>Gửi ngay</ConfirmButton>
                      </form>
                    )}
                    <form action={removeSend.bind(null, s.id)}>
                      <ConfirmButton ask={`Xóa thư tới ${s.email} khỏi danh sách?`}>Xóa</ConfirmButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
