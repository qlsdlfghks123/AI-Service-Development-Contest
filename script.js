/*
  내 집 마련 기간 계산기 - 핵심 기능 (직접 작성)
  계산, 검증, 렌더링, 저장은 모두 이 파일의 함수가 처리합니다.
  라이브러리 없이 HTML, CSS, JavaScript만 사용합니다.
*/
'use strict';

// ===== 상수 =====
const MAX_YEARS = 50;                          // 최대 계산 기간(년)
const STORAGE_KEY = 'homeCalc.lastInput';      // localStorage 저장 키
const BASE_YEAR = new Date().getFullYear();    // 계산 기준 연도(올해). 1년차 = 내년
const TABLE_ROWS = 10;                         // 연도별 표에서 처음에 보여 줄 줄 수
let lastCalcRaw = null;                        // 마지막으로 계산한 입력값(글자 그대로). 바뀌었는지 비교용
let lastValues = null;                         // 마지막으로 계산한 입력값(숫자). 거꾸로 계산과 습관 체크리스트가 씀

// 입력 칸 정보: id, 오류 문구에 쓸 이름(을/은 조사 포함), 필수 여부
const FIELDS = [
  { id: 'currentAsset', obj: '현재 보유 자산을', subj: '현재 보유 자산은', required: true },
  { id: 'monthlySaving', obj: '월 저축액을', subj: '월 저축액은', required: true },
  { id: 'targetPrice', obj: '목표 주택 가격을', subj: '목표 주택 가격은', required: true },
  { id: 'loanAmount', obj: '대출 가능 금액을', subj: '대출 가능 금액은', required: false },
  { id: 'riseRate', obj: '연 주택 가격 상승률을', subj: '연 주택 가격 상승률은', required: true, min: -20, max: 100 },
  { id: 'returnRate', obj: '연 저축 수익률을', subj: '연 저축 수익률은', required: true, max: 100 }
];

// ===== 1. 입력 검증 =====

// 입력 문자열을 숫자로 바꿉니다. 빈 값이면 null, 숫자가 아니면 NaN을 돌려줍니다.
function parseNumber(text) {
  const cleaned = text.trim().replace(/,/g, '');   // 앞뒤 공백과 천 단위 쉼표 제거
  if (cleaned === '') return null;                 // 분기: 빈 값
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return NaN; // 분기: 숫자 형식이 아님
  return Number(cleaned);
}

// 한 칸의 값을 검사해 오류 문구를 돌려줍니다. 문제가 없으면 빈 문자열입니다.
function getFieldError(field, value) {
  if (value === null) {
    return field.required ? field.obj + ' 입력하세요.' : '';   // 선택 항목은 빈 값 허용
  }
  if (Number.isNaN(value)) return field.subj + ' 숫자로 입력하세요. 예: 5,000';
  const min = field.min || 0;                          // 집값 상승률만 음수(하락)를 허용
  if (value < min) return field.subj + ' ' + min + ' 이상으로 입력하세요.';
  if (field.max !== undefined && value > field.max) return field.subj + ' ' + field.max + ' 이하로 입력하세요. 예: 3';
  if (field.id === 'targetPrice' && value <= 0) return '목표 주택 가격은 0보다 크게 입력하세요.';
  return '';
}

// 칸 아래에 오류 문구를 보이고 aria-invalid로 칸과 오류를 연결합니다.
function showFieldError(input, message) {
  const error = document.getElementById(input.id + '-err');
  input.setAttribute('aria-invalid', 'true');
  error.textContent = message;
  error.hidden = false;
}

// 칸의 오류 표시를 지웁니다.
function clearFieldError(input) {
  const error = document.getElementById(input.id + '-err');
  input.removeAttribute('aria-invalid');
  error.textContent = '';
  error.hidden = true;
}

// 모든 입력을 검사합니다. 결과: { isValid, values, raw, errorCount, firstInvalid }
function validateInputs() {
  const values = {};
  const raw = {};
  let errorCount = 0;
  let firstInvalid = null;

  FIELDS.forEach(function (field) {
    const input = document.getElementById(field.id);
    const value = parseNumber(input.value);
    const message = getFieldError(field, value);
    raw[field.id] = input.value.trim();
    clearFieldError(input);

    if (message) {                       // 분기: 오류가 있는 칸
      showFieldError(input, message);
      errorCount += 1;
      if (!firstInvalid) firstInvalid = input;
    } else {                             // 분기: 통과한 칸 (선택 항목 빈 값은 0)
      values[field.id] = value === null ? 0 : value;
    }
  });

  return { isValid: errorCount === 0, values: values, raw: raw, errorCount: errorCount, firstInvalid: firstInvalid };
}

// ===== 1-2. 입력 보조: 천 단위 콤마, 한글 단위 안내 =====

// 금액 입력 칸 id 목록 (만원 단위)
const MONEY_FIELDS = ['currentAsset', 'monthlySaving', 'targetPrice', 'loanAmount'];

// 숫자 글자에 천 단위 콤마를 넣습니다. 예: "1234567.5" → "1,234,567.5"
function addCommas(text) {
  const parts = text.split('.');
  const sign = parts[0].startsWith('-') ? '-' : '';
  const digits = parts[0].replace('-', '');
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + grouped + (parts.length > 1 ? '.' + parts[1] : '');
}

// 입력 중인 금액 칸에 콤마를 넣고, 커서가 같은 숫자 뒤에 머물도록 위치를 되돌립니다.
function formatAmountInput(input) {
  const raw = input.value;
  if (!/^-?[\d,]*(\.\d*)?$/.test(raw)) return;        // 분기: 숫자가 아닌 글자가 섞이면 그대로 둠(검증에서 안내)
  const caret = input.selectionStart;
  const digitsBefore = raw.slice(0, caret).replace(/,/g, '').length;
  const formatted = addCommas(raw.replace(/,/g, ''));
  input.value = formatted;

  let pos = 0;
  let count = 0;
  while (pos < formatted.length && count < digitsBefore) {
    if (formatted[pos] !== ',') count += 1;             // 콤마를 뺀 글자 수로 커서 위치를 셉니다
    pos += 1;
  }
  input.setSelectionRange(pos, pos);
}

// 금액 칸 아래에 "3억 2,000만원"처럼 한글 단위를 보여 줍니다. 비어 있으면 기본 안내로 되돌립니다.
function updateAmountHint(input) {
  const hint = document.getElementById(input.id + '-hint');
  const value = parseNumber(input.value);
  if (value === null || Number.isNaN(value) || value < 0) {
    hint.textContent = hint.dataset.default;            // 분기: 빈 값이나 잘못된 값
    hint.classList.remove('is-amount');
    return;
  }
  hint.textContent = formatMoney(value);
  hint.classList.add('is-amount');
}

// 코드에서 칸 값을 바꿀 때 사용합니다. 금액이면 콤마와 한글 단위까지 함께 갱신합니다.
function setFieldValue(id, value) {
  const input = document.getElementById(id);
  const text = String(value);
  input.value = MONEY_FIELDS.includes(id) ? addCommas(text.replace(/,/g, '')) : text;
  if (MONEY_FIELDS.includes(id)) updateAmountHint(input);
}

// 모든 금액 칸의 한글 단위 안내를 다시 그립니다. (복원, 초기화 뒤)
function refreshAmountHints() {
  MONEY_FIELDS.forEach(function (id) {
    updateAmountHint(document.getElementById(id));
  });
}

// 칸에 입력할 때마다: 금액 칸은 콤마와 한글 단위를 갱신하고, 오류가 고쳐졌으면 바로 지웁니다.
function handleFieldInput(event) {
  const input = event.target;
  const field = FIELDS.find(function (f) { return f.id === input.id; });
  if (!field) return;
  if (MONEY_FIELDS.includes(input.id)) {
    formatAmountInput(input);
    updateAmountHint(input);
  }
  if (input.getAttribute('aria-invalid') === 'true' && getFieldError(field, parseNumber(input.value)) === '') {
    clearFieldError(input);                             // 분기: 오류였던 칸이 올바른 값이 됨
  }
  if (lastCalcRaw) markResultFresh(isSameAsLastCalc()); // 분기: 이미 결과가 있으면 최신 여부 표시
  syncPresetChips();
}

// ===== 2. 계산 =====

// 연 단위로 반복하며 목표 달성 연도를 찾습니다. 결과: { status, years, price, asset, loan, rows }
function calculateYears(values) {
  const rise = values.riseRate / 100;
  const rate = values.returnRate / 100;
  const loan = values.loanAmount;
  let price = values.targetPrice;
  let asset = values.currentAsset;
  const rows = [];

  // 분기: 시작 시점에 이미 달성
  if (asset + loan >= price) {
    return { status: 'already', years: 0, price: price, asset: asset, loan: loan, rows: rows };
  }

  for (let year = 1; year <= MAX_YEARS; year++) {
    price = price * (1 + rise);                              // 주택 가격 상승
    asset = asset * (1 + rate) + values.monthlySaving * 12;   // 수익률 적용 후 1년치 저축 더하기
    const shortage = Math.max(0, price - (asset + loan));
    rows.push({ year: year, price: price, asset: asset, shortage: shortage });

    // 분기: 자산 + 대출 가능 금액이 주택 가격 이상이면 그 해로 확정
    if (asset + loan >= price) {
      return { status: 'achieved', years: year, price: price, asset: asset, loan: loan, rows: rows };
    }
  }
  // 분기: 50년 안에 달성하지 못함
  return { status: 'impossible', years: null, price: price, asset: asset, loan: loan, rows: rows };
}

// 만원 단위 금액을 "3억 2,000만원" 형태의 글자로 바꿉니다.
function formatMoney(manwon) {
  const total = Math.round(manwon);
  const eok = Math.floor(total / 10000);
  const man = total % 10000;
  if (total === 0) return '0원';
  if (eok === 0) return man.toLocaleString('ko-KR') + '만원';   // 1억 미만
  if (man === 0) return eok.toLocaleString('ko-KR') + '억원';    // 딱 떨어지는 억
  return eok.toLocaleString('ko-KR') + '억 ' + man.toLocaleString('ko-KR') + '만원';
}

// ===== 3. 결과 표시 =====

// 결과 상태별 안내 문구를 만듭니다. (status: 위 한 줄, when: 달성 연도 줄, basis: 명세 기준 시점)
function getResultMessage(result) {
  if (result.status === 'already') {
    return { status: '이미 목표 금액을 보유하고 있습니다', when: BASE_YEAR + '년 현재 바로 구매 가능',
      basis: BASE_YEAR + '년 현재 기준',
      text: '지금 자산과 대출 가능 금액만으로 목표 주택을 살 수 있습니다. 소요 기간은 0년입니다.' };
  }
  if (result.status === 'achieved') {
    const goalYear = BASE_YEAR + result.years;
    return { status: '목표까지 예상 소요 기간', when: goalYear + '년 목표 달성 예상',
      basis: goalYear + '년 기준 (' + result.years + '년 뒤)',
      text: '' };                                      // 달성 연도 줄과 같은 내용이라 설명 문장은 생략
  }
  const gap = result.price - (result.asset + result.loan);
  return { status: MAX_YEARS + '년 안에 달성하기 어렵습니다', when: (BASE_YEAR + MAX_YEARS) + '년까지 달성하지 못함',
    basis: (BASE_YEAR + MAX_YEARS) + '년 기준 (' + MAX_YEARS + '년 뒤)',
    text: MAX_YEARS + '년 뒤에도 ' + formatMoney(gap) + '이 부족합니다. 월 저축액을 늘리거나 목표 주택 가격을 조정해 다시 계산해 보세요.' };
}

// 소요 기간을 "약 18년"처럼 숫자를 크게 그립니다. 글자만 넣으므로 HTML 삽입 위험이 없습니다.
function renderYearsFigure(result) {
  const el = document.getElementById('resultTitle');
  const parts = { already: ['', '0', '년'], achieved: ['약 ', String(result.years), '년'], impossible: ['', String(MAX_YEARS), '년 초과'] };
  const texts = parts[result.status];
  const classes = ['result-key__pre', 'result-key__num', 'result-key__unit'];
  el.replaceChildren();
  texts.forEach(function (text, i) {
    if (!text) return;                                 // 분기: "약"이 없는 상태
    const span = document.createElement('span');
    span.className = classes[i];
    span.textContent = text;
    el.appendChild(span);
  });
  el.hidden = false;
}

// 목표 시점의 금액 명세(주택 가격, 자산, 대출, 구매 가능 금액, 여유 또는 부족)를 채웁니다.
function renderStatement(result, basisText) {
  const budget = result.asset + result.loan;
  const gap = budget - result.price;
  document.getElementById('resultBasis').textContent = basisText;
  document.getElementById('factPrice').textContent = formatMoney(result.price);
  document.getElementById('factAsset').textContent = formatMoney(result.asset);
  document.getElementById('factLoan').textContent = formatMoney(result.loan);
  document.getElementById('factBudget').textContent = formatMoney(budget);
  document.getElementById('factGapLabel').textContent = gap >= 0 ? '목표 달성 후 여유 금액' : '부족 금액';
  document.getElementById('factGap').textContent = (gap >= 0 ? '+' : '−') + formatMoney(Math.abs(gap));
  document.getElementById('factGap').dataset.tone = gap >= 0 ? 'good' : 'bad';
  document.getElementById('resultFacts').hidden = false;
}

