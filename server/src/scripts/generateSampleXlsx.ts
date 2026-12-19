import * as XLSX from 'xlsx';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rows: Array<Record<string, string>> = [
  {
    Name: 'Rahul',
    Email: 'rahul@gmail.com',
    College: 'ABC College',
    Event: 'Workshop',
    RegistrationID: 'BSS101',
  },
  {
    Name: 'Priya',
    Email: 'priya@gmail.com',
    College: 'XYZ College',
    Event: 'Seminar',
    RegistrationID: 'BSS102',
  },
];

for (let i = 3; i <= 110; i++) {
  rows.push({
    Name: `Dr. Delegate ${i}`,
    Email: `delegate${i}@neurospine-institute.org`,
    College: `Medical College ${((i - 1) % 12) + 1}`,
    Event: i % 2 === 0 ? 'Spine Workshop' : 'Neuro Seminar',
    RegistrationID: `BSS${100 + i}`,
  });
}

const ws = XLSX.utils.json_to_sheet(rows);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, 'Recipients');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(__dirname, '../../../sample-recipients-110.xlsx');
XLSX.writeFile(wb, outPath);
console.log(`Generated ${outPath} with ${rows.length} rows`);
