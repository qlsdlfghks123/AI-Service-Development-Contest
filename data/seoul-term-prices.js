/*
  대통령 임기별 서울 아파트 매매가격지수 변화 (단위: %)
  출처: 한국부동산원 부동산통계정보시스템(R-ONE), 전국주택가격동향조사 (월) 매매가격지수_아파트, 서울
  자료 기간: 2012.12 ~ 2026.10. data/build-term-data.mjs 로 생성.
  규칙: 시작 지수 = 취임한 달의 직전 달, 끝 지수 = 직무가 끝난 달의 직전 달(권한대행 기간 제외).
  연평균 = (끝 ÷ 시작)^(12 ÷ 개월 수) − 1. 임기 구분은 시기를 나누는 기준일 뿐 원인을 뜻하지 않습니다.
*/
const SEOUL_TERM_DATA = {
  source: '한국부동산원 R-ONE, (월) 매매가격지수_아파트 (서울)',
  lastMonth: '2026-10',
  terms: [
    {name: "박근혜", period: "2013.2.25 ~ 2017.3.10", ongoing: false, startMonth: "2013-01", endMonth: "2017-02", months: 49, startIndex: 65.06, endIndex: 72.69, cumulative: 11.7, annual: 2.8},
    {name: "문재인", period: "2017.5.10 ~ 2022.5.9", ongoing: false, startMonth: "2017-04", endMonth: "2022-04", months: 60, startIndex: 73.01, endIndex: 92.26, cumulative: 26.4, annual: 4.8},
    {name: "윤석열", period: "2022.5.10 ~ 2025.4.4", ongoing: false, startMonth: "2022-04", endMonth: "2025-03", months: 35, startIndex: 92.26, endIndex: 88.26, cumulative: -4.3, annual: -1.5},
    {name: "이재명", period: "2025.6.4 ~ 진행 중", ongoing: true, startMonth: "2025-05", endMonth: "2026-10", months: 17, startIndex: 89.03, endIndex: 103.64, cumulative: 16.4, annual: 11.3}
  ],
  overall: {name: "전체", period: "2013.1 ~ 2026.10", ongoing: false, startMonth: "2013-01", endMonth: "2026-10", months: 165, startIndex: 65.06, endIndex: 103.64, cumulative: 59.3, annual: 3.4}
};