// 계산 결과를 결과 카드에 표시합니다. live가 false면(슬라이더를 끄는 중) 읽어 주기와 모션을 잠시 멈춥니다.
function renderResult(result, live) {
  const card = document.getElementById('resultCard');
  const message = getResultMessage(result);

  document.getElementById('resultBody').setAttribute('aria-live', live === false ? 'off' : 'polite');
  card.dataset.state = result.status;
  document.getElementById('resultLabel').textContent = message.status;
  renderYearsFigure(result);
  document.getElementById('resultYear').textContent = message.when;
  document.getElementById('resultYear').hidden = false;
  document.getElementById('resultText').textContent = message.text;
  document.getElementById('resultText').hidden = message.text === '';
  renderStatement(result, message.basis);

  if (live !== false) playResultUpdate();
}

// 결과가 바뀔 때 결과 글자를 한 번 부드럽게 나타냅니다. 모션 감소 설정이면 건너뜁니다.
function playResultUpdate() {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) return;                                  // 분기: 사용자가 움직임 줄이기를 켬
  document.getElementById('resultBody').animate(
    [{ opacity: 0.35, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
    { duration: 320, easing: 'cubic-bezier(.22, 1, .36, 1)' }
  );
}

// 지금(올해) 기준 달성률과 부족 금액을 보여 줍니다. 달성률 = (현재 자산 + 대출 가능 금액) ÷ 목표 주택 가격
function renderProgress(values) {
  const budget = values.currentAsset + values.loanAmount;
  const ratio = Math.min(1, budget / values.targetPrice);
  const percent = ratio * 100;
  const text = percent >= 100 ? '100%' : percent < 1 ? percent.toFixed(1) + '%' : Math.floor(percent) + '%';
  const gap = values.targetPrice - budget;
  document.getElementById('progressRate').textContent = text;
  document.getElementById('progressFill').style.width = (ratio * 100).toFixed(1) + '%';
  document.getElementById('progressGap').textContent = gap > 0
    ? '목표 ' + formatMoney(values.targetPrice) + ' 중 ' + formatMoney(budget) + ' 확보'
    : '지금 자산과 대출 가능 금액으로 목표 가격을 모두 마련했습니다.';
  document.getElementById('resultProgress').hidden = false;
}

// ===== 3-1. 거꾸로 계산: 목표 기간 안에 사려면 필요한 월 저축액 =====

// 월 저축액이 monthly(만원)일 때 years년 안에 목표를 이루는지 확인합니다.
function reachesWithin(values, monthly, years) {
  const result = calculateYears(Object.assign({}, values, { monthlySaving: monthly }));
  return result.status !== 'impossible' && result.years <= years;
}

// years년 안에 목표를 이루는 가장 작은 월 저축액(만원, 정수)을 찾습니다. 저축액이 클수록 빨라지므로 반씩 좁혀 찾습니다.
function findNeededSaving(values, years) {
  let high = Math.max(10, Math.ceil(values.monthlySaving));
  while (!reachesWithin(values, high, years)) {
    high *= 2;                                          // 분기: 아직 모자라면 위쪽 한계를 두 배로
    if (high > 10000000) return null;                   // 분기: 비현실적인 금액 (안전장치)
  }
  let low = 0;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (reachesWithin(values, mid, years)) high = mid; else low = mid + 1;
  }
  return low;
}

// 고른 목표 기간(년)을 읽습니다.
function getReverseYears() {
  return Number(document.querySelector('input[name="reverseYears"]:checked').value);
}

// 거꾸로 계산 상자를 그립니다. 이미 살 수 있으면 숨깁니다.
function renderReverse(values, result) {
  const box = document.getElementById('reverse');
  if (result.status === 'already') { box.hidden = true; return; }   // 분기: 지금 바로 구매 가능
  const years = getReverseYears();
  const needed = findNeededSaving(values, years);
  const amount = document.getElementById('reverseAmount');
  const diff = document.getElementById('reverseDiff');
  const apply = document.getElementById('reverseApply');
  document.getElementById('reverseWhen').textContent = years + '년 안에 사려면 · ' + (BASE_YEAR + years) + '년';
  amount.replaceChildren('월');
  if (needed === null) {                               // 분기: 계산 범위를 넘음
    amount.append(' 계산 범위 초과');
    diff.textContent = '목표 가격이나 기간을 조정해 보세요.';
    apply.disabled = true;
  } else {
    const strong = document.createElement('strong');
    strong.textContent = formatMoney(needed);
    amount.appendChild(strong);
    const gap = needed - values.monthlySaving;
    diff.textContent = gap > 0 ? '지금보다 월 ' + formatMoney(gap) + ' 더 모아야 합니다'
      : gap < 0 ? '지금보다 월 ' + formatMoney(-gap) + ' 덜 모아도 됩니다'
      : '지금 저축액이 딱 맞습니다';
    apply.disabled = gap === 0;
    apply.dataset.monthly = String(needed);
  }
  box.hidden = false;
}

// 목표 기간을 바꾸면 마지막 계산값으로 다시 그립니다.
function handleReverseYears() {
  if (lastValues) renderReverse(lastValues, calculateYears(lastValues));
}

// "이 저축액으로 계산": 월 저축액 칸을 바꾸고 다시 계산합니다.
function applyReverseSaving() {
  const monthly = document.getElementById('reverseApply').dataset.monthly;
  setFieldValue('monthlySaving', monthly);
  runCalculation({ moveFocus: false });
  document.getElementById('reverseApply').focus();   // 버튼이 비활성으로 바뀌어도 포커스는 상자 안에 둠
}

// 결과가 지금 입력값 기준인지(최신) 이전 입력값 기준인지 알려 줍니다.
function markResultFresh(isFresh) {
  const card = document.getElementById('resultCard');
  const note = document.getElementById('resultFreshness');
  card.dataset.stale = String(!isFresh);
  note.textContent = isFresh ? '현재 입력값 기준' : '입력값이 바뀌었습니다. 다시 계산해 주세요';
  note.hidden = false;
}

// 입력칸의 지금 값이 마지막으로 계산한 값과 같은지 확인합니다.
function isSameAsLastCalc() {
  if (!lastCalcRaw) return true;
  return FIELDS.every(function (field) {
    return document.getElementById(field.id).value.trim() === lastCalcRaw[field.id];
  });
}

// 결과 카드를 처음 상태로 되돌립니다.
function renderEmptyResult() {
  const card = document.getElementById('resultCard');
  card.dataset.state = 'empty';
  document.getElementById('resultLabel').textContent = '목표까지 예상 소요 기간';
  document.getElementById('resultTitle').hidden = true;
  document.getElementById('resultYear').hidden = true;
  document.getElementById('resultText').textContent = '조건을 입력하고 계산하기를 누르면 여기에 결과가 나옵니다.';
  document.getElementById('resultText').hidden = false;
  document.getElementById('resultFacts').hidden = true;
  document.getElementById('resultProgress').hidden = true;
  document.getElementById('reverse').hidden = true;
  document.getElementById('resultFreshness').hidden = true;
  card.dataset.stale = 'false';
  lastCalcRaw = null;
  lastValues = null;
}

// 표에 안내 문구 한 줄만 넣습니다. (계산 전, 이미 달성)
function renderTableMessage(text) {
  const body = document.getElementById('yearTableBody');
  const row = document.createElement('tr');
  const cell = document.createElement('td');
  row.className = 'year-table__empty';
  cell.colSpan = 4;
  cell.textContent = text;
  row.appendChild(cell);
  body.replaceChildren(row);
  document.getElementById('yearTableMore').hidden = true;
}

