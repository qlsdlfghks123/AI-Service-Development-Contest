/*
  자료 준비용 스크립트 (웹앱에 포함되지 않음, 자료를 새로 받았을 때만 실행)
  실행: node data/build-korea-data.mjs
  입력: data/raw/ 의 국토교통부 실거래가 CSV (아파트 매매, 시도별 파일, EUC-KR)
        data/raw/boundary/korea_sigungu_2026_simple.json, korea_sido_2026_simple.json
        (통계청 SGIS 행정동 경계를 vuski/admdongkor 가 가공한 2026-10-01 판, CC BY 4.0.
         행정동을 시군구·시도로 합치고 mapshaper 로 단순화한 파일)
  출력: data/korea-prices.js (시도·시군구별 중간 거래가)
        data/korea-map.js    (전국 시도 지도와 시도별 시군구 지도 모양)
*/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const rawDir = path.join(here, 'raw');

// 시도 목록: code는 경계 파일의 시도 코드, label은 좁아서 이름을 구역 밖에 적을 때의 위치(경도, 위도)
const SIDO = [
  { id: 'seoul', code: '11', name: '서울' },
  { id: 'incheon', code: '28', name: '인천', label: [126.08, 37.57] },
  { id: 'gyeonggi', code: '41', name: '경기' },
  { id: 'gangwon', code: '51', name: '강원' },
  { id: 'chungbuk', code: '43', name: '충북' },
  { id: 'chungnam', code: '44', name: '충남' },
  { id: 'sejong', code: '36', name: '세종', label: [126.94, 36.53] },
  { id: 'daejeon', code: '30', name: '대전', label: [127.08, 36.27] },
  { id: 'jeonbuk', code: '52', name: '전북' },
  { id: 'jeonnam', code: '12', name: '전남광주' },
  { id: 'gyeongbuk', code: '47', name: '경북' },
  { id: 'daegu', code: '27', name: '대구' },
  { id: 'ulsan', code: '31', name: '울산' },
  { id: 'gyeongnam', code: '48', name: '경남' },
  { id: 'busan', code: '26', name: '부산', label: [129.33, 35.01] },
  { id: 'jeju', code: '50', name: '제주' }
];

// ===== 1. 실거래가 CSV =====

// 따옴표로 감싼 CSV 한 줄을 칸 배열로 나눕니다
function splitCsvLine(line) {
  const cells = [];
  let cur = '', quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { cells.push(cur); cur = ''; }
    else cur += ch;
  }
  cells.push(cur);
  return cells;
}

// "경기도 수원시 영통구 망포동" → "수원시 영통구", "서울특별시 중구 신당동" → "중구"
function getDistrictName(address) {
  const p = address.split(' ');
  if (p[0].startsWith('세종')) return '세종시';
  return p.length > 3 && p[1].endsWith('시') && p[2].endsWith('구') ? p[1] + ' ' + p[2] : p[1];
}

const median = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

