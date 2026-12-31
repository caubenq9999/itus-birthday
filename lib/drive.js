import {slug} from './names.js';

// Ảnh dán tường của ĐKLCH lấy từ một thư mục Google Drive công khai:
// có thư mục con trùng tên người nhận thì dùng ảnh trong đó, không thì dùng ảnh để ngoài (chung cho mọi người).
const settings = () => ({
  key: process.env.DRIVE_API_KEY,
  // Dán cả link thư mục cũng được
  folder: (process.env.DRIVE_FOLDER ?? '').trim().match(/folders\/([\w-]+)/)?.[1] ?? (process.env.DRIVE_FOLDER ?? '').trim(),
});

export const hasDrive = () => Boolean(settings().key && settings().folder);

async function list(folder) {
  const query = new URLSearchParams({
    q: `'${folder}' in parents and trashed = false`,
    fields: 'files(id,name,mimeType,thumbnailLink)',
    orderBy: 'createdTime desc',
    pageSize: '200',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    key: settings().key,
  });
  // Nhớ kết quả 5 phút: đủ nhanh để ảnh mới tự hiện, đủ thưa để không vượt hạn mức của Google
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${query}`, {next: {revalidate: 300}, signal: AbortSignal.timeout(10000)});
  const json = await res.json();
  if (!res.ok) throw new Error(`Google Drive: ${json.error?.message ?? res.status}`);
  return json.files;
}

const isFolder = f => f.mimeType === 'application/vnd.google-apps.folder';
const images = files => files.filter(f => f.mimeType.startsWith('image/') && f.thumbnailLink);

export async function wallPhotos(name) {
  if (!hasDrive()) return [];
  const root = await list(settings().folder);
  const own = root.find(f => isFolder(f) && slug(f.name) === slug(name));
  const mine = own ? images(await list(own.id)) : [];
  return mine.length ? mine : images(root);
}

export async function wallSummary() {
  if (!hasDrive()) return 'Chưa nối Google Drive, xem README.';
  try {
    const root = await list(settings().folder);
    const folders = root.filter(isFolder).map(f => f.name);
    return `Đã nối Google Drive: ${images(root).length} ảnh dùng chung${folders.length ? `, thư mục riêng: ${folders.join(', ')}` : ''}.`;
  } catch (e) {
    return `Không đọc được Google Drive. ${e.message}`;
  }
}