// 만원 단위 금액을 표에 쓸 억원 글자로 바꿉니다. 예: 73920 → "7.39"
function formatEok(manwon) {
  return (manwon / 10000).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// 표의 한 줄을 만듭니다. 달성한 해는 색과 함께 "달성" 글자로도 표시합니다.
function createYearRow(row, loan, isGoal) {
  const tr = document.createElement('tr');
  const th = document.createElement('th');
  th.scope = 'row';
  th.textContent = String(BASE_YEAR + row.year);
  tr.appendChild(th);
  [formatEok(row.price), formatEok(row.asset + loan), isGoal ? '달성' : formatEok(row.shortage)].forEach(function (text) {
    const td = document.createElement('td');
    td.textContent = text;
    tr.appendChild(td);
  });
  if (isGoal) tr.className = 'is-goal';
  return tr;
}

// 처음에 보여 줄 10년을 고릅니다. 달성하면 달성 직전 10년, 50년 안에 못 하면 처음 10년
function getShortRows(result) {
  return result.status === 'achieved' ? result.rows.slice(-TABLE_ROWS) : result.rows.slice(0, TABLE_ROWS);
}

// 연도별 표를 그립니다. 10년만 보여 주고, 버튼을 누르면 전체를 펼칩니다.
function renderYearTable(result) {
  const more = document.getElementById('yearTableMore');
  if (result.rows.length === 0) {                     // 분기: 시작 시점에 이미 달성
    renderTableMessage('이미 목표 금액을 보유하고 있어 표로 보여 줄 연도가 없습니다.');
    return;
  }
  const isOpen = more.getAttribute('aria-expanded') === 'true';
  const rows = isOpen ? result.rows : getShortRows(result);
  const body = document.getElementById('yearTableBody');
  body.replaceChildren.apply(body, rows.map(function (row) {
    return createYearRow(row, result.loan, result.status === 'achieved' && row.year === result.years);
  }));
  more.hidden = result.rows.length <= TABLE_ROWS;
  more.textContent = isOpen ? '10년만 보기' : '전체 연도별 전망 보기 (' + result.rows.length + '년)';
}

// "전체 연도별 전망 보기" 버튼: 표를 펼치거나 접습니다.
function toggleYearTable() {
  const more = document.getElementById('yearTableMore');
  more.setAttribute('aria-expanded', String(more.getAttribute('aria-expanded') !== 'true'));
  renderYearTable(lastChart.result);
}

// ===== 3-2. 연도별 추이 선 그래프 (SVG를 직접 그림, 라이브러리 없음) =====

const SVG_NS = 'http://www.w3.org/2000/svg';
let lastChart = null;                                  // 창 크기가 바뀌면 다시 그리기 위해 마지막 데이터 보관

// 그래프에 쓸 점 목록을 만듭니다. 0년차(현재) + 계산된 연도들
function buildChartSeries(result, values) {
  const start = { year: 0, price: values.targetPrice, asset: values.currentAsset };
  return [start].concat(result.rows).map(function (row) {
    return { year: row.year, price: row.price, asset: row.asset, budget: row.asset + result.loan };
  });
}

// 축 눈금 간격을 1, 2, 5 × 10ⁿ 형태의 보기 좋은 값으로 고릅니다.
function getNiceStep(max, count) {
  const rough = max / count;
  const power = Math.pow(10, Math.floor(Math.log10(rough)));
  const steps = [1, 2, 5, 10].map(function (k) { return k * power; });
  return steps.find(function (s) { return s >= rough; });
}

// 축 글자: 1억 이상은 "12억", 미만은 "5,000만"
function formatAxisMoney(manwon) {
  if (manwon >= 10000) return (Math.round(manwon / 1000) / 10).toLocaleString('ko-KR') + '억';
  return Math.round(manwon).toLocaleString('ko-KR') + '만';
}

// SVG 요소 하나를 속성과 함께 만듭니다.
function createSvgEl(tag, attrs, text) {
  const el = document.createElementNS(SVG_NS, tag);
  Object.keys(attrs).forEach(function (key) { el.setAttribute(key, attrs[key]); });
  if (text !== undefined) el.textContent = text;
  return el;
}

// 그래프 크기와 좌표 변환 함수를 만듭니다. 목표 지점이 오른쪽 끝에 붙지 않도록 x축 끝에 여유를 둡니다.
function getChartFrame(seriesList, width) {
  const height = width < 520 ? 320 : 420;
  const pad = { left: 60, right: 20, top: 64, bottom: 40 };    // 위쪽은 목표 표시 글자 자리
  const lastYear = Math.max(1, Math.max.apply(null, seriesList.map(function (s) { return s[s.length - 1].year; })));
  const endYear = lastYear + Math.max(1, Math.round(lastYear * 0.1));
  const all = [].concat.apply([], seriesList);
  const maxValue = Math.max.apply(null, all.map(function (p) { return Math.max(p.price, p.budget); }));
  const step = getNiceStep(maxValue, 5);
  const top = Math.ceil((maxValue * 1.08) / step) * step;   // 위쪽에도 글자 자리를 조금 남김
  return {
    width: width, height: height, pad: pad, step: step, top: top, lastYear: lastYear, endYear: endYear,
    x: function (year) { return pad.left + (year / endYear) * (width - pad.left - pad.right); },
    y: function (value) { return pad.top + (1 - value / top) * (height - pad.top - pad.bottom); }
  };
}

// 가로 눈금선·금액과 아래쪽 연도를 그립니다. 목표를 달성하는 해는 굵게, 겹치는 연도는 뺍니다.
function drawChartAxes(svg, f, goalYear) {
  for (let v = 0; v <= f.top; v += f.step) {
    svg.appendChild(createSvgEl('line', { class: 'chart__grid', x1: f.pad.left, x2: f.width - f.pad.right, y1: f.y(v), y2: f.y(v) }));
    svg.appendChild(createSvgEl('text', { class: 'chart__tick', x: f.pad.left - 12, y: f.y(v), 'text-anchor': 'end', 'dominant-baseline': 'middle' }, v === 0 ? '0억' : formatAxisMoney(v)));
  }
  const every = [1, 2, 5, 10, 20].find(function (n) { return f.x(n) - f.x(0) >= 64; }) || 20;
  for (let year = 0; year <= f.lastYear; year += every) {
    if (goalYear && Math.abs(f.x(year) - f.x(goalYear)) < 52) continue;
    svg.appendChild(createSvgEl('text', { class: 'chart__tick', x: f.x(year), y: f.height - 10, 'text-anchor': 'middle' }, String(BASE_YEAR + year)));
  }
  if (goalYear) svg.appendChild(createSvgEl('text', { class: 'chart__tick chart__tick--goal', x: f.x(goalYear), y: f.height - 10, 'text-anchor': 'middle' }, String(BASE_YEAR + goalYear)));
}

// 점 목록의 한 값(price, budget, asset)을 선으로 그립니다.
function drawChartLine(svg, f, series, key, className) {
  const d = series.map(function (p, i) {
    return (i === 0 ? 'M' : 'L') + f.x(p.year).toFixed(1) + ' ' + f.y(p[key]).toFixed(1);
  }).join('');
  svg.appendChild(createSvgEl('path', { class: 'chart__line ' + className, d: d }));
}

// 주택 가격 선과 구매 가능 금액 선 사이(부족 구간)를 옅게 칠합니다.
function drawShortfallArea(svg, f, series) {
  const top = series.map(function (p) { return f.x(p.year).toFixed(1) + ',' + f.y(p.price).toFixed(1); });
  const bottom = series.slice().reverse().map(function (p) { return f.x(p.year).toFixed(1) + ',' + f.y(Math.min(p.budget, p.price)).toFixed(1); });
  svg.appendChild(createSvgEl('polygon', { class: 'chart__gap', points: top.concat(bottom).join(' ') }));
}

// 색칠한 곳이 넉넉하면 그 안에 "부족한 금액"이라고 적습니다.
function drawShortfallText(svg, f, series) {
  const p = series[Math.floor(series.length / 4)];
  if (f.y(p.budget) - f.y(p.price) < 44 || f.x(p.year) < f.pad.left + 50) return;
  svg.appendChild(createSvgEl('text', { class: 'chart__gap-text', x: f.x(p.year), y: (f.y(p.price) + f.y(p.budget)) / 2, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, '부족한 금액'));
}

// 바꾸기 전 조건의 달성 연도를 회색 점선으로 그립니다.
function drawBaseMarker(svg, f, point) {
  const x = f.x(point.year);
  const toLeft = x > f.width * 0.6;
  svg.appendChild(createSvgEl('line', { class: 'chart__goal-line chart__goal-line--base', x1: x, x2: x, y1: f.y(point.budget), y2: f.height - f.pad.bottom }));
  svg.appendChild(createSvgEl('text', { class: 'chart__base-text', x: toLeft ? x - 8 : x + 8, y: f.height - f.pad.bottom - 12, 'text-anchor': toLeft ? 'end' : 'start' }, '기존 ' + (BASE_YEAR + point.year)));
}

// 목표 달성 지점: 큰 점, 아래로 내린 점선, 위쪽의 "목표 달성 · 8년" 글자 상자
function drawGoalMarker(svg, f, point) {
  const x = f.x(point.year);
  const y = f.y(point.budget);
  const text = '목표 달성 · ' + point.year + '년';
  const width = text.length * 11 + 32;
  const left = Math.min(Math.max(x - width / 2, f.pad.left), f.width - width);   // 그래프 밖으로 나가지 않게
  svg.appendChild(createSvgEl('line', { class: 'chart__goal-line', x1: x, x2: x, y1: y, y2: f.height - f.pad.bottom }));
  svg.appendChild(createSvgEl('circle', { class: 'chart__goal-dot', cx: x, cy: y, r: 10 }));
  svg.appendChild(createSvgEl('rect', { class: 'chart__goal-bg', x: left, y: y - 62, width: width, height: 42, rx: 21 }));
  svg.appendChild(createSvgEl('text', { class: 'chart__goal-text', x: left + width / 2, y: y - 40, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, text));
}

// 그래프 대신 안내 문구만 보여 줍니다. (계산 전, 이미 달성)
function renderChartMessage(text) {
  const empty = document.createElement('p');
  empty.className = 'chart__empty';
  empty.textContent = text;
  document.getElementById('chartCanvas').replaceChildren(empty);
  document.getElementById('chartReadout').hidden = true;
  document.getElementById('chartKeyBase').hidden = true;
  document.getElementById('chartGoal').hidden = true;
  lastChart = null;
}

// 기준 조건과 지금 조건이 다르면 기준 조건의 점 목록을 돌려줍니다. (같으면 null)
function getBaselineSeries(values, lastYear) {
  if (!baseline || baseline.result.rows.length === 0) return null;
  const same = FIELDS.every(function (field) { return baseline.values[field.id] === values[field.id]; });
  if (same) return null;
  const series = buildChartSeries(baseline.result, baseline.values);
  if (baseline.result.status !== 'impossible') return series;
  return series.filter(function (p) { return p.year <= lastYear; });   // 50년치 선 때문에 지금 그래프가 눌리지 않게
}

// 스크린리더용 그래프 요약 문장
function getChartSummary(result, series) {
  const last = series[series.length - 1];
  const head = result.status === 'achieved' ? (BASE_YEAR + last.year) + '년에 두 선이 만나 목표를 달성합니다. '
    : MAX_YEARS + '년 동안 구매 가능 금액이 주택 가격에 닿지 않습니다. ';
  return '연도별 예상 그래프. ' + head + '현재 주택 가격 ' + formatMoney(series[0].price) + ', 현재 구매 가능 금액 '
    + formatMoney(series[0].budget) + '. 연도별 숫자는 아래 표에 있습니다.';
}

// 연도별 추이 그래프를 그립니다. 표와 같은 계산 결과(result.rows)만 사용합니다.
function renderProjectionChart(result, values) {
  if (result.rows.length === 0) {                      // 분기: 시작 시점에 이미 달성
    renderChartMessage('이미 목표 금액을 보유하고 있어 그래프로 보여 줄 기간이 없습니다.');
    return;
  }
  const canvas = document.getElementById('chartCanvas');
  const series = buildChartSeries(result, values);
  const baseSeries = getBaselineSeries(values, series[series.length - 1].year);
  const f = getChartFrame(baseSeries ? [series, baseSeries] : [series], canvas.clientWidth || 640);
  const svg = createSvgEl('svg', { class: 'chart__svg', viewBox: '0 0 ' + f.width + ' ' + f.height, width: f.width, height: f.height, role: 'img', 'aria-label': getChartSummary(result, series) });

  drawChartAxes(svg, f, result.status === 'achieved' ? result.years : null);
  drawShortfallArea(svg, f, series);
  drawShortfallText(svg, f, series);
  if (baseSeries) drawChartLine(svg, f, baseSeries, 'budget', 'chart__line--base');
  if (result.loan > 0) drawChartLine(svg, f, series, 'asset', 'chart__line--asset');
  drawChartLine(svg, f, series, 'price', 'chart__line--price');
  drawChartLine(svg, f, series, 'budget', 'chart__line--budget');
  if (baseSeries && baseline.result.status === 'achieved') drawBaseMarker(svg, f, baseSeries[baseSeries.length - 1]);
  if (result.status === 'achieved') drawGoalMarker(svg, f, series[series.length - 1]);
  svg.appendChild(createSvgEl('line', { class: 'chart__cursor', id: 'chartCursor', x1: 0, x2: 0, y1: f.pad.top, y2: f.height - f.pad.bottom, visibility: 'hidden' }));

  document.getElementById('chartKeyAsset').hidden = result.loan <= 0;
  document.getElementById('chartKeyBase').hidden = !baseSeries;
  document.getElementById('chartGoalYear').textContent = result.status === 'achieved' ? (BASE_YEAR + result.years) + '년' : MAX_YEARS + '년 초과';
  document.getElementById('chartGoal').hidden = false;
  canvas.replaceChildren(svg);
  lastChart = { result: result, values: values, series: series, frame: f };
}

// 마우스를 그래프 위에서 움직이면 가장 가까운 해의 값을 보여 줍니다. (키보드 사용자는 아래 표로 같은 값 확인)
function handleChartPointer(event) {
  if (!lastChart) return;
  const f = lastChart.frame;
  const box = event.currentTarget.getBoundingClientRect();
  const ratio = (event.clientX - box.left - f.pad.left) / (f.width - f.pad.left - f.pad.right);
  const year = Math.max(0, Math.min(lastChart.series[lastChart.series.length - 1].year, Math.round(ratio * f.endYear)));
  const point = lastChart.series.find(function (p) { return p.year === year; });
  const cursor = document.getElementById('chartCursor');
  const readout = document.getElementById('chartReadout');
  if (!point || !cursor) return;
  cursor.setAttribute('x1', f.x(year));
  cursor.setAttribute('x2', f.x(year));
  cursor.setAttribute('visibility', 'visible');
  readout.textContent = (year === 0 ? '현재 (' + BASE_YEAR + ')' : year + '년차 (' + (BASE_YEAR + year) + ')')
    + '  ·  주택 가격 ' + formatMoney(point.price) + '  ·  구매 가능 금액 ' + formatMoney(point.budget);
  readout.hidden = false;
}

// 마우스가 그래프를 벗어나면 안내 줄과 세로선을 숨깁니다.
function hideChartPointer() {
  const cursor = document.getElementById('chartCursor');
  if (cursor) cursor.setAttribute('visibility', 'hidden');
  document.getElementById('chartReadout').hidden = true;
}

// 창 크기가 바뀌면 같은 데이터로 그래프를 다시 그립니다.
function redrawChartOnResize() {
  if (lastChart) renderProjectionChart(lastChart.result, lastChart.values);
}

// ===== 3-3. 실시간 시뮬레이션 (슬라이더) =====
// 슬라이더는 계산기 입력칸 값을 직접 바꾸고 같은 runCalculation()으로 다시 계산합니다.

const SIM_CONTROLS = [
  { id: 'simMonthly', field: 'monthlySaving', max: 1000, step: 10 },
  { id: 'simRise', field: 'riseRate', min: -5, max: 10, step: 0.1, limit: 100 },
  { id: 'simReturn', field: 'returnRate', max: 10, step: 0.1, limit: 100 }
];
let baseline = null;                                   // 마지막으로 직접 계산한 결과와 조건

// 슬라이더 값을 화면용 글자로 바꿉니다. 월 저축액은 "300만원", 비율은 "3.0%"
function formatSimValue(control, value) {
  return control.field === 'monthlySaving' ? formatMoney(value) : Number(value).toFixed(1) + '%';
}

// 슬라이더 옆 값 글자와 보조 기술용 설명(aria-valuetext)을 갱신합니다.
function updateSliderLabel(control, value) {
  const text = formatSimValue(control, value);
  document.getElementById(control.id + 'Out').textContent = text;
  const slider = document.getElementById(control.id);
  slider.setAttribute('aria-valuetext', text);
  slider.style.setProperty('--fill', ((value - slider.min) / (slider.max - slider.min)) * 100 + '%');   // 손잡이 왼쪽을 색으로 채움
}

// 계산기 값에 맞춰 슬라이더 위치와 최대값을 맞추고 켭니다. 입력값이 기본 최대보다 크면 범위를 늘립니다.
function syncSliders(values) {
  SIM_CONTROLS.forEach(function (control) {
    const slider = document.getElementById(control.id);
    const value = values[control.field];
    const wanted = Math.max(control.max, Math.ceil((value * 1.5) / (control.step * 10)) * control.step * 10);
    const max = control.limit ? Math.min(control.limit, wanted) : wanted;   // 비율은 검증 상한(100%)을 넘지 않게
    const min = Math.min(control.min || 0, Math.floor(value));
    slider.min = String(min);
    slider.max = String(max);
    slider.value = String(value);
    slider.disabled = false;
    updateSliderLabel(control, value);
    document.getElementById(control.id + 'Min').textContent = formatSimValue(control, min);
    document.getElementById(control.id + 'Max').textContent = formatSimValue(control, max);
  });
  document.getElementById('simIntro').textContent = '슬라이더를 움직이면 위 결과와 그래프, 표가 바로 바뀝니다.';
}

// 직접 계산한 조건을 비교 기준으로 저장하고 슬라이더를 그 값에 맞춥니다.
function setBaseline(result, values) {
  baseline = { result: result, values: Object.assign({}, values) };
  syncSliders(values);
}

// 기준 대비 바뀐 기간을 문장으로 만듭니다. tone: 'better'(단축) / 'worse'(증가) / 'same'
function getYearsDiffText(base, current) {
  const baseOk = base.status !== 'impossible';
  const currentOk = current.status !== 'impossible';
  if (baseOk && currentOk) {
    const diff = current.years - base.years;
    if (diff < 0) return { text: (-diff) + '년 단축', tone: 'better' };
    if (diff > 0) return { text: diff + '년 증가', tone: 'worse' };
    return { text: '변화 없음', tone: 'same' };
  }
  if (!baseOk && currentOk) return { text: '50년 안에 달성 가능해짐', tone: 'better' };
  if (baseOk && !currentOk) return { text: '50년 안에 달성하기 어려워짐', tone: 'worse' };
  return { text: '여전히 50년 초과', tone: 'same' };
}

// 소요 기간을 짧은 글자로: "약 18년", "0년", "50년 초과"
function getYearsLabel(result) {
  if (result.status === 'impossible') return MAX_YEARS + '년 초과';
  return result.status === 'already' ? '0년' : '약 ' + result.years + '년';
}

// 달성 연도를 괄호 글자로: " (2056년)", 달성 불가면 빈 글자
function getGoalYearText(result) {
  return result.status === 'impossible' ? '' : ' (' + (BASE_YEAR + result.years) + '년)';
}

// 계산기 칸 값이 기준 조건과 모두 같은지 확인합니다.
function isAtBaseline() {
  return FIELDS.every(function (field) {
    const value = parseNumber(document.getElementById(field.id).value);
    return (value === null ? 0 : value) === baseline.values[field.id];
  });
}

// 비교 영역(기준 대비 단축·증가)을 그립니다.
function renderSimCompare(current) {
  if (!baseline) return;
  if (isAtBaseline()) {                                // 분기: 아직 조건을 바꾸지 않음 → 비교 숨김
    document.getElementById('simCompare').hidden = true;
    return;
  }
  const diff = getYearsDiffText(baseline.result, current);
  const delta = document.getElementById('simDelta');
  delta.textContent = diff.text;
  delta.dataset.tone = diff.tone;
  document.getElementById('simBase').textContent = '기존 ' + getYearsLabel(baseline.result) + getGoalYearText(baseline.result)
    + ' → 변경 ' + getYearsLabel(current) + getGoalYearText(current);
  document.getElementById('simCompare').hidden = false;
}

// 슬라이더를 움직이는 동안: 계산기 칸 값을 바꾸고 조용히(읽기·포커스 이동 없이) 다시 계산합니다.
function handleSliderInput(event) {
  const control = SIM_CONTROLS.find(function (c) { return c.id === event.target.id; });
  if (!control) return;
  const value = Number(event.target.value);
  setFieldValue(control.field, control.step < 1 ? value.toFixed(1).replace(/\.0$/, '') : value);
  updateSliderLabel(control, value);
  runCalculation({ moveFocus: false, live: false, baseline: false });
}

// 슬라이더를 놓으면 바뀐 결과를 한 번만 읽어 줍니다.
function handleSliderChange() {
  const delta = document.getElementById('simDelta').textContent;
  const years = document.getElementById('resultTitle').textContent;
  document.getElementById('simStatus').textContent = '예상 소요 기간 ' + years + ', 기준 대비 ' + delta;
  document.getElementById('resultBody').setAttribute('aria-live', 'polite');   // 다음 계산부터 다시 읽어 줌
}

// "기준 조건으로 되돌리기": 마지막으로 계산한 값으로 칸과 슬라이더를 돌려놓습니다.
function handleSimReset() {
  if (!baseline) return;
  SIM_CONTROLS.forEach(function (control) {
    setFieldValue(control.field, baseline.values[control.field]);
  });
  runCalculation({ moveFocus: false, baseline: true });
  document.getElementById('simStatus').textContent = '기준 조건으로 되돌렸습니다. 예상 소요 기간 ' + getYearsLabel(baseline.result);
}

// 초기화 버튼: 기준과 슬라이더를 처음 상태로 되돌립니다.
function clearSimulation() {
  baseline = null;
  SIM_CONTROLS.forEach(function (control) {
    document.getElementById(control.id).disabled = true;
  });
  document.getElementById('simCompare').hidden = true;
  document.getElementById('simIntro').textContent = '먼저 위 계산기에서 계산하면 슬라이더로 조건을 바꿔 볼 수 있습니다.';
}

// ===== 4. 저장과 복원 =====

// 마지막 입력값을 localStorage에 저장합니다. 저장소를 쓸 수 없으면 조용히 넘어갑니다.
function saveLastInput(raw) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
  } catch (error) {
    // 분기: 사생활 보호 모드 등으로 저장 실패 - 기능에는 영향 없음
  }
}

// 저장된 입력값을 칸에 채웁니다. 채웠으면 true, 저장값이 없거나 읽기 실패면 false.
function loadLastInput() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved) return false;                          // 분기: 저장된 값 없음
    FIELDS.forEach(function (field) {
      if (typeof saved[field.id] === 'string') {
        setFieldValue(field.id, saved[field.id]);       // 콤마와 한글 단위까지 함께 복원
      }
    });
    return true;
  } catch (error) {
    return false;                                      // 분기: 저장소 접근 실패 또는 잘못된 값
  }
}