const trades = {};                // trades[시도 정식 이름][시군구] = { all: [], m84: [] }
const periods = new Set();
let used = 0, cancelled = 0;
for (const file of fs.readdirSync(rawDir).filter((f) => f.startsWith('아파트(매매)_실거래가')).sort()) {
  const lines = new TextDecoder('euc-kr').decode(fs.readFileSync(path.join(rawDir, file))).split(/\r?\n/);
  const info = (key) => (lines.slice(0, 16).find((l) => l.includes(key)) || '').replace(/"/g, '').replace(key, '').trim();
  const sido = info('시도 :');
  if (trades[sido]) continue;     // 같은 시도 파일을 두 번 받은 경우 한 번만 씀
  trades[sido] = {};
  periods.add(info('계약일자 :'));
  const headerIndex = lines.findIndex((l) => l.startsWith('"NO"'));
  const header = splitCsvLine(lines[headerIndex]);
  const col = (name) => header.indexOf(name);
  const C = { sgg: col('시군구'), area: col('전용면적(㎡)'), price: col('거래금액(만원)'), cancel: col('해제사유발생일') };
  for (const line of lines.slice(headerIndex + 1)) {
    if (!line.trim()) continue;
    const c = splitCsvLine(line);
    if (c[C.cancel] && c[C.cancel] !== '-') { cancelled++; continue; }     // 해제된 거래 제외
    const price = Number(c[C.price].replace(/,/g, ''));
    const area = Number(c[C.area]);
    if (!price) continue;
    const g = trades[sido][getDistrictName(c[C.sgg])] ??= { all: [], m84: [] };
    g.all.push(price);
    if (area >= 80 && area < 86) g.m84.push(price);                       // 전용 84㎡ 안팎
    used++;
  }
}
if (periods.size !== 1) throw new Error('파일마다 계약일자 범위가 다릅니다: ' + [...periods].join(' / '));
const period = [...periods][0];

// ===== 2. 경계 → SVG 좌표 =====
const readGeo = (name) => JSON.parse(fs.readFileSync(path.join(rawDir, 'boundary', name), 'utf8')).features;
const sggGeo = readGeo('korea_sigungu_2026_simple.json');
const sidoGeo = readGeo('korea_sido_2026_simple.json');
const polysOf = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
const displayName = (sggnm) => sggnm.replace(/^(.+?시)(.+구)$/, '$1 $2');

// 경도·위도 범위를 폭 w(최대 높이 h) 안에 맞추는 변환 함수를 만듭니다
function makeProjection(points, w, h, pad) {
  const lons = points.map((p) => p[0]), lats = points.map((p) => p[1]);
  const lon0 = lons.reduce((a, b) => Math.min(a, b)), lon1 = lons.reduce((a, b) => Math.max(a, b));
  const lat0 = lats.reduce((a, b) => Math.min(a, b)), lat1 = lats.reduce((a, b) => Math.max(a, b));
  const kx = Math.cos(((lat0 + lat1) / 2) * Math.PI / 180);
  const scale = Math.min((w - pad * 2) / ((lon1 - lon0) * kx), (h - pad * 2) / (lat1 - lat0));
  const width = Math.round((lon1 - lon0) * kx * scale + pad * 2), height = Math.round((lat1 - lat0) * scale + pad * 2);
  const fn = ([lon, lat]) => [(lon - lon0) * kx * scale + pad, (lat1 - lat) * scale + pad];
  return Object.assign(fn, { width, height, perDegree: scale });
}

const half = (n) => Math.round(n * 2) / 2;
const fmt = (n) => String(n).replace(/^(-?)0\./, '$1.');
// 고리 하나를 0.5 단위로 반올림한 상대 좌표 경로로 바꿉니다. 이웃 구역이 같은 점을 쓰므로 틈이 생기지 않습니다
function ringPath(ring) {
  const pts = [];
  for (const [x, y] of ring.slice(0, -1)) {
    const p = [half(x), half(y)], last = pts[pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p);
  }
  if (pts.length < 3) return '';
  let d = 'M' + fmt(pts[0][0]) + ' ' + fmt(pts[0][1]) + 'l';
  for (let i = 1; i < pts.length; i++) {
    const dx = fmt(pts[i][0] - pts[i - 1][0]), dy = fmt(pts[i][1] - pts[i - 1][1]);
    d += (i > 1 && !dx.startsWith('-') ? ' ' : '') + dx + (dy.startsWith('-') ? '' : ' ') + dy;
  }
  return d + 'z';
}

const ringArea = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const inRing = ([x, y], r) => {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
  }
  return inside;
};
const inPoly = (p, poly) => inRing(p, poly[0]) && !poly.slice(1).some((h) => inRing(p, h));

// 구역 안에서 글자를 놓기 가장 넉넉한 점과 그 여유(가로 폭)를 찾습니다
function labelPoint(poly) {
  const xs = poly[0].map((p) => p[0]), ys = poly[0].map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let best = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, room: 0 };
  for (let i = 1; i < 28; i++) for (let k = 1; k < 28; k++) {
    const x = x0 + ((x1 - x0) * i) / 28, y = y0 + ((y1 - y0) * k) / 28;
    if (!inPoly([x, y], poly)) continue;
    let room = 0;                 // 글자 높이(위아래 8)를 지키면서 좌우로 얼마나 뻗을 수 있는지
    while (room < 60 && [-8, 0, 8].every((dy) => inPoly([x - room, y + dy], poly) && inPoly([x + room, y + dy], poly))) room += 2;
    if (room > best.room) best = { x, y, room };
  }
  return best;
}

// 본토에서 먼 섬은 지도가 작아지지 않게 빼거나('drop') 가까이 옮깁니다([경도, 위도] 이동량). 나머지는 null
const FAR = {
  korea: ([lon, lat]) => (lon > 130.4 ? [-1.42, 0.2] : lon < 125 && lat > 37.5 ? [0.85, -0.1] : null),   // 울릉도, 백령도
  incheon: ([lon]) => (lon < 125.95 ? 'drop' : null),    // 백령·대청·연평
  jeonnam: ([lon]) => (lon < 125.65 ? 'drop' : null),    // 흑산·홍도·가거도
  jeju: ([, lat]) => (lat > 33.8 ? 'drop' : null),       // 추자
  gyeongbuk: ([lon]) => (lon >= 131.2 ? 'drop' : lon > 130.4 ? [-1.2, -0.75] : null)   // 울릉도는 가까이, 독도는 전국 지도에만
};

