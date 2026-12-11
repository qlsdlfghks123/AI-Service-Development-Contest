// ===== AI 내 집 마련 코치 (화면) =====
// 흐름: 계산기가 계산할 때마다 조건을 기억 → 버튼을 누르면 계산기 함수로 시나리오 숫자를 미리 계산
//       → api/coach 서버 함수로 보냄 → 생성형 AI가 쓴 해설과 실행 계획 3가지를 화면에 그림
// 숫자를 AI가 지어내지 않도록, AI에게는 계산기(script.js 의 calculateYears 등)가 계산한 결과만 보냅니다.

let coachValues = null;      // 마지막으로 계산한 조건 (숫자)
let coachResult = null;      // 마지막 계산 결과
let coachAnsweredKey = '';   // 지금 보이는 답변이 어떤 조건 기준인지
let coachBusy = false;

// 조건을 비교용 글자로 바꿉니다.
function getCoachKey(values) {
  return values ? JSON.stringify(values) : '';
}

// 계산 결과를 "약 8년 (2034년)" 같은 글자로 바꿉니다.
function describeResult(result) {
  if (!result) return '';
  if (result.status === 'already') return '이미 달성';
  if (result.status === 'impossible') return '50년 안에 달성 불가';
  return '약 ' + result.years + '년 (' + (BASE_YEAR + result.years) + '년)';
}

// 조건 일부만 바꿔 다시 계산합니다.
function tryScenario(change) {
  return calculateYears(Object.assign({}, coachValues, change));
}

// 지금 목표 가격이 지도에서 고른 지역 가격이면 그 지역 이름을 돌려줍니다.
function getSelectedPlace() {
  if (typeof selectedGu === 'undefined' || !selectedGu || !openedRegion) return null;
  const place = openedRegion.districts.find(function (d) { return d.name === selectedGu; });
  if (!place) return null;
  const price = getGuPrice(place, getPriceBasis());
  if (Math.round(price) !== Math.round(coachValues.targetPrice)) return null;   // 분기: 고른 뒤 목표 가격을 직접 바꿈
  return { region: openedRegion, name: openedRegion.name + ' ' + selectedGu };
}

// 같은 시도 안에서 목표보다 싼 지역 3곳을 골라 소요 기간을 계산합니다.
function getCheaperPlaces(place) {
  const basis = getPriceBasis();
  return place.region.districts
    .map(function (d) { return { name: place.region.name + ' ' + d.name, price: getGuPrice(d, basis) }; })
    .filter(function (d) { return d.price > 0 && d.price < coachValues.targetPrice * 0.95; })
    .sort(function (a, b) { return b.price - a.price; })
    .slice(0, 3);
}

// AI에게 보낼 시나리오 목록을 계산기로 미리 계산합니다.
function buildScenarios() {
  const v = coachValues;
  const list = [];
  function add(label, result) { list.push({ label: label, outcome: describeResult(result) }); }

  add('지금 조건 그대로', coachResult);
  [30, 50, 100].forEach(function (extra) {
    add('월 저축액을 ' + extra + '만원 늘려 ' + formatMoney(v.monthlySaving + extra) + '으로', tryScenario({ monthlySaving: v.monthlySaving + extra }));
  });
  if (coachResult.status !== 'already') {
    [5, 10].forEach(function (years) {
      const need = findNeededSaving(v, years);
      list.push({ label: years + '년 안에 사려면 필요한 월 저축액', outcome: need === null ? '현실적으로 불가' : formatMoney(need) });
    });
  }
  [10, 20].forEach(function (cut) {
    const price = Math.round(v.targetPrice * (1 - cut / 100));
    add('목표 가격을 ' + cut + '% 낮춰 ' + formatMoney(price) + '으로', tryScenario({ targetPrice: price }));
  });
  add('저축 수익률을 연 ' + (v.returnRate + 2) + '%로 (2%p 높임)', tryScenario({ returnRate: v.returnRate + 2 }));
  add('집값이 오르지 않는다면 (상승률 0%)', tryScenario({ riseRate: 0 }));
  add('집값이 연 ' + (v.riseRate + 2) + '%씩 오른다면', tryScenario({ riseRate: v.riseRate + 2 }));

  const place = getSelectedPlace();
  if (place) {
    getCheaperPlaces(place).forEach(function (d) {
      add('같은 지역의 다른 곳: ' + d.name + ' (중간 거래가 ' + formatMoney(d.price) + ')', tryScenario({ targetPrice: d.price }));
    });
  }
  return { scenarios: list, region: place ? place.name : '' };
}

// 현재 달성률(%)
function getProgressRate() {
  const budget = coachValues.currentAsset + coachValues.loanAmount;
  return Math.min(100, Math.round(budget / coachValues.targetPrice * 100));
}

// 계산기가 계산할 때마다 불립니다. 기준 문구와 버튼 상태를 바꿉니다.
function onCoachCalculated(result) {
  if (!result || !lastValues) return;
  coachValues = Object.assign({}, lastValues);
  coachResult = result;
  const v = coachValues;
  document.getElementById('coachBasisText').textContent =
    '자산 ' + formatMoney(v.currentAsset) + ', 월 저축 ' + formatMoney(v.monthlySaving) + ', 목표 ' + formatMoney(v.targetPrice) +
    ' → ' + describeResult(result);
  document.getElementById('coachButton').disabled = coachBusy;
  const stale = document.getElementById('coachStale');
  if (stale) stale.hidden = coachAnsweredKey === getCoachKey(coachValues);
}