// 저장된 입력값을 지웁니다.
function clearLastInput() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    // 저장소 접근 실패는 무시
  }
}

// ===== 4-2. 시작 프리셋 =====
// 버튼 하나로 여섯 칸을 예시 조건으로 채우고 바로 계산합니다. (금액은 만원, 비율은 %)

const PRESETS = {
  starter: { label: '사회초년생', values: { currentAsset: 3000, monthlySaving: 150, targetPrice: 40000, loanAmount: 20000, riseRate: 3, returnRate: 3 } },
  newlywed: { label: '신혼부부', values: { currentAsset: 15000, monthlySaving: 250, targetPrice: 70000, loanAmount: 30000, riseRate: 3, returnRate: 3 } },
  dual: { label: '맞벌이 10년차', values: { currentAsset: 30000, monthlySaving: 400, targetPrice: 100000, loanAmount: 40000, riseRate: 3, returnRate: 3 } }
};

// 지금 칸 값과 똑같은 프리셋 버튼만 눌린 상태로 표시합니다. 칸을 고치면 자동으로 풀립니다.
function syncPresetChips() {
  document.querySelectorAll('.preset__chip').forEach(function (chip) {
    const preset = PRESETS[chip.dataset.preset];
    const same = FIELDS.every(function (field) {
      const value = parseNumber(document.getElementById(field.id).value);
      return (value === null ? 0 : value) === preset.values[field.id];
    });
    chip.setAttribute('aria-pressed', String(same));
  });
  const pressed = document.querySelector('.preset__chip[aria-pressed="true"]');
  const detail = document.getElementById('presetDetail');
  if (pressed) {                                       // 분기: 지금 칸이 어떤 프리셋과 같음 → 그 조건을 한 줄로 보여 줌
    detail.textContent = getPresetSummary(PRESETS[pressed.dataset.preset].values);
  } else {                                             // 분기: 칸을 고쳐 프리셋과 달라짐 → 기본 안내로
    detail.textContent = '예시 조건을 고르면 여섯 칸을 채우고 바로 계산합니다.';
    document.getElementById('presetStatus').textContent = '';
  }
}

// 프리셋 조건 요약: "자산 1억 5,000만원 · 월 250만원 · 목표 7억원 · 대출 3억원"
function getPresetSummary(v) {
  return '자산 ' + formatMoney(v.currentAsset) + ' · 월 ' + formatMoney(v.monthlySaving)
    + ' · 목표 ' + formatMoney(v.targetPrice) + ' · 대출 ' + formatMoney(v.loanAmount);
}

// 프리셋 값을 칸에 넣고 계산합니다.
function applyPreset(key) {
  const preset = PRESETS[key];
  FIELDS.forEach(function (field) {
    setFieldValue(field.id, preset.values[field.id]);
    clearFieldError(document.getElementById(field.id));
  });
  const result = runCalculation({ moveFocus: false });
  document.getElementById('presetStatus').textContent = preset.label + ' 예시로 계산했습니다. 결과: '
    + getYearsLabel(result) + getGoalYearText(result) + '. 내 상황에 맞게 숫자를 고쳐 보세요.';
}

// 프리셋 버튼 클릭 처리 (이벤트 위임)
function handlePresetClick(event) {
  const chip = event.target.closest('.preset__chip');
  if (chip) applyPreset(chip.dataset.preset);
}

// ===== 4-3. 습관 체크리스트 =====
// 고른 지출(만원)을 마지막으로 계산한 월 저축액에 더해 다시 계산하고, 기존 결과와 비교합니다.

// 고른 항목 수와 합계(만원)를 돌려줍니다.
function getHabitExtra() {
  const checked = document.querySelectorAll('#habitList input:checked');
  let extra = 0;
  checked.forEach(function (input) { extra += Number(input.value); });
  return { count: checked.length, extra: extra };
}

// 달성 연도 글자: "2041년", 50년 안에 못 하면 "2076년 이후"
function getGoalYearLabel(result) {
  return result.status === 'impossible' ? (BASE_YEAR + MAX_YEARS) + '년 이후' : (BASE_YEAR + result.years) + '년';
}

// 습관 결과 카드를 그립니다. announce가 true면 바뀐 결과를 스크린리더에 한 번 읽어 줍니다.
function renderHabits(announce) {
  const pick = getHabitExtra();
  document.getElementById('habitSum').textContent = pick.count
    ? pick.count + '개 선택 · 월 ' + formatMoney(pick.extra) : '하나 이상 골라 보세요';
  document.getElementById('habitSaving').textContent = '월 ' + formatMoney(pick.extra);
  document.getElementById('habitNote').textContent = pick.extra
    ? '10년 동안 모으면 원금만 ' + formatMoney(pick.extra * 120) + '입니다.' : '';

  const ready = lastValues !== null;
  document.getElementById('habitEmpty').hidden = ready;
  ['habitOutcome', 'habitRows', 'habitApply'].forEach(function (id) {
    document.getElementById(id).hidden = !ready;
  });
  if (!ready) {                                        // 분기: 아직 계산 전 - 아끼는 돈만 보여 줌
    if (announce) document.getElementById('habitLive').textContent = '월 ' + formatMoney(pick.extra) + ' 절약. 계산기에서 먼저 계산하면 줄어드는 기간이 나옵니다.';
    return;
  }

  const base = calculateYears(lastValues);
  const nextMonthly = lastValues.monthlySaving + pick.extra;
  const next = calculateYears(Object.assign({}, lastValues, { monthlySaving: nextMonthly }));
  const diff = getYearsDiffText(base, next);
  const delta = document.getElementById('habitDelta');
  delta.textContent = diff.text;
  delta.dataset.tone = diff.tone;
  document.getElementById('habitYearsBase').textContent = getYearsLabel(base);
  document.getElementById('habitYearsNew').textContent = getYearsLabel(next);
  document.getElementById('habitMonthlyBase').textContent = formatMoney(lastValues.monthlySaving);
  document.getElementById('habitMonthlyNew').textContent = formatMoney(nextMonthly);
  document.getElementById('habitGoalBase').textContent = getGoalYearLabel(base);
  document.getElementById('habitGoalNew').textContent = getGoalYearLabel(next);
  document.getElementById('habitApply').disabled = pick.extra === 0;
  if (announce) {
    document.getElementById('habitLive').textContent = '월 ' + formatMoney(pick.extra) + ' 절약, 내 집 마련까지 ' + diff.text + '. ' + getYearsLabel(next);
  }
}

// 체크할 때마다 다시 그리고, 이전 적용 안내는 지웁니다.
function handleHabitChange() {
  document.getElementById('habitStatus').textContent = '';
  renderHabits(true);
}

// "이 저축액으로 계산하기": 월 저축액 칸에 더한 값을 넣어 계산하고, 반영했으니 체크를 모두 풉니다.
function applyHabits() {
  const pick = getHabitExtra();
  if (!lastValues || pick.extra === 0) return;
  const monthly = lastValues.monthlySaving + pick.extra;
  setFieldValue('monthlySaving', monthly);
  document.querySelectorAll('#habitList input:checked').forEach(function (input) { input.checked = false; });
  const result = runCalculation({ moveFocus: false });
  const status = document.getElementById('habitStatus');
  status.textContent = '월 저축액을 ' + formatMoney(monthly) + '으로 바꿔 계산했습니다. 결과: ' + getYearsLabel(result) + getGoalYearText(result) + '. ';
  status.insertAdjacentHTML('beforeend', '<a class="link" href="#resultCard">계산 결과 보기</a>');
  document.getElementById('habitList').querySelector('input').focus();   // 버튼이 비활성으로 바뀌므로 목록 처음으로 포커스
}

// ===== 5. 실행 흐름 =====

// 검증 → 계산 → 결과·표·그래프 표시 → 저장 순서로 실행합니다. 계산 결과(오류면 null)를 돌려줍니다.
// options: moveFocus(오류 칸으로 포커스), live(스크린리더에 바로 읽힘), baseline(시뮬레이션 기준으로 삼음)
function runCalculation(options) {
  const opts = Object.assign({ moveFocus: true, live: true, baseline: true }, options);
  const status = document.getElementById('formStatus');
  const check = validateInputs();

  if (!check.isValid) {                                // 분기: 입력 오류 - 계산하지 않음
    status.textContent = '입력값 ' + check.errorCount + '곳을 확인하세요.';
    if (opts.moveFocus) check.firstInvalid.focus();
    return null;
  }
  const result = calculateYears(check.values);
  renderResult(result, opts.live);
  renderProgress(check.values);
  renderReverse(check.values, result);
  lastValues = check.values;
  lastCalcRaw = check.raw;
  markResultFresh(true);
  if (opts.baseline) setBaseline(result, check.values); // 분기: 사용자가 직접 계산한 조건 = 비교 기준 (그래프보다 먼저)
  renderYearTable(result);
  renderProjectionChart(result, check.values);
  renderSimCompare(result);
  refreshGuEstimates();
  syncPresetChips();
  renderHabits(false);
  saveLastInput(check.raw);
  status.textContent = '';
  return result;
}

// "계산하기" 버튼(폼 제출) 처리
function handleSubmit(event) {
  event.preventDefault();                              // 페이지 새로고침 막기
  runCalculation();
}

