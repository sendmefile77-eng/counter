// Small, dependency-free OOXML export for the installed offline Electron app.
// Text cells are always inline strings, including URLs beginning with '='.
const zlib = require('node:zlib');
const xml = value => String(value ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const column = index => { let name = ''; for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name; return name; };
const dateNumber = value => (Date.parse(value + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 86400000;
const duration = value => value == null ? null : { value: value / 86400000, style: 3 };
const time = value => value == null ? null : { value: value.split(':').reduce((sum, part, i) => sum + Number(part) * [3600, 60, 1][i], 0) / 86400, style: 4 };

const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes) { let crc = 0xffffffff; for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }
function zip(files) {
  const parts = [], entries = []; let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = Buffer.from(path), raw = Buffer.from(content), compressed = zlib.deflateRawSync(raw);
    const crc = crc32(raw), local = Buffer.alloc(30), central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    parts.push(local, name, compressed); entries.push(central, name); offset += local.length + name.length + compressed.length;
  }
  const centralBytes = Buffer.concat(entries), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralBytes, end]);
}

function worksheet(rows, widths) {
  const rowXml = rows.map((row, ri) => `<row r="${ri + 1}"${ri === 0 ? ' ht="32" customHeight="1"' : ''}>${row.map((item, ci) => {
    const ref = column(ci) + (ri + 1);
    if (item == null) return `<c r="${ref}"/>`;
    const value = typeof item === 'object' ? item.value : item, style = ri === 0 ? 1 : item?.style || 0;
    if (typeof value === 'number') {
      return Number.isFinite(value) ? `<c r="${ref}" s="${style}"><v>${value}</v></c>` : `<c r="${ref}" s="${style}"/>`;
    }
    return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const last = column(rows[0].length - 1) + Math.max(1, rows.length);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${last}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="19"/><cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${rowXml}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`;
}

function activityXlsx(data) {
  const sheetNames = ['Зведення', 'Журнал', 'Правила розрахунку', ...(data.analysis ? ['Статистика', 'Динаміка', 'Повторення'] : [])];
  const sheetIds = sheetNames.map((_, i) => i + 1);
  const summary = [
    ['Дата', 'Працівник / джерело', 'Норма', 'Оцінка активності', 'Бракує до норми (оцінка)', 'Перший запис', 'Останній запис', 'Записів', 'Без тривалості', 'Довгих пауз', 'Найдовша пауза', 'Аномалії', 'Наявність', 'Робочі сайти (оцінка)', 'Особисті сайти (оцінка)', 'Не визначено (оцінка)'],
    ...data.rows.map(row => [{ value: dateNumber(row.date), style: 2 }, row.name, duration(row.expectedMs), duration(row.activeMs), duration(row.deficitMs),
      time(row.first), time(row.last), row.recordCount, row.missingCount, row.longGaps.length, duration(row.maxGapMs), row.anomalies.map(item => item.label).join('; '), row.presence, duration(row.workMs), duration(row.personalMs), duration(row.unknownMs)]),
  ];
  const journal = [
    ['Працівник / джерело', 'URL', 'Title', 'Visit Time', 'Visit Count', 'Visited From', 'Visit Type', 'Visit Duration', 'Web Browser', 'User Profile', 'Browser Profile', 'URL Length', 'Typed Count', 'History File', 'Record ID', 'Розпізнаний браузер', 'Файли імпорту', 'Категорія сайту', 'NSFW', 'Маркетплейс'],
    ...data.journal.map(v => [v.name, v.url, v.title, { value: dateNumber(v.date) + v.time.split(':').reduce((sum, part, i) => sum + Number(part) * [3600, 60, 1][i], 0) / 86400, style: 5 },
      v.visitCount, v.visitedFrom, v.visitType, duration(v.durationMs), v.rawBrowser, v.userProfile, v.browserProfile,
      v.urlLength, v.typedCount, v.historyFile, v.recordId, v.browser, v.files.join('; '), ({ work: 'Робочий', personal: 'Особистий', unknown: 'Не визначено' }[v.category] || 'Не визначено'), v.flags?.nsfw ? 'Так' : 'Ні', v.flags?.marketplace ? 'Так' : 'Ні']),
  ];
  const rules = data.settings;
  const method = [
    ['Параметр', 'Значення'], ['Період', `${data.startDate} — ${data.endDate}`],
    ['Робочий день', `${rules.startTime}–${rules.endTime}`], ['Обід', `${rules.lunchStart}–${rules.lunchEnd}`],
    ['Допустиме відхилення, хв', rules.toleranceMinutes], ['Довга пауза від, хв', rules.gapMinutes],
    ['Межа одного відвідування в оцінці, хв', rules.maxVisitMinutes], ['Запис без тривалості в оцінці, хв', rules.missingVisitMinutes],
    ['Розрахунок', 'Інтервали обмежено, перетини об’єднано; обід і час поза графіком виключено.'],
    ['Значення оцінки', 'Браузерна історія не підтверджує фактичних годин роботи. Пауза означає відсутність зафіксованої браузерної активності.'],
    ['Дні без записів', 'Немає даних. Оцінка й нестача залишаються порожніми.'],
    ['Час із ZIP', 'SQLite: UTC переведено в Europe/Kyiv з урахуванням літнього часу. У Firefox немає тривалості відвідувань.'],
    ['Час у CSV', 'Використовується час, надрукований у джерелі, без зміни часового поясу.'],
    ['Категорії сайтів', 'Задаються вручну, окремо для працівника або загальним правилом. Правила застосовуються до всієї історії.'],
    ['Особистий час', 'Оцінка в робочих вікнах без обіду. За перетину пріоритет мають робочі та невизначені записи. Це не підтвердження втрати робочого часу.'],
    ['Повторення', `Від ${rules.riskMinOccurrences} повторень, ${rules.riskPercent}% придатних днів; мінімум ${rules.riskMinDays} завершених днів із робочими спостереженнями.`],
    ['Поточний / майбутні дні', 'Не формують повторення чи остаточну нестачу. Відсутні записи й відпустки не вважаються порушенням.'],
    ['Пошук і відхилення', 'Таблиці дня й журналу враховують фільтри. Статистика, динаміка та повторення охоплюють повний вибраний період і працівника.'],
    ['Visit Count', 'Поле джерела; кількість рядків журналу рахується окремо.'],
  ];
  const files = {
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheetIds.map(i => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>',
    '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheetNames.map((name, i) => `<sheet name="${xml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheetIds.map(i => `<Relationship Id="rId${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('') + `<Relationship Id="rId${sheetIds.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="4"><numFmt numFmtId="165" formatCode="dd.mm.yyyy"/><numFmt numFmtId="166" formatCode="[h]:mm:ss"/><numFmt numFmtId="167" formatCode="hh:mm:ss"/><numFmt numFmtId="168" formatCode="dd.mm.yyyy hh:mm:ss"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F3148"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="168" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    'xl/worksheets/sheet1.xml': worksheet(summary, [14, 28, 13, 23, 28, 17, 17, 12, 18, 17, 21, 64, 24, 24, 24, 24]),
    'xl/worksheets/sheet2.xml': worksheet(journal, [28, 65, 50, 24, 13, 50, 20, 20, 18, 24, 34, 13, 15, 60, 16, 25, 36, 24, 12, 16]),
    'xl/worksheets/sheet3.xml': worksheet(method, [52, 110]),
  };
  if (data.analysis) {
    const fields = ['Робочих днів', 'Днів із записами', 'Днів для повторень', 'Без даних', 'Норма', 'Оцінка активності', 'Робочі сайти', 'Особисті сайти', 'Не визначено', 'Пізніх початків', 'Ранніх кінців', 'Днів із довгими паузами', 'Частка пізніх, %'];
    const values = value => [value.scheduledDays, value.observedDays, value.sampleDays, value.noDataDays, duration(value.expectedMs), duration(value.activeMs), duration(value.workMs), duration(value.personalMs), duration(value.unknownMs), value.lateDays, value.earlyDays, value.longGapDays, value.lateRate];
    const stats = [['Працівник / джерело', ...fields, 'Зміна активності на день, хв', 'Зміна особистого часу на день, хв', 'Зміна частки пізніх, в. п.', 'Даних для тенденції достатньо'],
      ...data.analysis.people.map(person => [person.name, ...values(person.summary), person.trend.activeChangeMs == null ? null : person.trend.activeChangeMs / 60000, person.trend.personalChangeMs == null ? null : person.trend.personalChangeMs / 60000, person.trend.lateChangePoints, person.trend.comparable ? 'Так' : 'Ні'])];
    const periods = [['Працівник / джерело', 'Початок періоду', ...fields], ...data.analysis.people.flatMap(person => person.periods.map(period => [person.name, { value: dateNumber(period.startDate), style: 2 }, ...values(period)]))];
    const patterns = [['Працівник', 'Ознака для перевірки', 'Дата', 'Повторень', 'Придатних днів', 'Частка, %', 'Медіанне відхилення'], ...data.analysis.people.flatMap(person => person.risks.flatMap(risk => risk.dates.map(date => [person.name, risk.label, { value: dateNumber(date), style: 2 }, risk.count, risk.denominator, risk.percent, duration(risk.medianMs)])))];
    files['xl/worksheets/sheet4.xml'] = worksheet(stats, [30, 16, 18, 22, 14, 16, 24, 24, 24, 24, 18, 18, 24, 24, 30, 30, 30, 28]);
    files['xl/worksheets/sheet5.xml'] = worksheet(periods, [30, 18, 16, 18, 22, 14, 16, 24, 24, 24, 24, 18, 18, 24, 24]);
    files['xl/worksheets/sheet6.xml'] = worksheet(patterns, [30, 70, 18, 18, 18, 18, 24]);
  }
  return zip(files);
}

module.exports = { activityXlsx };