// 글자를 넣은 요소를 만듭니다. (AI가 쓴 글은 HTML로 해석하지 않고 글자로만 넣음)
function el(tag, className, textValue) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textValue) node.textContent = textValue;
  return node;
}

function renderCoachLoading() {
  const box = document.getElementById('coachAnswer');
  box.replaceChildren();
  box.setAttribute('aria-busy', 'true');
  const wrap = el('div', 'coach__loading');
  wrap.append(el('p', 'coach__answer-label', 'AI 코치의 답변'));
  wrap.append(el('p', 'coach__loading-text', 'AI 코치가 내 조건과 시나리오 결과를 읽고 계획을 쓰고 있습니다. 10초쯤 걸립니다.'));
  const bars = el('div', 'coach__skeleton');
  for (let i = 0; i < 4; i++) bars.append(el('span'));
  wrap.append(bars);
  box.append(wrap);
}

function renderCoachError(message) {
  const box = document.getElementById('coachAnswer');
  box.replaceChildren();
  box.setAttribute('aria-busy', 'false');
  const wrap = el('div', 'coach__error');
  wrap.append(el('p', 'coach__answer-label', 'AI 코치의 답변'));
  wrap.append(el('p', 'coach__error-text', message));
  box.append(wrap);
}

function renderCoachAnswer(data) {
  const box = document.getElementById('coachAnswer');
  box.replaceChildren();
  box.setAttribute('aria-busy', 'false');

  const head = el('div', 'coach__head');
  head.append(el('p', 'coach__answer-label', 'AI 코치의 답변'));
  const stale = el('p', 'coach__stale', '계산 조건이 바뀌었습니다. 새 조건으로 다시 받아 보세요.');
  stale.id = 'coachStale';
  stale.hidden = true;
  head.append(stale);
  box.append(head);

  box.append(el('h3', 'coach__headline', data.headline));
  box.append(el('p', 'coach__explain', data.explanation));

  const list = el('ol', 'coach__plans');
  (data.plans || []).forEach(function (plan, i) {
    const item = el('li', 'coach__plan');
    item.append(el('span', 'coach__plan-no', String(i + 1)));
    const body = el('div', 'coach__plan-body');
    body.append(el('h4', 'coach__plan-title', plan.title));
    body.append(el('p', 'coach__plan-action', plan.action));
    body.append(el('p', 'coach__plan-effect', plan.effect));
    item.append(body);
    list.append(item);
  });
  box.append(list);
  box.append(el('p', 'coach__caution', data.caution));
  box.append(el('p', 'coach__by', '생성형 AI(OpenAI)가 계산기 결과를 바탕으로 쓴 답변입니다.'));
}

// 버튼을 누르면 시나리오를 계산해 서버 함수로 보냅니다.
async function askCoach() {
  if (!coachValues || coachBusy) return;
  coachBusy = true;
  const button = document.getElementById('coachButton');
  button.disabled = true;
  button.textContent = 'AI 코치가 계획을 쓰는 중…';
  renderCoachLoading();

  const built = buildScenarios();
  const payload = {
    values: coachValues,
    result: {
      status: coachResult.status,
      years: coachResult.status === 'achieved' ? coachResult.years : null,
      goalYear: coachResult.status === 'achieved' ? BASE_YEAR + coachResult.years : null,
      progressRate: getProgressRate()
    },
    region: built.region,
    scenarios: built.scenarios,
    note: document.getElementById('coachNote').value.trim(),
    baseYear: BASE_YEAR
  };
  const askedKey = getCoachKey(coachValues);

  try {
    const res = await fetch('api/coach', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(function () { return {}; });
    if (!res.ok || !data.headline) {                 // 분기: 서버나 AI 오류
      renderCoachError(data.error || 'AI 코치와 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    } else {
      coachAnsweredKey = askedKey;
      renderCoachAnswer(data);
      document.getElementById('coachStale').hidden = askedKey === getCoachKey(coachValues);
    }
  } catch (e) {                                      // 분기: 인터넷 연결 문제
    renderCoachError('인터넷 연결을 확인한 뒤 다시 시도해 주세요.');
  } finally {
    coachBusy = false;
    button.disabled = !coachValues;
    button.textContent = 'AI 코치에게 계획 받기';
  }
}

function updateCoachCount() {
  document.getElementById('coachCount').textContent = document.getElementById('coachNote').value.length;
}

// 계산기의 runCalculation()이 끝날 때마다 코치에게도 알려 주도록 감쌉니다.
(function hookCalculator() {
  const original = runCalculation;
  runCalculation = function (options) {
    const result = original(options);
    onCoachCalculated(result);
    return result;
  };
  const originalReset = resetForm;
  resetForm = function () {
    originalReset();
    coachValues = null;
    coachResult = null;
    document.getElementById('coachButton').disabled = true;
    document.getElementById('coachBasisText').textContent = '먼저 위 계산기에서 계산하기를 눌러 주세요.';
  };
})();

document.addEventListener('DOMContentLoaded', function () {
  document.getElementById('coachButton').addEventListener('click', askCoach);
  document.getElementById('coachNote').addEventListener('input', updateCoachCount);
  if (lastValues && !coachValues) onCoachCalculated(calculateYears(lastValues));   // 분기: 저장된 입력으로 이미 계산됨
});