// 입력과 결과를 비우고 첫 입력칸으로 포커스를 옮깁니다.
function resetForm() {
  const form = document.getElementById('calcForm');
  form.reset();                                        // 기본값(대출 0, 상승률 3, 수익률 0)으로 되돌림
  FIELDS.forEach(function (field) {
    clearFieldError(document.getElementById(field.id));
  });
  refreshAmountHints();
  renderEmptyResult();
  renderTableMessage('아직 계산하지 않았습니다. 위의 계산기에서 계산하기를 누르면 표가 채워집니다.');
  renderChartMessage('계산하면 연도별 추이 그래프가 여기에 그려집니다.');
  clearSimulation();
  clearLastInput();
  clearGuSelection();
  refreshGuEstimates();
  syncPresetChips();
  document.getElementById('presetStatus').textContent = '';
  document.getElementById('habitStatus').textContent = '';
  renderHabits(false);
  document.getElementById('formStatus').textContent = '입력과 결과를 초기화했습니다.';
  document.getElementById(FIELDS[0].id).focus();
}

// ===== 6. 지역별 실거래가 지도 =====
// 데이터: data/korea-prices.js 의 KOREA_DATA (가격, 만원), data/korea-map.js 의 KOREA_MAP (지도 모양)
// 흐름: 전국 지도에서 시도를 고르면 openRegion()이 그 시도의 시군구 지도로 바꾸고, 시군구를 고르면 상세를 보여 줍니다.

let openedRegion = null;                               // 지금 연 시도 (null = 전국 지도)
let selectedGu = '';                                   // 지금 고른 시군구 이름 ('' = 없음)
let placeSort = { key: 'price', down: true };          // 목록 정렬: name(이름) / years(소요 기간) / price(가격), down은 큰 것부터
let mapZoom = { scale: 1, x: 0, y: 0 };                // 지도 확대 배율과 보이는 부분의 왼쪽 위 위치
let mapDrag = null;                                    // 확대한 지도를 끌고 있을 때의 정보

// 선택된 가격 기준을 돌려줍니다. 'm84'(전용 84㎡ 안팎) 또는 'all'(모든 면적)
function getPriceBasis() {
  return document.querySelector('input[name="priceBasis"]:checked').value;
}

// 지역 하나의 가격을 기준에 맞게 돌려줍니다. 84㎡ 거래가 없으면 모든 면적 값, 거래가 아예 없으면 0
function getGuPrice(place, basis) {
  if (basis === 'm84' && place.m84Median > 0) return place.m84Median;
  return place.allMedian;
}

// id로 시도 가격 데이터를 찾습니다.
function findRegion(id) {
  return KOREA_DATA.regions.find(function (r) { return r.id === id; });
}

// 지금 연 시도에서 이름으로 시군구 데이터를 찾습니다.
function findDistrict(name) {
  return openedRegion.districts.find(function (d) { return d.name === name; });
}

// 범례와 이름표 금액을 짧게: "6.2억", "9,500만"
function formatShortMoney(manwon) {
  if (manwon === 0) return '거래 없음';
  if (manwon >= 10000) return (Math.round(manwon / 1000) / 10).toLocaleString('ko-KR') + '억';
  return Math.round(manwon).toLocaleString('ko-KR') + '만';
}

// 값들을 비슷한 크기끼리 최대 5묶음으로 나누고, 묶음마다 시작 값을 돌려줍니다. (자연 구분법)
// 묶음 안의 차이가 가장 작아지는 자리를 찾습니다. 비싼 곳 한두 곳에 끌려가지 않게 로그로 비교합니다.
function getClassStarts(values) {
  const sorted = [...new Set(values)].sort(function (a, b) { return a - b; });
  const logs = sorted.map(function (v) { return Math.log(v + 1); });
  const spread = function (from, to) {                 // from번째부터 to번째까지 한 묶음으로 묶었을 때의 흩어짐
    const part = logs.slice(from, to + 1);
    const mean = part.reduce(function (a, b) { return a + b; }, 0) / part.length;
    return part.reduce(function (sum, v) { return sum + (v - mean) * (v - mean); }, 0);
  };
  let best = sorted.map(function (_, end) { return { cost: spread(0, end), starts: [0] }; });   // best[end]: end번째까지 나눈 가장 좋은 방법
  for (let count = 2; count <= Math.min(5, sorted.length); count++) {
    best = best.map(function (_, end) {
      let pick = { cost: Infinity, starts: [] };
      for (let from = count - 1; from <= end; from++) {
        const cost = best[from - 1].cost + spread(from, end);
        if (cost < pick.cost) pick = { cost: cost, starts: best[from - 1].starts.concat(from) };
      }
      return pick;
    });
  }
  return best.length ? best[best.length - 1].starts.map(function (i) { return sorted[i]; }) : [];
}

// 값이 들어가는 묶음의 색 번호(0~4). 묶음이 5개보다 적으면 가운데 색을 써서 차이를 부풀리지 않습니다.
function getColorStep(value, starts) {
  const index = starts.filter(function (start) { return start <= value; }).length - 1;
  return index + Math.floor((5 - starts.length) / 2);
}

// 계산기 칸에서 목표 가격을 뺀 값을 오류 표시 없이 읽습니다. 하나라도 잘못되면 null
function readCalcValues() {
  const values = {};
  const ok = FIELDS.every(function (field) {
    if (field.id === 'targetPrice') return true;       // 목표 가격은 지역 가격으로 바꿔 넣으므로 건너뜀
    const value = parseNumber(document.getElementById(field.id).value);
    if (getFieldError(field, value) !== '') return false;
    values[field.id] = value === null ? 0 : value;
    return true;
  });
  return ok ? values : null;
}

// 현재 계산 조건에서 목표 가격만 이 지역 가격으로 바꿔 계산합니다. (계산기와 같은 calculateYears 사용)
function estimateGuResult(price, values) {
  return calculateYears(Object.assign({}, values, { targetPrice: price }));
}

// 목록과 지도에 쓰는 소요 기간 글자: "즉시 마련 가능", "약 3년 소요", "50년 안에 어려움"
function getWaitLabel(result) {
  if (result.status === 'already') return '즉시 마련 가능';
  return result.status === 'impossible' ? MAX_YEARS + '년 안에 어려움' : '약 ' + result.years + '년 소요';
}

// 지도에 칠할 값: 가격 또는 소요 기간(년). 칠할 수 없으면 null, 50년 안에 어려우면 51
function getMapValue(place, metric, basis, values) {
  const price = getGuPrice(place, basis);
  if (price === 0 || (metric === 'years' && !values)) return null;
  if (metric === 'price') return price;
  const result = estimateGuResult(price, values);
  return result.status === 'impossible' ? MAX_YEARS + 1 : result.years;
}

// ----- 6-1. 지도 그리기 (전국 지도와 시군구 지도가 같은 함수를 씀) -----

// "수원시 영통구"는 지도에서 "영통구"로 짧게 적습니다.
function getShortName(name) {
  return name.split(' ').pop();
}

// 지도 하나를 그려 boxId 안에 넣습니다. 전국 지도의 구역에는 data-region(시도 id), 시군구 지도의 구역에는 data-gu(이름)를 답니다.
function buildMap(boxId, view, label) {
  const svg = createSvgEl('svg', { class: 'area-map__svg', viewBox: '0 0 ' + view.w + ' ' + view.h, role: 'img', focusable: 'false',
    'aria-label': label + ' 아파트 중간 거래가에 따라 옅은 녹색부터 진한 녹색까지 5단계로 칠한 지도. 같은 내용을 지역 목록에서 고를 수 있습니다.' });
  const areas = createSvgEl('g', {});
  const labels = createSvgEl('g', { class: 'area-map__labels' });
  view.areas.forEach(function (area) {
    const key = area.id || area.name;
    const text = getShortName(area.name);
    if (area.inset) areas.appendChild(createSvgEl('rect', { class: 'area-map__inset', x: area.inset[0], y: area.inset[1], width: area.inset[2], height: area.inset[3], rx: 6 }));
    const path = createSvgEl('path', { class: 'area-map__area', d: area.d, 'data-key': key });
    path.setAttribute(area.id ? 'data-region' : 'data-gu', key);
    areas.appendChild(path);
    labels.appendChild(createSvgEl('text', { class: 'area-map__label' + (area.out ? ' is-out' : ''), x: area.x, y: area.y, 'data-key': key, 'data-room': area.id ? 999 : area.room }, text));
  });
  // 테두리 강조선: 이웃 구역에 가리지 않게 맨 위에 따로 그림
  areas.append(createSvgEl('path', { class: 'area-map__ring area-map__ring--hover', d: '' }), createSvgEl('path', { class: 'area-map__ring area-map__ring--picked', d: '' }));
  svg.append(areas, labels);
  document.getElementById(boxId).replaceChildren(svg);
}

// 구역 하나에 강조 테두리를 두릅니다. kind: 'hover'(마우스) 또는 'picked'(선택). key가 ''이면 지움
function outlineArea(boxId, kind, key) {
  const box = document.getElementById(boxId);
  const ring = box.querySelector('.area-map__ring--' + kind);
  const area = key ? box.querySelector('.area-map__area[data-key="' + key + '"]') : null;
  if (ring) ring.setAttribute('d', area ? area.getAttribute('d') : '');
}

// 지금 보기 설정으로 지도 하나를 칠하고 범례를 맞춥니다. places: 시도 목록 또는 시군구 목록
function paintMap(boxId, places) {
  const basis = getPriceBasis();
  const metric = document.querySelector('input[name="mapMetric"]:checked').value;
  const values = readCalcValues();
  const found = places.map(function (place) { return getMapValue(place, metric, basis, values); });
  const known = found.filter(function (v) { return v !== null; });
  const starts = getClassStarts(known);
  places.forEach(function (place, i) {
    const step = found[i] === null ? 'none' : String(getColorStep(found[i], starts));
    document.querySelectorAll('#' + boxId + ' [data-key="' + (place.id || place.name) + '"]').forEach(function (el) {
      el.dataset.step = step;
    });
  });
  renderGuLegend(known, starts, metric, basis);
}

// 열려 있는 지도를 모두 칠합니다. (범례는 마지막에 칠한, 지금 보이는 지도 기준)
function paintMaps() {
  paintMap('koreaMap', KOREA_DATA.regions);
  if (openedRegion) paintMap('areaMap', openedRegion.districts);
}

// 범례 글자 하나: 가격 "6.2억", 기간 "즉시" / "12년" / "50년 초과"
function formatLegendValue(value, metric) {
  if (metric === 'price') return formatShortMoney(value);
  if (value === 0) return '즉시';
  return value > MAX_YEARS ? MAX_YEARS + '년 초과' : value + '년';
}

// 색 막대와 칸마다의 실제 구간을 범례로 보여 줍니다.
function renderGuLegend(known, starts, metric, basis) {
  const ends = document.getElementById('guLegendEnds');
  const title = metric === 'price' ? '아파트 매매가격 분포' : '내 집 마련 소요 기간 분포';
  document.getElementById('guLegendTitle').textContent = known.length > 0
    ? title + (basis === 'm84' ? ' (전용 84㎡ 안팎)' : ' (모든 면적)')
    : '계산기에 자산과 월 저축액을 넣으면 소요 기간으로 칠합니다.';
  document.getElementById('guLegend').replaceChildren(...starts.map(function (start, i) {
    const inClass = known.filter(function (v) { return v >= start && (i === starts.length - 1 || v < starts[i + 1]); });
    const low = formatLegendValue(start, metric);
    const high = formatLegendValue(Math.max(...inClass), metric);
    const item = document.createElement('li');
    item.innerHTML = '<span class="gu-legend__swatch"></span>' + low + (low === high ? '' : '<wbr>~' + high);
    item.firstChild.dataset.step = String(getColorStep(start, starts));
    return item;
  }));
  ends.hidden = starts.length < 2;
  ends.firstChild.textContent = metric === 'price' ? '낮은 매매가격' : '빨리 마련';
  ends.lastChild.textContent = metric === 'price' ? '높은 매매가격' : '오래 걸림';
}

// ----- 지도 확대, 축소, 끌어서 옮기기 -----

// 지금 보이는 지도의 SVG와 원래 크기
function getShownMap() {
  return { svg: document.getElementById(openedRegion ? 'areaMap' : 'koreaMap').firstChild, view: openedRegion ? KOREA_MAP.regions[openedRegion.id] : KOREA_MAP.korea };
}

// 화면 1px이 지도 좌표로 얼마인지 돌려줍니다.
function getUnitsPerPixel(map) {
  return 1 / (Math.min(map.svg.clientWidth / map.view.w, map.svg.clientHeight / map.view.h) * mapZoom.scale);
}

// 확대 상태를 지도에 반영합니다. 글자는 화면에서 늘 같은 크기이고, 구역이 좁으면 숨겼다가 확대하면 나타납니다.
function renderZoom() {
  const map = getShownMap();
  const w = map.view.w / mapZoom.scale;
  const h = map.view.h / mapZoom.scale;
  mapZoom.x = Math.min(Math.max(mapZoom.x, 0), map.view.w - w);
  mapZoom.y = Math.min(Math.max(mapZoom.y, 0), map.view.h - h);
  map.svg.setAttribute('viewBox', [mapZoom.x, mapZoom.y, w, h].join(' '));
  const unit = getUnitsPerPixel(map);
  const size = window.innerWidth < 640 ? 12.5 : 14;    // 화면에서의 글자 크기(px)
  map.svg.style.setProperty('--label-size', (size * unit).toFixed(2) + 'px');
  map.svg.querySelectorAll('.area-map__label').forEach(function (label) {
    label.classList.toggle('is-tight', Number(label.dataset.room) < label.textContent.length * size * 0.47 * unit);
  });
  document.getElementById('mapCanvas').classList.toggle('is-zoomed', mapZoom.scale > 1);
  document.getElementById('zoomIn').disabled = mapZoom.scale >= 5;
  document.getElementById('zoomOut').disabled = mapZoom.scale <= 1;
}

