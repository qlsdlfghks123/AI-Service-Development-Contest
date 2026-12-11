/*
  자료 준비용 스크립트 (웹앱에 포함되지 않음, 한 번만 실행)
  실행: node data/build-term-data.mjs
  입력: data/raw/(월) 매매가격지수_아파트.csv  (한국부동산원 R-ONE, 서울, 월간, 지수 원자료)
  출력: data/seoul-term-prices.js  (대통령 임기별 서울 아파트 매매가격지수 변화)

  구간 규칙(월간 지수라 겹침이 생기지 않도록 한 가지 규칙만 사용):
    시작 지수 = 취임한 달의 직전 달, 끝 지수 = 직무가 끝난 달의 직전 달
    → 임기끼리 겹치지 않고, 권한대행 기간은 어느 임기에도 넣지 않음
    누적 상승률 = 끝 ÷ 시작 − 1, 연평균 상승률 = (끝 ÷ 시작)^(12 ÷ 개월 수) − 1
*/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const csvName = fs.readdirSync(path.join(here, 'raw')).find((f) => f.includes('매매가격지수_아파트') && f.endsWith('.csv'));
const bytes = fs.readFileSync(path.join(here, 'raw', csvName));
let text = new TextDecoder('utf-8').decode(bytes);
if (text.includes('�')) text = new TextDecoder('euc-kr').decode(bytes);
const rows = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(','));

// 1행: 월 이름(같은 달이 2번씩: 원자료, 전기대비증감률), 3행: 항목 이름, 4행부터: 지역 값
const months = rows[0], kinds = rows[2];
const seoul = rows.find((r) => r[1] === '서울');
const index = {};
for (let c = 2; c < months.length; c++) {
  if (kinds[c] !== '원자료') continue;
  const m = months[c].match(/(\d{4})년\s*(\d{1,2})월/);
  if (m) index[m[1] + '-' + m[2].padStart(2, '0')] = Number(seoul[c]);
}
const keys = Object.keys(index).sort();
const lastMonth = keys[keys.length - 1];

const monthsBetween = (a, b) => {
  const [ay, am] = a.split('-').map(Number), [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
};
const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

function term(name, period, start, end, ongoing) {
  const s = index[start], e = index[end];
  if (s === undefined || e === undefined) throw new Error('지수 없음: ' + start + ' / ' + end);
  const months = monthsBetween(start, end);
  return {
    name, period, ongoing: !!ongoing, startMonth: start, endMonth: end, months,
    startIndex: s, endIndex: e,
    cumulative: round((e / s - 1) * 100, 1),
    annual: round((Math.pow(e / s, 12 / months) - 1) * 100, 1)
  };
}

const terms = [
  term('박근혜', '2013.2.25 ~ 2017.3.10', '2013-01', '2017-02'),
  term('문재인', '2017.5.10 ~ 2022.5.9', '2017-04', '2022-04'),
  term('윤석열', '2022.5.10 ~ 2025.4.4', '2022-04', '2025-03'),
  term('이재명', '2025.6.4 ~ 진행 중', '2025-05', lastMonth, true)
];
const overall = term('전체', '2013.1 ~ ' + lastMonth.replace('-', '.'), '2013-01', lastMonth);

const fmt = (o) => JSON.stringify(o).replace(/"(\w+)":/g, '$1: ').replace(/,(?=\w+: )/g, ', ');
const js = `/*
  대통령 임기별 서울 아파트 매매가격지수 변화 (단위: %)
  출처: 한국부동산원 부동산통계정보시스템(R-ONE), 전국주택가격동향조사 (월) 매매가격지수_아파트, 서울
  자료 기간: ${keys[0].replace('-', '.')} ~ ${lastMonth.replace('-', '.')}. data/build-term-data.mjs 로 생성.
  규칙: 시작 지수 = 취임한 달의 직전 달, 끝 지수 = 직무가 끝난 달의 직전 달(권한대행 기간 제외).
  연평균 = (끝 ÷ 시작)^(12 ÷ 개월 수) − 1. 임기 구분은 시기를 나누는 기준일 뿐 원인을 뜻하지 않습니다.
*/
const SEOUL_TERM_DATA = {
  source: '한국부동산원 R-ONE, (월) 매매가격지수_아파트 (서울)',
  lastMonth: '${lastMonth}',
  terms: [
${terms.map((t) => '    ' + fmt(t)).join(',\n')}
  ],
  overall: ${fmt(overall)}
};
`;
fs.writeFileSync(path.join(here, 'seoul-term-prices.js'), js);
console.log({ firstMonth: keys[0], lastMonth, count: keys.length });
console.table([...terms, overall].map((t) => ({ name: t.name, start: t.startMonth + ' ' + t.startIndex, end: t.endMonth + ' ' + t.endIndex, months: t.months, cumulative: t.cumulative, annual: t.annual })));
