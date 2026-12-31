import './admin.css';
import {connection} from 'next/server';
import {wallSummary} from '../../lib/drive.js';
import {canEditPeople, listPeople, loadConfig, loadTemplates} from '../../lib/people.js';
import {STYLES, todayVN} from '../../lib/sends.js';
import {getStore, hasRedis} from '../../lib/store.js';
import {removeSend, sendNow} from './actions.js';
import {Board, ConfirmButton} from './ui.js';

export const maxDuration = 60;

const STATUS = {scheduled: 'Đang chờ', sending: 'Đang gửi', sent: 'Đã gửi', error: 'Lỗi'};
const showDate = s => s.split('-').reverse().join('/');

export default async function Admin() {
  await connection();
  const canEdit = canEditPeople();
  const config = loadConfig();
  const sends = (await getStore().list()).sort((a, b) => b.date.localeCompare(a.date));
  const today = todayVN();

  return (
    <main>
      <header>
        <img src="/assets/itus-logo.png" alt="ITUS" height="38" />
        <h1>Gửi thiệp sinh nhật</h1>
      </header>
      {canEdit ? (
        <>
          <p className="notice">
            Gửi ngay là gửi thư thật. {hasRedis()
              ? 'Thư đã hẹn sẽ được Vercel tự gửi lúc 7h đến 8h sáng.'
              : 'Thư đã hẹn chưa tự gửi được vì chưa nối nơi lưu lịch (xem README). Đến ngày, mở trang này và bấm Gửi thư đến hạn.'}
          </p>
          <Board
            people={listPeople()}
            templates={loadTemplates()}
            sends={sends.map(({id, memberId, date, status}) => ({id, memberId, date, status}))}
            today={today}
            manual={!hasRedis()}
            wall={await wallSummary()}
          />
        </>
      ) : <p className="notice">Danh sách người và mẫu thư được sửa trên máy, bằng npm run dev. Ở đây chỉ xem và quản lý thư đã hẹn.</p>}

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
                    {config.members.find(m => m.id === s.memberId)?.name ?? s.memberId}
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