// 지도 가운데를 기준으로 배율을 바꿉니다. (1~5배)
function setZoom(scale) {
  const view = getShownMap().view;
  const next = Math.min(5, Math.max(1, scale));
  mapZoom.x += view.w / 2 * (1 / mapZoom.scale - 1 / next);
  mapZoom.y += view.h / 2 * (1 / mapZoom.scale - 1 / next);
  mapZoom.scale = next;
  renderZoom();
}

// 확대한 상태에서 화면 밖의 시군구를 고르면 그곳이 가운데 오게 옮깁니다.
function showAreaInView(name) {
  const view = getShownMap().view;
  const area = view.areas.find(function (a) { return a.name === name; });
  const w = view.w / mapZoom.scale;
  const h = view.h / mapZoom.scale;
  const inside = area.x > mapZoom.x && area.x < mapZoom.x + w && area.y > mapZoom.y && area.y < mapZoom.y + h;
  if (inside) return;
  mapZoom.x = area.x - w / 2;
  mapZoom.y = area.y - h / 2;
  renderZoom();
}

// 확대한 지도를 끌기 시작하면 위치를 기억합니다.
function handleDragStart(event) {
  mapDrag = mapZoom.scale > 1 ? { x: event.clientX, y: event.clientY, moved: false, active: true } : null;
}

// 끄는 만큼 지도를 옮깁니다. 5px보다 적게 움직이면 누르기로 봅니다.
function handleDragMove(event) {
  if (!mapDrag || !mapDrag.active) return;
  const dx = event.clientX - mapDrag.x;
  const dy = event.clientY - mapDrag.y;
  if (!mapDrag.moved && Math.hypot(dx, dy) < 5) return;
  if (!mapDrag.moved) document.getElementById('mapCanvas').setPointerCapture(event.pointerId);
  const unit = getUnitsPerPixel(getShownMap());
  mapZoom.x -= dx * unit;
  mapZoom.y -= dy * unit;
  mapDrag = { x: event.clientX, y: event.clientY, moved: true, active: true };
  renderZoom();
}

// 끌기를 끝냅니다.
function handleDragEnd() {
  if (mapDrag) mapDrag.active = false;
}

// 끌고 난 뒤의 클릭은 지역 선택으로 이어지지 않게 막습니다.
function blockClickAfterDrag(event) {
  if (mapDrag && mapDrag.moved) event.stopPropagation();
  mapDrag = null;
}

// ----- 6-2. 전국 ↔ 시군구 전환 -----

// 두 지도를 겹쳐 놓고, 시도 모양이 있던 자리에서 시군구 지도가 커지도록(또는 작아지도록) 움직입니다.
function animateMapSwitch(regionId, opening) {
  const korea = document.getElementById('koreaMap');
  const area = document.getElementById('areaMap');
  const finish = function () {
    korea.hidden = opening;
    area.hidden = !opening;
  };
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();   // 분기: 움직임 줄이기

  korea.hidden = false;
  area.hidden = false;
  const small = korea.querySelector('[data-region="' + regionId + '"]').getBoundingClientRect();
  const big = area.firstChild.getBoundingClientRect();
  const base = korea.getBoundingClientRect();
  const scale = Math.max(small.width / big.width, small.height / big.height);
  const dx = small.left + small.width / 2 - (big.left + big.width / 2);
  const dy = small.top + small.height / 2 - (big.top + big.height / 2);
  const zoom = Math.min(3, 1 / scale);
  const timing = { duration: 520, easing: 'cubic-bezier(.22, 1, .36, 1)', direction: opening ? 'normal' : 'reverse', fill: 'both' };

  korea.style.transformOrigin = (small.left + small.width / 2 - base.left) + 'px ' + (small.top + small.height / 2 - base.top) + 'px';
  const out = korea.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, offset: 0.6 }, { opacity: 0, transform: 'scale(' + zoom + ')' }], timing);
  const into = area.animate([{ opacity: 0, transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + scale + ')' }, { opacity: 1, offset: 0.5 }, { opacity: 1, transform: 'none' }], timing);
  into.onfinish = function () {
    if ((openedRegion !== null) === opening) finish();  // 분기: 그사이 다시 전환했으면 새 전환이 마무리함
    out.cancel();
    into.cancel();
  };
}

// 시도를 열어 시군구 지도로 바꿉니다. guName을 주면 그 시군구까지 고릅니다.
function openRegion(id, guName) {
  const wasOpen = openedRegion;
  openedRegion = findRegion(id);
  selectedGu = '';
  document.getElementById('guSearch').value = '';
  buildMap('areaMap', KOREA_MAP.regions[id], openedRegion.full + ' 시군구를');
  document.getElementById('mapBack').hidden = false;
  renderExplorer();
  if (!wasOpen) animateMapSwitch(id, true);
  mapZoom = { scale: 1, x: 0, y: 0 };
  renderZoom();
  const only = openedRegion.districts.length === 1 ? openedRegion.districts[0].name : '';   // 세종처럼 나뉘지 않는 곳은 바로 선택
  if (guName || only) selectGu(guName || only);
  else document.getElementById('guDetail').hidden = true;
  document.getElementById('mapBack').focus({ preventScroll: true });   // 누른 구역이나 목록 버튼이 사라지므로 포커스를 옮겨 줌
}

// 전국 지도로 돌아갑니다.
function closeRegion() {
  if (!openedRegion) return;
  const id = openedRegion.id;
  openedRegion = null;
  clearGuSelection();
  document.getElementById('guSearch').value = '';
  document.getElementById('mapBack').hidden = true;
  document.getElementById('koreaMap').hidden = false;
  mapZoom = { scale: 1, x: 0, y: 0 };
  renderZoom();
  renderExplorer();
  animateMapSwitch(id, false);
  document.querySelector('#guList [data-region="' + id + '"]').focus({ preventScroll: true });   // 방금 보던 시도 버튼으로
}

// ----- 6-3. 지역 목록과 검색 -----

// 지금 목록에 보여 줄 지역: 검색어가 있으면 전국에서 찾고, 없으면 시도 목록 또는 연 시도의 시군구 목록
function getListItems() {
  const query = document.getElementById('guSearch').value.trim().replace(/\s+/g, '');
  if (query === '') {
    if (!openedRegion) return KOREA_DATA.regions.map(function (r) { return { region: r, place: r, label: r.name }; });
    return openedRegion.districts.map(function (d) { return { region: openedRegion, place: d, gu: d.name, label: d.name }; });
  }
  const found = [];
  KOREA_DATA.regions.forEach(function (region) {
    if (region.name.includes(query) || region.full.includes(query)) found.push({ region: region, place: region, label: region.full });
    region.districts.forEach(function (d) {
      if (d.name.replace(/\s/g, '').includes(query)) found.push({ region: region, place: d, gu: d.name, label: region.name + ' ' + d.name });
    });
  });
  return found;
}

// 고른 열(이름, 소요 기간, 가격)로 목록을 정렬합니다. 거래 없는 곳은 늘 맨 뒤
function sortItems(items, values) {
  const basis = getPriceBasis();
  const turn = placeSort.down ? -1 : 1;
  const keyed = items.map(function (item) {
    return { item: item, price: getGuPrice(item.place, basis), key: placeSort.key === 'name' ? 0 : getMapValue(item.place, placeSort.key, basis, values) };
  });
  keyed.sort(function (a, b) {
    if ((a.price === 0) !== (b.price === 0)) return a.price === 0 ? 1 : -1;
    const byKey = a.key - b.key || (placeSort.key === 'years' ? a.price - b.price : 0);   // 기간이 같으면 가격으로
    return (byKey || a.item.label.localeCompare(b.item.label, 'ko')) * turn;
  });
  return keyed.map(function (k) { return k.item; });
}

// 열 제목에 정렬 방향을 표시합니다. 계산 조건이 없으면 소요 기간으로는 정렬할 수 없습니다.
function renderSortButtons(values) {
  if (!values && placeSort.key === 'years') placeSort = { key: 'price', down: true };
  document.querySelectorAll('#guSort button').forEach(function (button) {
    const on = button.dataset.sort === placeSort.key;
    button.setAttribute('aria-pressed', String(on));
    button.dataset.arrow = on ? (placeSort.down ? '↓' : '↑') : '';
    button.disabled = button.dataset.sort === 'years' && !values;
  });
}

// 열 제목을 누르면 그 기준으로, 같은 제목을 다시 누르면 반대 순서로 정렬합니다.
function handleSortClick(event) {
  const button = event.target.closest('[data-sort]');
  if (!button) return;
  const key = button.dataset.sort;
  placeSort = { key: key, down: key === placeSort.key ? !placeSort.down : key === 'price' };
  renderPlaceList();
}

// 목록 버튼 하나: 이름과 소요 기간(왼쪽), 중간 거래가(오른쪽)
function createPlaceButton(item, basis, values) {
  const li = document.createElement('li');
  const button = document.createElement('button');
  const price = getGuPrice(item.place, basis);
  button.type = 'button';
  button.className = 'gu-btn';
  button.dataset.region = item.region.id;
  if (item.gu) {
    button.dataset.gu = item.gu;
    button.setAttribute('aria-pressed', String(item.gu === selectedGu && item.region === openedRegion));
  }
  button.innerHTML = '<span class="gu-btn__name"></span><span class="gu-btn__price"></span><span class="gu-btn__years"></span>';
  button.children[0].textContent = item.label;
  button.children[1].textContent = price > 0 ? formatMoney(price) : '거래 없음';
  if (values && price > 0) {
    const result = estimateGuResult(price, values);
    button.children[2].textContent = getWaitLabel(result);
    button.children[2].dataset.status = result.status;
  }
  li.appendChild(button);
  return li;
}

// 목록을 다시 그립니다. 키보드로 고르던 버튼이 있으면 포커스를 유지합니다.
function renderPlaceList() {
  const list = document.getElementById('guList');
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset : null;
  const basis = getPriceBasis();
  const values = readCalcValues();
  renderSortButtons(values);
  const items = sortItems(getListItems(), values);
  const searching = document.getElementById('guSearch').value.trim() !== '';
  list.replaceChildren.apply(list, items.map(function (item) { return createPlaceButton(item, basis, values); }));
  list.scrollTop = 0;
  document.getElementById('guCount').textContent = items.length === 0 ? '일치하는 지역이 없습니다' : (searching ? '검색 결과 ' : '') + items.length + '개 지역';
  document.getElementById('guSearchClear').hidden = !searching;
  document.getElementById('guHint').hidden = values !== null;
  if (focused) {
    const again = [...list.querySelectorAll('.gu-btn')].find(function (b) { return b.dataset.region === focused.region && b.dataset.gu === focused.gu; });
    if (again) again.focus();
  }
}

// 지도 제목, 색, 목록을 모두 지금 상태로 맞춥니다.
function renderExplorer() {
  document.getElementById('mapTitle').textContent = openedRegion ? openedRegion.full : '전국';
  paintMaps();
  renderPlaceList();
}

// 계산 조건이 바뀐 뒤 지역별 예상 기간과 상세를 새로 고칩니다.
function refreshGuEstimates() {
  if (typeof KOREA_DATA === 'undefined' || typeof KOREA_MAP === 'undefined') return;
  paintMaps();
  renderPlaceList();
  if (selectedGu) renderGuDetail(selectedGu);
}

// ----- 6-4. 시군구 선택과 상세 -----

// 선택 표시를 지도와 목록에서 한 곳에만 남깁니다. name이 ''이면 모두 해제
function markSelectedGu(name) {
  document.querySelectorAll('.gu-btn[data-gu]').forEach(function (button) {
    button.setAttribute('aria-pressed', String(name !== '' && button.dataset.gu === name && button.dataset.region === openedRegion.id));
  });
  outlineArea('areaMap', 'picked', name);
}

// 이 시도 안에서 몇 번째로 비싼지 돌려줍니다. (1 = 가장 비쌈)
function getGuRank(name, basis) {
  const sorted = openedRegion.districts.slice().sort(function (a, b) { return getGuPrice(b, basis) - getGuPrice(a, basis); });
  return sorted.findIndex(function (d) { return d.name === name; }) + 1;
}

// 상세의 "현재 조건 예상 기간" 글자: "약 14년 (2040년)" 또는 입력 안내
function getGuEstimateText(price) {
  const values = readCalcValues();
  if (!values) return '자산과 월 저축액을 먼저 입력하세요';
  const result = estimateGuResult(price, values);
  return getWaitLabel(result) + (result.status === 'already' ? '' : getGoalYearText(result));
}