// 경계 여러 개를 지도 하나로 만듭니다. features: [{ id, name, f }], far: 위 규칙 하나, extra: 손으로 더할 작은 섬 { id: [경도, 위도] }
function buildView(features, far = () => null, height = 600, extra = {}) {
  const items = features.map(({ id, name, label, f }) => {
    const item = { id, name, label, polys: [], moved: [] };
    for (const poly of polysOf(f)) {
      const shift = far(poly[0][0]);
      if (shift === 'drop') continue;
      const placed = shift ? poly.map((r) => r.map(([lon, lat]) => [lon + shift[0], lat + shift[1]])) : poly;
      item.polys.push(placed);
      if (shift) item.moved.push(...placed[0]);
    }
    if (extra[id]) item.moved.push(extra[id]);
    return item;
  });
  const project = makeProjection(items.flatMap((i) => [...i.polys.flatMap((p) => p[0]), ...i.moved]), 640, height, 10);
  const areas = items.map((item) => {
    const polys = item.polys.map((poly) => poly.map((r) => r.map(project)));
    const at = labelPoint(polys.reduce((a, b) => (ringArea(a[0]) >= ringArea(b[0]) ? a : b)));
    const area = { id: item.id, name: item.name, d: polys.map((p) => p.map(ringPath).join('')).join(''), x: Math.round(at.x), y: Math.round(at.y), room: at.room };
    if (item.label) {                                      // 이름을 구역 밖에 적는 시도
      [area.x, area.y] = project(item.label).map(Math.round);
      area.out = true;
    }
    if (extra[item.id]) {
      const [x, y] = project(extra[item.id]).map(half);
      area.d += `M${x - 3.5} ${y}a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0z`;
    }
    if (item.moved.length) {                               // 옮긴 섬을 두르는 점선 네모
      const xs = item.moved.map((p) => project(p)[0]), ys = item.moved.map((p) => project(p)[1]);
      area.inset = [Math.min(...xs) - 7, Math.min(...ys) - 7, Math.max(...xs) - Math.min(...xs) + 14, Math.max(...ys) - Math.min(...ys) + 14].map(Math.round);
    }
    return area;
  });
  return { w: project.width, h: project.height, areas };
}

// ===== 3. 전국 지도와 시도별 지도 =====
const national = SIDO.map((s) => {
  const f = sidoGeo.find((g) => g.properties.sido === s.code);
  return { ...s, full: f.properties.sidonm, f };
});
const korea = buildView(national, FAR.korea, 700, { gyeongbuk: [129.82, 37.62] });   // 독도는 단순화하며 사라져서 점으로 더함
const regions = Object.fromEntries(national.map((s) => [s.id, buildView(
  sggGeo.filter((f) => f.properties.sido === s.code).map((f) => ({ name: displayName(f.properties.sggnm), f })), FAR[s.id])]));

// ===== 4. 출력 =====
const credit = '통계청 SGIS 행정동 경계(공공누리 제1유형)를 vuski/admdongkor 가 가공한 2026-10-01 판을 시군구로 합쳐 단순화 (CC BY 4.0)';
fs.writeFileSync(path.join(here, 'korea-map.js'), `/*
  전국 시도 지도(korea)와 시도별 시군구 지도(regions) 모양. data/build-korea-data.mjs 로 생성 (직접 고치지 마세요)
  경계 출처: ${credit}
  https://github.com/vuski/admdongkor
*/
const KOREA_MAP = {
"korea": ${JSON.stringify(korea)},
"regions": {
${Object.entries(regions).map(([id, view]) => `"${id}": ${JSON.stringify(view)}`).join(',\n')}
}};
`);

const stat = (g) => `allMedian: ${median(g.all)}, allCount: ${g.all.length}, m84Median: ${median(g.m84)}, m84Count: ${g.m84.length}`;
let missing = [];
const rows = national.map((s) => {
  const byName = trades[s.full];
  if (!byName) throw new Error(s.full + ' 실거래가 파일이 없습니다');
  const names = sggGeo.filter((f) => f.properties.sido === s.code).map((f) => displayName(f.properties.sggnm)).sort((a, b) => a.localeCompare(b, 'ko'));
  const unknown = Object.keys(byName).filter((n) => !names.includes(n));
  if (unknown.length) throw new Error(s.full + ' 지도에 없는 이름: ' + unknown.join(', '));
  const whole = { all: Object.values(byName).flatMap((g) => g.all), m84: Object.values(byName).flatMap((g) => g.m84) };
  const list = names.map((n) => { if (!byName[n]) missing.push(s.name + ' ' + n); return `      { name: '${n}', ${stat(byName[n] || { all: [], m84: [] })} }`; });
  return `    { id: '${s.id}', name: '${s.name}', full: '${s.full}', ${stat(whole)}, districts: [\n${list.join(',\n')}\n    ] }`;
});
fs.writeFileSync(path.join(here, 'korea-prices.js'), `/*
  전국 시도·시군구별 아파트 매매 중간 거래가 (단위: 만원)
  출처: 국토교통부 실거래가 공개시스템, 아파트(매매), 계약일 ${period}
  해제된 거래 ${cancelled}건 제외, 사용 ${used}건. data/build-korea-data.mjs 로 생성 (직접 고치지 마세요)
  allMedian: 모든 면적의 중간값, m84Median: 전용 80~86㎡(84㎡ 안팎)의 중간값, 0이면 거래 없음
*/
const KOREA_DATA = {
  period: '${period}',
  source: '국토교통부 실거래가 공개시스템',
  regions: [
${rows.join(',\n')}
  ]
};
`);
console.log({ period, used, cancelled, missing, w: korea.w, h: korea.h, rooms: korea.areas.map((a) => a.name + a.room).join(' ') });
