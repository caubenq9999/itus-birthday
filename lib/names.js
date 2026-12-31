export const slug = name => name.toLowerCase().replaceAll('đ', 'd').normalize('NFD').replace(/[^a-z0-9]/g, '');

// "25/12", "25/12/2004", "25-12-2004", "2004-12-25" thành "12-25"; không hiểu thì ''
export function parseBirthday(text) {
  const parts = String(text).trim().split(/[/.-]/).map(Number);
  const [day, month] = parts[0] > 31 ? [parts[2], parts[1]] : parts;
  const date = new Date(Date.UTC(2000, month - 1, day)); // 2000 là năm nhuận nên nhận cả 29/2
  if (parts.length < 2 || parts.length > 3 || isNaN(date) || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
  return date.toISOString().slice(5, 10);
}

export const showBirthday = mmdd => mmdd ? mmdd.split('-').reverse().join('/') : '';