// 고른 시군구의 상세 정보(중간값 두 가지, 거래 건수, 순위, 현재 조건 예상 기간)를 보여 줍니다.
function renderGuDetail(name) {
  const district = findDistrict(name);
  const basis = getPriceBasis();
  const price = getGuPrice(district, basis);
  const note = document.getElementById('guDetailNote');
  document.getElementById('guDetailName').textContent = openedRegion.districts.length > 1 ? openedRegion.name + ' ' + name : openedRegion.full;
  document.getElementById('guDetailM84').textContent = district.m84Median > 0 ? formatMoney(district.m84Median) : '거래 없음';
  document.getElementById('guDetailM84Count').textContent = district.m84Count > 0 ? '거래 ' + district.m84Count.toLocaleString('ko-KR') + '건' : '';
  document.getElementById('guDetailAll').textContent = district.allMedian > 0 ? formatMoney(district.allMedian) : '거래 없음';
  document.getElementById('guDetailAllCount').textContent = district.allCount > 0 ? '거래 ' + district.allCount.toLocaleString('ko-KR') + '건' : '';
  document.getElementById('guDetailRankLabel').textContent = openedRegion.name + ' ' + openedRegion.districts.length + '곳 중';
  document.getElementById('guDetailRankLabel').parentElement.hidden = openedRegion.districts.length === 1 || price === 0;
  document.getElementById('guDetailRank').textContent = getGuRank(name, basis) + '위';
  document.getElementById('guDetailYears').textContent = price > 0 ? getGuEstimateText(price) : '-';
  note.hidden = district.allCount >= 30;               // 분기: 거래가 적으면 중간값이 흔들린다고 알림
  note.textContent = price === 0 ? '최근 1년 동안 아파트 거래가 없어 목표 가격으로 쓸 수 없습니다.'
    : '거래가 ' + district.allCount + '건뿐이라 중간값이 실제 시세와 다를 수 있습니다.';
  document.getElementById('guApply').hidden = price === 0;
  document.getElementById('guApply').textContent = formatMoney(price) + '을 목표 가격으로 적용';
  document.getElementById('guDetail').hidden = false;
}

// 시군구를 고릅니다: 목록·지도 선택 표시를 맞추고 상세를 보여 줍니다. (계산기에는 아직 넣지 않음)
function selectGu(name) {
  selectedGu = name;
  markSelectedGu(name);
  showAreaInView(name);
  renderGuDetail(name);
  document.getElementById('guStatus').textContent = '';
  const list = document.getElementById('guList');
  const button = list.querySelector('[aria-pressed="true"]');
  if (button) list.scrollTop = button.parentElement.offsetTop - list.offsetTop - 52;   // 목록 안에서 고른 곳이 보이게
  document.getElementById('guDetail').scrollIntoView({ block: 'nearest' });
}

// 시군구 선택과 상세를 처음 상태로 되돌립니다.
function clearGuSelection() {
  selectedGu = '';
  markSelectedGu('');
  document.getElementById('guDetail').hidden = true;
  document.getElementById('guStatus').textContent = '';
}

// "목표 가격으로 적용": 고른 시군구의 중간 거래가를 목표 주택 가격에 넣고 계산합니다.
function applySelectedGu() {
  if (!selectedGu) return;
  const price = getGuPrice(findDistrict(selectedGu), getPriceBasis());
  const status = document.getElementById('guStatus');

  setFieldValue('targetPrice', price);
  const result = runCalculation({ moveFocus: false });
  if (result) {                                        // 분기: 계산 성공
    status.textContent = selectedGu + ' ' + formatMoney(price) + '을 목표 가격으로 계산했습니다. 결과: ' + getWaitLabel(result) + '. ';
    status.insertAdjacentHTML('beforeend', '<a class="link" href="#resultCard">계산 결과 보기</a>');
  } else {                                             // 분기: 다른 칸에 오류가 있어 계산 못 함
    status.textContent = '목표 가격에 ' + formatMoney(price) + '을 넣었습니다. 계산기의 빈 칸이나 오류를 고친 뒤 계산하기를 누르세요. ';
    status.insertAdjacentHTML('beforeend', '<a class="link" href="#calc">계산기로 가기</a>');
  }
}

// ----- 6-5. 누르기, 마우스 올리기, 검색 -----

// 지도와 목록 어디를 눌러도 여기로 옵니다. 시군구면 선택하고, 시도면 엽니다.
function handlePlaceClick(event) {
  const target = event.target.closest('[data-gu], [data-region]');
  if (!target) return;
  const regionId = target.dataset.region || openedRegion.id;
  if (target.dataset.gu && openedRegion && openedRegion.id === regionId) selectGu(target.dataset.gu);
  else openRegion(regionId, target.dataset.gu);
}

// 마우스를 올리거나 키보드로 포커스한 지역을 지도에 표시합니다.
function handlePlaceHover(event) {
  const leaving = event.type === 'pointerout' || event.type === 'focusout';
  const target = leaving ? null : event.target.closest('[data-gu], [data-region]');
  const gu = target && target.dataset.gu;
  const regionId = target && (target.dataset.region || openedRegion.id);
  outlineArea('koreaMap', 'hover', regionId);
  outlineArea('areaMap', 'hover', openedRegion && openedRegion.id === regionId ? gu : '');
  if (leaving) document.getElementById('mapTip').hidden = true;
}

// 지도 위에서 마우스를 따라다니는 이름표: "경기 5.7억, 약 3년 소요"
function handleAreaMove(event) {
  const tip = document.getElementById('mapTip');
  const area = event.target.closest('.area-map__area');
  tip.hidden = !area || event.pointerType === 'touch' || (mapDrag !== null && mapDrag.moved);
  if (tip.hidden) return;
  const box = document.getElementById('mapCanvas').getBoundingClientRect();
  const place = area.dataset.region ? findRegion(area.dataset.region) : findDistrict(area.dataset.gu);
  const price = getGuPrice(place, getPriceBasis());
  const values = readCalcValues();
  tip.textContent = place.name + ' ' + formatShortMoney(price) + (values && price > 0 ? ', ' + getWaitLabel(estimateGuResult(price, values)) : '');
  tip.style.left = Math.min(Math.max(event.clientX - box.left, 60), box.width - 60) + 'px';
  tip.style.top = (event.clientY - box.top) + 'px';
}

// 검색칸에서 Enter를 누르면 첫 번째 지역으로 바로 갑니다.
function handleGuSearchKey(event) {
  const first = document.querySelector('#guList .gu-btn');
  if (event.key !== 'Enter' || !first || event.target.value.trim() === '') return;
  event.preventDefault();
  first.click();
}

// 검색어를 지우고 원래 목록으로 돌아갑니다.
function clearGuSearch() {
  const input = document.getElementById('guSearch');
  input.value = '';
  renderPlaceList();
  input.focus();
}

// 주택 유형이나 지도 기준을 바꾸면 지도와 목록, 상세를 다시 그립니다.
function handleBasisChange() {
  renderExplorer();
  if (selectedGu) renderGuDetail(selectedGu);
}

// 지도 기능을 준비합니다. 데이터 파일이 없으면 안내만 남깁니다.
function initGuMap() {
  if (typeof KOREA_DATA === 'undefined' || typeof KOREA_MAP === 'undefined') {   // 분기: data 파일을 못 불러옴
    document.getElementById('guCount').textContent = '지역별 실거래가 자료를 불러오지 못했습니다. 계산기는 그대로 쓸 수 있습니다.';
    return;
  }
  buildMap('koreaMap', KOREA_MAP.korea, '전국 시도를');
  renderExplorer();
  renderZoom();
  const canvas = document.getElementById('mapCanvas');
  canvas.addEventListener('click', blockClickAfterDrag, true);
  canvas.addEventListener('pointerdown', handleDragStart);
  canvas.addEventListener('pointermove', handleDragMove);
  canvas.addEventListener('pointerup', handleDragEnd);
  canvas.addEventListener('pointercancel', handleDragEnd);
  document.getElementById('zoomIn').addEventListener('click', function () { setZoom(mapZoom.scale * 1.5); });
  document.getElementById('zoomOut').addEventListener('click', function () { setZoom(mapZoom.scale / 1.5); });
  window.addEventListener('resize', renderZoom);
  ['guList', 'mapCanvas'].forEach(function (id) {
    const el = document.getElementById(id);
    el.addEventListener('click', handlePlaceClick);
    ['pointerover', 'pointerout', 'focusin', 'focusout'].forEach(function (type) { el.addEventListener(type, handlePlaceHover); });
  });
  canvas.addEventListener('pointermove', handleAreaMove);
  document.getElementById('mapBack').addEventListener('click', closeRegion);
  document.getElementById('guSearch').addEventListener('input', renderPlaceList);
  document.getElementById('guSearch').addEventListener('keydown', handleGuSearchKey);
  document.getElementById('guApply').addEventListener('click', applySelectedGu);
  document.getElementById('guSearchClear').addEventListener('click', clearGuSearch);
  document.getElementById('guSort').addEventListener('click', handleSortClick);
  document.querySelectorAll('input[name="priceBasis"], input[name="mapMetric"]').forEach(function (radio) {
    radio.addEventListener('change', handleBasisChange);
  });
}

// ===== 7. 대통령 임기별 서울 아파트 가격 변화 =====
// 데이터: data/seoul-term-prices.js 의 SEOUL_TERM_DATA (한국부동산원 월간 지수로 미리 계산한 %)

// 부호를 붙인 백분율 글자: "+4.8%", "−1.5%"
function formatSignedPercent(value) {
  if (value === 0) return '0.0%';
  return (value > 0 ? '+' : '−') + Math.abs(value).toFixed(1) + '%';
}

// 가로축 범위: 모든 값이 들어가는 5% 단위 눈금 (예: -5, 0, 5, 10, 15)
function getHistoryScale(items) {
  const values = items.map(function (t) { return t.annual; });
  const min = Math.floor(Math.min.apply(null, values.concat(0)) / 5) * 5;
  const max = Math.ceil(Math.max.apply(null, values) / 5) * 5;
  const ticks = [];
  for (let v = min; v <= max; v += 5) ticks.push(v);
  return { ticks: ticks, left: function (v) { return ((v - min) / (max - min)) * 100; } };
}

// 막대 뒤의 세로 눈금선. 0%만 점선으로 진하게
function createHistoryGrid(scale) {
  return scale.ticks.map(function (v) {
    const line = document.createElement('span');
    line.className = 'history-bar__grid' + (v === 0 ? ' is-zero' : '');
    line.style.left = scale.left(v) + '%';
    return line;
  });
}

// 연평균 상승률 막대: 0% 선에서 오른쪽은 상승, 왼쪽은 하락. 숫자는 막대 끝에 붙임
function createHistoryBar(item, scale) {
  const box = document.createElement('div');
  const bar = document.createElement('span');
  const value = document.createElement('span');
  const isDown = item.annual < 0;
  const edge = scale.left(item.annual);
  const zero = scale.left(0);
  box.className = 'history-bar';
  bar.className = 'history-bar__fill' + (isDown ? ' is-down' : '');
  bar.style.left = Math.min(edge, zero) + '%';
  bar.style.width = Math.abs(edge - zero) + '%';
  value.className = 'history-bar__value' + (isDown ? ' is-down' : '');
  value.style[isDown ? 'right' : 'left'] = (isDown ? 100 - edge : edge) + '%';
  value.textContent = formatSignedPercent(item.annual);
  box.append.apply(box, createHistoryGrid(scale).concat(bar, value));
  return box;
}

// 표 한 행: 이름·기간 / 막대 / 누적 / 적용 버튼
function createHistoryRow(item, scale) {
  const tr = document.createElement('tr');
  const th = document.createElement('th');
  th.scope = 'row';
  th.innerHTML = '<span class="history-table__name"></span><span class="history-table__period"></span>';
  th.firstChild.textContent = item.name;
  th.lastChild.textContent = item.period;
  const rate = document.createElement('td');
  rate.className = 'history-table__chart';
  rate.appendChild(createHistoryBar(item, scale));
  const total = document.createElement('td');
  total.className = 'history-table__total';
  total.textContent = formatSignedPercent(item.cumulative);
  const action = document.createElement('td');
  action.appendChild(createHistoryButton(item, item.name + ' 임기'));
  tr.append(th, rate, total, action);
  return tr;
}

// "계산에 적용" 버튼을 만듭니다.
function createHistoryButton(item, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn--secondary history-apply';
  button.dataset.rate = String(item.annual);
  button.dataset.label = label;
  button.textContent = '계산에 적용';
  button.setAttribute('aria-label', label + ' 연평균 ' + formatSignedPercent(item.annual) + ' 계산에 적용');
  return button;
}

// 임기별 그래프 전체와 아래쪽 전체 기간 줄을 그립니다.
function renderHistory() {
  const overall = SEOUL_TERM_DATA.overall;
  const scale = getHistoryScale(SEOUL_TERM_DATA.terms);
  const body = document.getElementById('historyBody');
  const axis = document.getElementById('historyAxis');
  body.replaceChildren.apply(body, SEOUL_TERM_DATA.terms.map(function (item) {
    return createHistoryRow(item, scale);
  }));
  axis.replaceChildren.apply(axis, scale.ticks.map(function (v) {
    const tick = document.createElement('span');
    tick.style.left = scale.left(v) + '%';
    tick.textContent = (v < 0 ? '−' : '') + Math.abs(v) + '%';
    return tick;
  }));
  document.getElementById('historyTotalRate').textContent = formatSignedPercent(overall.annual);
  document.getElementById('historyTotalPeriod').textContent = overall.period + ', 누적 ' + formatSignedPercent(overall.cumulative);
  document.getElementById('historyTotal').appendChild(createHistoryButton(overall, '전체 기간'));
  document.getElementById('historyTotal').hidden = false;
}

// "계산에 적용": 그 값을 연 주택 가격 상승률 칸에 넣고 계산합니다.
function applyHistoryRate(rate, label) {
  const status = document.getElementById('historyStatus');
  setFieldValue('riseRate', rate.toFixed(1));
  const result = runCalculation({ moveFocus: false });
  if (result) {                                        // 분기: 계산 성공
    status.textContent = label + ' 연평균 ' + formatSignedPercent(rate) + '를 상승률로 계산했습니다. 결과: ' + getYearsLabel(result) + getGoalYearText(result) + '. ';
    status.insertAdjacentHTML('beforeend', '<a class="link" href="#resultCard">계산 결과 보기</a>');
  } else {                                             // 분기: 다른 칸이 비어 있거나 잘못됨
    status.textContent = '상승률 칸에 ' + formatSignedPercent(rate) + '를 넣었습니다. 위 계산기의 빈 칸이나 오류를 고친 뒤 계산하기를 누르세요. ';
    status.insertAdjacentHTML('beforeend', '<a class="link" href="#currentAsset">계산기로 가기</a>');
  }
}

