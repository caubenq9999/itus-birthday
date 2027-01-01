export const metadata = {
  title: 'Thiệp Sinh Nhật ITUS',
  robots: {index: false},
  icons: '/assets/itus-logo.png',
};

export default function HomePage() {
  return (
    <main style={{
      minHeight: '100dvh',
      margin: 0,
      padding: '24px 16px',
      boxSizing: 'border-box',
      display: 'grid',
      placeItems: 'center',
      background: 'radial-gradient(circle at 50% 25%, #123b5d 0%, #071b2e 68%, #04111f 100%)',
      fontFamily: '"Be Vietnam Pro", system-ui, sans-serif',
      color: '#0a3d62',
    }}>
      <section style={{
        width: '100%',
        maxWidth: '520px',
        background: '#fffbf2',
        border: '2px dashed #9fcce6',
        borderRadius: '20px',
        overflow: 'hidden',
        boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
        textAlign: 'center',
      }}>
        <div style={{display: 'flex', height: '8px'}} aria-hidden="true">
          <span style={{flex: 42, background: '#0874a8'}} />
          <span style={{flex: 16, background: '#ffc94a'}} />
          <span style={{flex: 42, background: '#d82020'}} />
        </div>
        <div style={{padding: '32px 28px 36px'}}>
          <img
            src="/assets/itus-logo.png"
            alt="ITUS"
            style={{width: '132px', height: 'auto', display: 'block', margin: '0 auto 14px'}}
          />
          <p style={{
            margin: '0 0 10px',
            fontSize: '12px',
            fontWeight: 700,
            letterSpacing: '0.8px',
            textTransform: 'uppercase',
            color: '#0874a8',
          }}>
            Đoàn khoa – Liên chi Hội khoa Công nghệ thông tin
          </p>
          <h1 style={{
            margin: '0 0 14px',
            fontSize: '26px',
            lineHeight: 1.3,
            color: '#0a3d62',
          }}>
            Thiệp Sinh Nhật <span style={{color: '#d82020'}}>ITUS</span>
          </h1>
          <p style={{
            margin: 0,
            fontSize: '15px',
            lineHeight: 1.65,
            color: '#1f4b6e',
          }}>
            Mỗi tấm thiệp sinh nhật đều có một đường dẫn riêng để giữ trọn sự bất ngờ.
            Bạn hãy mở đúng liên kết trong email chúc mừng sinh nhật mà chúng mình đã gửi nhé!
          </p>
        </div>
      </section>
    </main>
  );
}
