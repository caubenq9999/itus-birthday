export const siteBase = (config = {}) => (
  (typeof process !== 'undefined' && (
    process.env?.SITE_URL
    || (process.env?.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
  ))
  || config.siteUrl
  || ''
).replace(/\/+$/, '');

export const tokenOf = memberOrToken =>
  typeof memberOrToken === 'string' ? memberOrToken : (memberOrToken?.token || '');

export const cardPath = (memberOrToken, style) => {
  const tok = tokenOf(memberOrToken);
  if (!tok) return '/';
  return `/c/${encodeURIComponent(tok)}${style === 'simple' ? '?s=1' : ''}`;
};

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rich = s => esc(s).replace(/\n/g, '<br>').replace(/\bITUS\b/g, '<strong style="color:#d82020;">ITUS</strong>');

// Ký hiệu trong mẫu thư: {{tên}}, {{ngày sinh}} đổi theo từng người, {{ảnh}} là chỗ đặt ảnh (chỉ trong nội dung)
const TOKEN = /\{\{([^{}]*)\}\}/g;
const PHOTO = '{{ảnh}}';
const token = raw => ({'tên': 'name', 'ten': 'name', 'ngày sinh': 'birthday', 'ngay sinh': 'birthday', 'ảnh': 'photo', 'anh': 'photo'})[
  raw.trim().normalize('NFC').toLowerCase()];

export function checkTokens(template) {
  for (const [key, text] of Object.entries(template)) {
    for (const [whole, raw] of text.matchAll(TOKEN)) {
      if (!token(raw)) return `Không hiểu ký hiệu ${whole}. Chỉ dùng được {{tên}}, {{ngày sinh}} và {{ảnh}}.`;
      if (token(raw) === 'photo' && key !== 'body') return 'Chỉ đặt {{ảnh}} trong phần Nội dung thư.';
    }
  }
  return '';
}

export const styleOf = member => member.style === 'simple' ? 'simple' : 'fancy';

// Người có sẵn dùng file trong public/assets, người thêm từ trang admin dùng kho chung
export const assetUrl = (member, kind) => member.photo === 'store'
  ? `/api/image?c=${encodeURIComponent(tokenOf(member))}&kind=${kind}&v=${member.v}`
  : `/assets/${encodeURIComponent(member.id)}/${kind === 'gif' ? 'email-polaroid.gif' : 'avatar-pixel.png'}?v=${member.v ?? 1}`;

export const templateOf = config => ({
  subject: '🎂 [ITUS] Chúc mừng sinh nhật {{tên}}!',
  greeting: 'Thân chào {{tên}},',
  body: config.emailTeaserTemplate.replace(/\{(name|shortName)\}/g, '{{tên}}'),
  sender: config.defaultSender,
});

export function fillTemplate(template, {name, birthday}) {
  const values = {name, birthday, photo: PHOTO};
  return Object.fromEntries(Object.entries(template)
    .map(([key, text]) => [key, text.replace(TOKEN, (whole, raw) => values[token(raw)] ?? whole)]));
}

// content là chữ đã thay ký hiệu. base là địa chỉ web đã host; trang admin truyền '' để xem trước bằng ảnh trên máy
export function buildEmail(config, member, style, {content, base = siteBase(config)}) {
  const {subject, greeting, body, sender} = content;
  const name = esc(member.name);
  const accent = esc(member.accent || '#0874a8');
  const cardUrl = base + cardPath(member, style);
  // v đổi mỗi khi đổi ảnh hoặc tên, để Gmail không hiện lại ảnh cũ đã nhớ
  const gifSrc = style === 'simple'
    ? `${base}/assets/email-cdch.gif`
    : !member.photo ? `${base}/assets/email-dklch-mau.gif` // chỉ gặp khi xem trước, thiếu ảnh thì không gửi được
    : base + assetUrl(member, 'gif');
  const logoSrc = `${base}/assets/itus-logo.png`;

  const picture = `<a href="${esc(cardUrl)}" target="_blank" style="text-decoration:none;display:block;"><img src="${esc(gifSrc)}" width="552" alt="Thiệp sinh nhật ${name}" style="display:block;width:100%;max-width:552px;height:auto;border:0;border-radius:10px;background-color:#fffbf2;"></a>`;

  const html = `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chúc mừng sinh nhật ${name}!</title></head>
<body style="margin:0;padding:0;background-color:#e8f5fc;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#e8f5fc" style="background-color:#e8f5fc;margin:0;padding:24px 12px;">
  <tr>
    <td align="center">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:100%;max-width:600px;background-color:#fffdf8;border:2px dashed #9fcce6;border-radius:16px;overflow:hidden;">
        <tr>
          <td style="padding:0;font-size:0;line-height:0;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
              <tr>
                <td width="42%" height="8" bgcolor="#0874a8" style="background-color:#0874a8;font-size:0;line-height:0;">&nbsp;</td>
                <td width="16%" height="8" bgcolor="#ffc94a" style="background-color:#ffc94a;font-size:0;line-height:0;">&nbsp;</td>
                <td width="42%" height="8" bgcolor="#d82020" style="background-color:#d82020;font-size:0;line-height:0;">&nbsp;</td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 24px 10px 24px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
              <tr>
                <td align="left" valign="middle" style="font-family:'Segoe UI',Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:1.2px;color:#0874a8;text-transform:uppercase;">
                  <img src="${esc(logoSrc)}" width="44" alt="ITUS" style="display:inline-block;width:44px;height:auto;vertical-align:middle;margin-right:10px;border:0;"><span style="vertical-align:middle;">THƯ CHÚC MỪNG SINH NHẬT</span>
                </td>
              </tr>
            </table>
          </td>
        </tr>
${body.includes(PHOTO) ? '' : `        <tr><td align="center" style="padding:4px 24px 8px 24px;">${picture}</td></tr>`}
        <tr>
          <td align="center" style="padding:18px 28px 6px 28px;font-family:'Segoe UI',Arial,sans-serif;font-size:26px;line-height:34px;font-weight:700;color:#0a3d62;">
            ${esc(greeting)}
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:6px 34px 22px 34px;font-family:'Segoe UI',Arial,sans-serif;font-size:15px;line-height:24px;color:#1f4b6e;">
            ${rich(body).replaceAll(PHOTO, () => picture)}
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:0 24px 12px 24px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td align="center" bgcolor="#0874a8" style="background-color:#0874a8;border-radius:999px;">
                  <a href="${esc(cardUrl)}" target="_blank" style="display:inline-block;padding:14px 30px;font-family:'Segoe UI',Arial,sans-serif;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;letter-spacing:0.2px;border-radius:999px;">
                    Mở thiệp &amp; Thổi nến ngay &#8594;
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr><td align="center" style="padding:10px 28px 0 28px;font-family:'Segoe UI',Arial,sans-serif;font-size:12px;line-height:18px;color:#5b7491;">Nếu nút không bấm được, bạn mở link này nha: <a href="${esc(cardUrl)}" style="color:${accent};text-decoration:underline;word-break:break-all;">${esc(cardUrl)}</a></td></tr>
        <tr>
          <td style="padding:20px 32px 8px 32px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
              <tr>
                <td style="border-top:1px dashed #9fcce6;font-size:0;line-height:0;">&nbsp;</td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:6px 28px 0 28px;font-family:'Segoe UI',Arial,sans-serif;font-size:13px;line-height:21px;color:#0a3d62;">
            ${rich(sender)}
          </td>
        </tr>
        <tr><td align="center" style="padding:12px 24px 24px 24px;"><img src="${esc(logoSrc)}" width="132" alt="ITUS" style="display:block;width:132px;max-width:132px;height:auto;border:0;"></td></tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
  return {
    subject,
    text: `${greeting}\n\n${body.replaceAll(PHOTO, '')}\n\nMở thiệp & thổi nến: ${cardUrl}\n\n${sender}`,
    html,
  };
}