// 표 안 버튼 클릭 처리 (이벤트 위임)
function handleHistoryClick(event) {
  const button = event.target.closest('.history-apply');
  if (button) applyHistoryRate(Number(button.dataset.rate), button.dataset.label);
}

// 임기별 섹션을 준비합니다. 데이터 파일이 없으면 안내만 남깁니다.
function initHistory() {
  if (typeof SEOUL_TERM_DATA === 'undefined') {        // 분기: data/seoul-term-prices.js 를 못 불러옴
    document.getElementById('historyBody').querySelector('td').textContent = '임기별 자료를 불러오지 못했습니다.';
    return;
  }
  renderHistory();
  document.getElementById('historyBox').addEventListener('click', handleHistoryClick);
}

// ===== 8. 첫 화면의 계산 예시 =====

// 예시 조건 (만원, %). 화면의 예시 숫자와 그래프는 모두 이 조건을 calculateYears()로 계산한 값입니다.
const EXAMPLE_VALUES = { currentAsset: 18000, monthlySaving: 500, targetPrice: 60000, loanAmount: 0, riseRate: 3, returnRate: 3 };

// 예시 카드의 작은 그래프: 두 선이 만나는 곳에 점을 찍습니다.
function drawExampleChart(series) {
  const last = series[series.length - 1];
  const low = series[0].budget * 0.6;                  // 작은 그래프라 아래쪽 빈 곳을 줄임
  const f = {
    x: function (year) { return 6 + (year / last.year) * 412; },
    y: function (value) { return 14 + (1 - (value - low) / (last.budget - low)) * 140; }
  };
  const svg = createSvgEl('svg', { class: 'chart__svg', viewBox: '0 0 432 186', role: 'img', 'aria-label': '구매 가능 금액이 ' + last.year + '년 뒤 주택 가격과 만나는 예시 그래프' });
  drawShortfallArea(svg, f, series);
  drawChartLine(svg, f, series, 'price', 'chart__line--price');
  drawChartLine(svg, f, series, 'budget', 'chart__line--budget');
  svg.appendChild(createSvgEl('circle', { class: 'chart__goal-dot', cx: f.x(last.year), cy: f.y(last.budget), r: 9 }));
  svg.appendChild(createSvgEl('text', { class: 'chart__tick', x: 4, y: 180 }, String(BASE_YEAR)));
  svg.appendChild(createSvgEl('text', { class: 'chart__tick', x: 428, y: 180, 'text-anchor': 'end' }, String(BASE_YEAR + last.year)));
  document.getElementById('exampleChart').replaceChildren(svg);
}

// 첫 화면 예시 카드를 채웁니다.
function renderHeroExample() {
  const v = EXAMPLE_VALUES;
  const result = calculateYears(v);
  const rate = Math.round((v.currentAsset / v.targetPrice) * 100) + '%';
  document.getElementById('exampleYears').textContent = String(result.years);
  document.getElementById('exampleWhen').textContent = (BASE_YEAR + result.years) + '년 내 집 마련 예상';
  document.getElementById('exampleRate').textContent = rate;
  document.getElementById('exampleFill').style.width = rate;
  document.getElementById('exampleNote').textContent = '자산 ' + formatMoney(v.currentAsset) + ', 월 저축 ' + formatMoney(v.monthlySaving)
    + ', 목표 ' + formatMoney(v.targetPrice) + ' 기준';
  drawExampleChart(buildChartSeries(result, v));
}

// ===== 9. 부동산 용어 사전 =====
// 용어 목록은 data/glossary.js(GLOSSARY, GLOSSARY_CATS)에 있습니다. 분류 하나와 검색어를 함께 적용해 카드를 다시 그립니다.
// 결과가 많으면 한 쪽에 GLOSSARY_PAGE_SIZE개씩 나눠 1, 2, 3… 쪽 번호로 넘깁니다. 분류나 검색어가 바뀌면 1쪽으로 돌아갑니다.
const GLOSSARY_ALL = '전체';
const GLOSSARY_PAGE_SIZE = 12;                           // 3열 × 4줄 (2열이면 6줄)
const glossaryState = { cat: GLOSSARY_ALL, query: '', page: 1 };

// 검색 비교용: 대소문자, 띄어쓰기, 가운뎃점 차이를 없앱니다.
function normalizeGlossaryText(text) {
  return text.toLowerCase().replace(/[\s·]/g, '');
}

function matchesGlossary(item) {
  if (glossaryState.cat !== GLOSSARY_ALL && item.cat !== glossaryState.cat) return false;
  if (!glossaryState.query) return true;
  return normalizeGlossaryText(item.term + item.full + item.def).includes(glossaryState.query);
}

function createGlossaryEl(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

function createTermCard(item) {
  const card = createGlossaryEl('li', 'term-card');
  const head = createGlossaryEl('div', 'term-card__head');
  const titles = createGlossaryEl('div', 'term-card__titles');
  titles.append(createGlossaryEl('h3', 'term-card__term', item.term), createGlossaryEl('p', 'term-card__full', item.full));
  head.append(titles, createGlossaryEl('span', 'term-card__tag', item.cat));
  card.append(head, createGlossaryEl('p', 'term-card__def', item.def));
  if (item.rel) {                                       // 사이트 안 관련 섹션이 있으면 바로가기 링크
    const link = createGlossaryEl('a', 'term-card__rel', item.rel.text + ' ');
    link.href = item.rel.href;
    const arrow = createGlossaryEl('span', '', '›');
    arrow.setAttribute('aria-hidden', 'true');
    link.append(arrow);
    card.append(link);
  }
  return card;
}

function renderGlossaryCats() {
  const group = document.getElementById('glossaryCats');
  group.replaceChildren();
  [GLOSSARY_ALL].concat(GLOSSARY_CATS).forEach(function (cat) {
    const count = cat === GLOSSARY_ALL ? GLOSSARY.length : GLOSSARY.filter(function (g) { return g.cat === cat; }).length;
    const button = createGlossaryEl('button', 'pill', cat);
    button.type = 'button';
    button.dataset.cat = cat;
    button.setAttribute('aria-pressed', String(cat === glossaryState.cat));
    const badge = createGlossaryEl('span', 'pill__count', String(count));
    badge.setAttribute('aria-label', count + '개');
    button.append(badge);
    group.append(button);
  });
}

function getGlossaryStatus(count, start, end) {
  const scope = glossaryState.cat === GLOSSARY_ALL ? '' : glossaryState.cat + ' ';
  let text = scope + '용어 ' + count + '개';
  if (glossaryState.query) {
    const raw = document.getElementById('glossarySearch').value.trim();
    text = scope + '\'' + raw + '\' 검색 결과 ' + count + '개';
  }
  if (count > GLOSSARY_PAGE_SIZE) text += ' · ' + start + '–' + end + '번째';   // 여러 쪽일 때만 범위 표시
  return text;
}

function createPagerButton(className, page, label) {
  const button = createGlossaryEl('button', className);
  button.type = 'button';
  button.dataset.page = String(page);
  button.setAttribute('aria-label', label);
  return button;
}

function createPagerArrow(kind, page, disabled) {
  const button = createPagerButton('pager__arrow', page, kind === 'prev' ? '이전 쪽' : '다음 쪽');
  button.dataset.kind = kind;
  button.disabled = disabled;
  const path = kind === 'prev' ? 'M12.5 5 7.5 10l5 5' : 'M7.5 5l5 5-5 5';
  button.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="' + path + '"/></svg>';
  return button;
}

// 쪽 번호: ‹ 1 2 3 … › 한 쪽뿐이면 숨김
function renderGlossaryPager(pageCount) {
  const pager = document.getElementById('glossaryPager');
  pager.hidden = pageCount <= 1;
  if (pager.hidden) { pager.replaceChildren(); return; }
  const current = glossaryState.page;
  const buttons = [createPagerArrow('prev', current - 1, current === 1)];
  for (let page = 1; page <= pageCount; page += 1) {
    const button = createPagerButton('pager__num', page, page + '쪽');
    button.textContent = String(page);
    if (page === current) button.setAttribute('aria-current', 'page');
    buttons.push(button);
  }
  buttons.push(createPagerArrow('next', current + 1, current === pageCount));
  pager.replaceChildren(...buttons);
}

function renderGlossary() {
  const items = GLOSSARY.filter(matchesGlossary);
  const pageCount = Math.max(1, Math.ceil(items.length / GLOSSARY_PAGE_SIZE));
  glossaryState.page = Math.min(Math.max(glossaryState.page, 1), pageCount);
  const start = (glossaryState.page - 1) * GLOSSARY_PAGE_SIZE;
  const pageItems = items.slice(start, start + GLOSSARY_PAGE_SIZE);
  document.getElementById('glossaryList').replaceChildren(...pageItems.map(createTermCard));
  document.getElementById('glossaryStatus').textContent = getGlossaryStatus(items.length, start + 1, start + pageItems.length);
  document.getElementById('glossaryEmpty').hidden = items.length > 0;
  document.getElementById('glossarySearchClear').hidden = glossaryState.query === '';
  renderGlossaryPager(pageCount);
}

// 쪽을 넘기면 목록 맨 위로 올려 첫 카드부터 읽게 하고, 키보드 포커스는 쪽 번호에 남깁니다.
function handleGlossaryPage(event) {
  const button = event.target.closest('button[data-page]');
  if (!button || button.disabled || button.getAttribute('aria-current') === 'page') return;
  const kind = button.dataset.kind;
  glossaryState.page = Number(button.dataset.page);
  renderGlossary();
  document.getElementById('glossaryStatus').scrollIntoView({ block: 'start' });
  const pager = document.getElementById('glossaryPager');
  const same = kind ? pager.querySelector('[data-kind="' + kind + '"]:not(:disabled)') : null;
  (same || pager.querySelector('[aria-current="page"]')).focus({ preventScroll: true });
}

function handleGlossaryCat(event) {
  const button = event.target.closest('button[data-cat]');
  if (!button) return;
  glossaryState.cat = button.dataset.cat;
  glossaryState.page = 1;
  document.querySelectorAll('#glossaryCats .pill').forEach(function (pill) {
    pill.setAttribute('aria-pressed', String(pill === button));
  });
  renderGlossary();
}

function handleGlossarySearch() {
  glossaryState.query = normalizeGlossaryText(document.getElementById('glossarySearch').value);
  glossaryState.page = 1;
  renderGlossary();
}

function clearGlossarySearch() {
  const input = document.getElementById('glossarySearch');
  input.value = '';
  glossaryState.query = '';
  glossaryState.page = 1;
  renderGlossary();
  input.focus();
}

function handleGlossaryKey(event) {
  if (event.key === 'Escape' && event.target.value !== '') {
    event.preventDefault();
    clearGlossarySearch();
  }
}

// 결과가 없을 때: 검색어와 분류를 모두 처음 상태로 돌립니다.
function resetGlossary() {
  glossaryState.cat = GLOSSARY_ALL;
  renderGlossaryCats();
  clearGlossarySearch();
}

function initGlossary() {
  if (typeof GLOSSARY === 'undefined') return;          // 자료 파일을 못 읽으면 섹션을 비워 둠
  renderGlossaryCats();
  renderGlossary();
  document.getElementById('glossaryCats').addEventListener('click', handleGlossaryCat);
  document.getElementById('glossarySearch').addEventListener('input', handleGlossarySearch);
  document.getElementById('glossarySearch').addEventListener('keydown', handleGlossaryKey);
  document.getElementById('glossarySearchClear').addEventListener('click', clearGlossarySearch);
  document.getElementById('glossaryReset').addEventListener('click', resetGlossary);
  document.getElementById('glossaryPager').addEventListener('click', handleGlossaryPage);
}

// 페이지가 준비되면 이벤트를 연결하고 마지막 입력을 복원합니다.
function init() {
  document.getElementById('calcForm').addEventListener('submit', handleSubmit);
  document.getElementById('calcForm').addEventListener('input', handleFieldInput);
  document.getElementById('yearTableMore').addEventListener('click', toggleYearTable);
  SIM_CONTROLS.forEach(function (control) {
    const slider = document.getElementById(control.id);
    slider.addEventListener('input', handleSliderInput);
    slider.addEventListener('change', handleSliderChange);
  });
  document.getElementById('simReset').addEventListener('click', handleSimReset);
  document.getElementById('resetButton').addEventListener('click', resetForm);
  document.querySelector('.preset__chips').addEventListener('click', handlePresetClick);
  document.getElementById('reverseYears').addEventListener('change', handleReverseYears);
  document.getElementById('reverseApply').addEventListener('click', applyReverseSaving);
  document.getElementById('habitList').addEventListener('change', handleHabitChange);
  document.getElementById('habitApply').addEventListener('click', applyHabits);
  renderHeroExample();
  renderHabits(false);
  initGuMap();
  initHistory();
  initGlossary();
  const chartCanvas = document.getElementById('chartCanvas');
  chartCanvas.addEventListener('pointermove', handleChartPointer);
  chartCanvas.addEventListener('pointerleave', hideChartPointer);
  window.addEventListener('resize', redrawChartOnResize);

  if (loadLastInput()) {                               // 분기: 저장된 입력이 있으면 복원 후 바로 계산
    runCalculation();
  }
}

document.addEventListener('DOMContentLoaded', init);
