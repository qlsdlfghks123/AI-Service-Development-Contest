// ===== AI 내 집 마련 가능 지역 지도 =====
// 흐름: 문장 입력 → api/parse-goal(AI)이 지역·목표 기간·저축 증액 상한·대출 유지 여부로 정리
//       → 사용자가 확인·수정 → 계산기 함수(calculateYears, findNeededSaving)로 구·군마다 검산 → 지도·목록·상세에 표시
// AI는 문장을 조건으로 바꾸기만 하고, 기간과 필요 저축액, 지역 분류는 모두 이 파일의 계산이 정합니다.
// 기존 지도 코드(script.js)는 그대로 두고, 지도 기준이 '내 목표 기준'일 때만 몇몇 함수를 감싸서 동작을 더합니다.

const GOAL_EXAMPLE = '부산에서 10년 안에 집을 사고 싶어요. 월 저축은 지금보다 30만 원까지만 늘릴 수 있고, 대출은 그대로 두고 싶어요.';
const GOAL_STATES = {
  now: { label: '현재 저축으로 목표 기간 이내', short: '지금 저축으로 가능', rank: 0 },
  boost: { label: '저축을 늘리면 목표 기간 이내', short: '저축 늘리면 가능', rank: 1 },
  over: { label: '저축 상한까지 늘려도 목표 기간 초과', short: '목표 기간 초과', rank: 2 },
  none: { label: '시세 자료 없음', short: '시세 자료 없음', rank: 3 }
};

let goal = null;            // 확인한 조건: { regionId, years, extra, loanMode }

// ----- 1. 계산 (계산기와 같은 함수 사용) -----

// 지도 비교에 쓸 계산 조건: 계산기 값에서 대출만 목표 조건에 맞춥니다.
function getGoalValues(values) {
  if (!values || !goal) return null;
  return Object.assign({}, values, { loanAmount: goal.loanMode === 'none' ? 0 : values.loanAmount });
}

// 목표 기간 안에 사는지 (이미 살 수 있으면 0년)
function isWithinGoal(result) {
  return result.status !== 'impossible' && result.years <= goal.years;
}

// 지역 하나를 현재 저축과 저축 상한으로 각각 검산해 상태를 정합니다.
function classifyPlace(place, basis, values) {
  const price = getGuPrice(place, basis);
  const v = getGoalValues(values);
  if (price === 0 || !v) return { state: 'none', price: price };
  const now = estimateGuResult(price, v);
  const boosted = estimateGuResult(price, Object.assign({}, v, { monthlySaving: v.monthlySaving + goal.extra }));
  const state = isWithinGoal(now) ? 'now' : isWithinGoal(boosted) ? 'boost' : 'over';
  return { state: state, price: price, now: now, boosted: boosted };
}

// 기간 글자: 계산기와 같은 표현에 달성 연도를 붙입니다.
function getGoalWaitText(result) {
  return getWaitLabel(result) + (result.status === 'achieved' ? getGoalYearText(result) : '');
}

function isGoalView() {
  return goal !== null && document.querySelector('input[name="mapMetric"]:checked').value === 'goal';
}

// ----- 2. 기존 지도 함수 감싸기 (내 목표 기준일 때만 다르게 동작) -----

// 지도 칠하기: 상태별 색 + 범례
const originalPaintMap = paintMap;
paintMap = function (boxId, places) {
  if (!isGoalView()) return originalPaintMap(boxId, places);
  const basis = getPriceBasis();
  const values = readCalcValues();
  const counts = { now: 0, boost: 0, over: 0, none: 0 };
  places.forEach(function (place) {
    const state = classifyPlace(place, basis, values).state;
    counts[state] += 1;
    document.querySelectorAll('#' + boxId + ' [data-key="' + (place.id || place.name) + '"]').forEach(function (el) {
      el.dataset.step = 'goal-' + state;
    });
  });
  renderGoalLegend(counts, basis, values);
};

function renderGoalLegend(counts, basis, values) {
  document.getElementById('guLegendTitle').textContent = values
    ? '내 목표 기준: ' + goal.years + '년 안에, 월 저축 최대 +' + formatMoney(goal.extra) + ' (' + (basis === 'm84' ? '전용 84㎡ 안팎' : '모든 면적') + ' 중간 거래가)'
    : '계산기에 자산과 월 저축액을 넣으면 내 목표 기준으로 칠합니다.';
  document.getElementById('guLegend').replaceChildren(...Object.keys(GOAL_STATES).map(function (key) {
    const item = document.createElement('li');
    item.className = 'gu-legend__goal';
    item.innerHTML = '<span class="gu-legend__swatch"></span><span class="gu-legend__name"></span><span class="gu-legend__num"></span>';
    item.children[0].dataset.step = 'goal-' + key;
    item.children[1].textContent = GOAL_STATES[key].label;
    item.children[2].textContent = counts[key] + '곳';
    return item;
  }));
  document.getElementById('guLegendEnds').hidden = true;
}

// 목록 버튼: 상태 문구와 저축 상한 적용 기간을 함께 적습니다.
const originalCreatePlaceButton = createPlaceButton;
createPlaceButton = function (item, basis, values) {
  const li = originalCreatePlaceButton(item, basis, values);
  if (!isGoalView()) return li;
  const line = li.querySelector('.gu-btn__years');
  const info = classifyPlace(item.place, basis, values);
  line.dataset.goal = info.state;
  delete line.dataset.status;
  if (info.state === 'none') line.textContent = values ? GOAL_STATES.none.label : '';
  else if (info.state === 'now') line.textContent = GOAL_STATES.now.label + ' · ' + getWaitLabel(info.now);
  else line.textContent = GOAL_STATES[info.state].label + ' · 상한 적용 시 ' + getWaitLabel(info.boosted);
  return li;
};

// 목록 정렬: '소요 기간' 정렬은 상태(가능 → 늘리면 가능 → 초과 → 자료 없음) 다음 기간 순
const originalSortItems = sortItems;
sortItems = function (items, values) {
  if (!isGoalView() || placeSort.key !== 'years' || !values) return originalSortItems(items, values);
  const basis = getPriceBasis();
  const turn = placeSort.down ? -1 : 1;
  const keyed = items.map(function (item) {
    const info = classifyPlace(item.place, basis, values);
    const years = info.boosted ? (info.boosted.status === 'impossible' ? MAX_YEARS + 1 : info.boosted.years) : 99;
    return { item: item, rank: GOAL_STATES[info.state].rank, years: years, price: info.price };
  });
  keyed.sort(function (a, b) {
    if ((a.rank === 3) !== (b.rank === 3)) return a.rank === 3 ? 1 : -1;
    return ((a.rank - b.rank) || (a.years - b.years) || (a.price - b.price)) * turn;
  });
  return keyed.map(function (k) { return k.item; });
};

// 지도 위 이름표
const originalHandleAreaMove = handleAreaMove;
handleAreaMove = function (event) {
  originalHandleAreaMove(event);
  const tip = document.getElementById('mapTip');
  const area = event.target.closest('.area-map__area');
  if (tip.hidden || !area || !isGoalView()) return;
  const place = area.dataset.region ? findRegion(area.dataset.region) : findDistrict(area.dataset.gu);
  tip.textContent = place.name + ' · ' + GOAL_STATES[classifyPlace(place, getPriceBasis(), readCalcValues()).state].short;
};

// 상세: 목표 조건이 있으면 검산 결과와 월 저축 선택지를 더합니다.
const originalRenderGuDetail = renderGuDetail;
renderGuDetail = function (name) {
  originalRenderGuDetail(name);
  renderGuGoal(name);
};

// 지도를 다시 칠할 때마다 위쪽 요약도 맞춥니다.
const originalRenderExplorer = renderExplorer;
renderExplorer = function () {
  originalRenderExplorer();
  renderGoalSummary();
};
const originalRefreshGuEstimates = refreshGuEstimates;
refreshGuEstimates = function () {
  originalRefreshGuEstimates();
  renderGoalSummary();
  renderFinderCalc();
};

// "이 지역으로 다시 계산": 고른 월 저축 변경안이 있을 때만 월 저축액을 바꾸고, 대출 없이 조건이면 대출도 0으로 맞춥니다.
const originalApplySelectedGu = applySelectedGu;
applySelectedGu = function () {
  const pick = document.querySelector('input[name="goalSaving"]:checked');
  const usingGoal = goal !== null && !document.getElementById('guGoal').hidden;
  if (usingGoal && pick && pick.value !== 'keep') setFieldValue('monthlySaving', Number(pick.value));
  if (usingGoal && goal.loanMode === 'none') setFieldValue('loanAmount', 0);
  originalApplySelectedGu();
  if (usingGoal && pick && pick.value !== 'keep') {
    const status = document.getElementById('guStatus');
    status.insertAdjacentText('afterbegin', '월 저축액을 ' + formatMoney(Number(pick.value)) + '으로 바꾸고 ');
  }
};

// ----- 3. 상세와 요약 그리기 -----

function addRow(list, term, value, note) {
  const row = document.createElement('div');
  row.innerHTML = '<dt></dt><dd></dd>';
  row.children[0].textContent = term;
  row.children[1].textContent = value;
  if (note) {
    const small = document.createElement('dd');
    small.className = 'gu-detail__count';
    small.textContent = note;
    row.appendChild(small);
  }
  list.appendChild(row);
}

function renderGuGoal(name) {
  const box = document.getElementById('guGoal');
  const values = readCalcValues();
  if (!goal || !values) { box.hidden = true; resetApplyLabel(); return; }
  const district = findDistrict(name);
  const basis = getPriceBasis();
  const info = classifyPlace(district, basis, values);
  box.hidden = false;
  const status = document.getElementById('guGoalStatus');
  status.textContent = GOAL_STATES[info.state].label;
  status.dataset.goal = info.state;

  const list = document.getElementById('guGoalList');
  list.replaceChildren();
  const pickBox = document.getElementById('guGoalPick');
  if (info.state === 'none') { pickBox.hidden = true; return; }

  const v = getGoalValues(values);
  const boostedMonthly = v.monthlySaving + goal.extra;
  const need = findNeededSaving(Object.assign({}, v, { targetPrice: info.price }), goal.years);
  addRow(list, '중간 거래가', formatMoney(info.price), basis === 'm84' ? '전용 84㎡ 안팎 기준' : '모든 면적 기준');
  addRow(list, '현재 저축 기준 예상 기간', getGoalWaitText(info.now), '월 ' + formatMoney(v.monthlySaving));
  addRow(list, '저축 상한 적용 시 예상 기간', getGoalWaitText(info.boosted), '월 ' + formatMoney(boostedMonthly) + ' (+' + formatMoney(goal.extra) + ')');
  addRow(list, goal.years + '년 안에 사려면 필요한 월 저축액', need === null ? '현실적으로 어려움' : formatMoney(need),
    need === null ? '' : need <= v.monthlySaving ? '지금 저축으로 충분' : '지금보다 +' + formatMoney(need - v.monthlySaving));
  if (goal.loanMode === 'none' && values.loanAmount > 0) addRow(list, '대출 가정', '대출 없이 계산', '계산기 값 ' + formatMoney(values.loanAmount) + ' 대신');

  // 월 저축 선택지: 기본은 그대로. 사용자가 고를 때만 계산기에 반영
  const choices = [{ value: 'keep', text: '그대로 (월 ' + formatMoney(v.monthlySaving) + ')' }];
  if (goal.extra > 0) choices.push({ value: String(boostedMonthly), text: '상한 적용 (월 ' + formatMoney(boostedMonthly) + ')' });
  if (need !== null && need > v.monthlySaving && need !== boostedMonthly) choices.push({ value: String(need), text: '목표 필요액 (월 ' + formatMoney(need) + ')' });
  const wrap = document.getElementById('guGoalChoices');
  wrap.replaceChildren(...choices.map(function (c, i) {
    const label = document.createElement('label');
    label.className = 'gu-goal__choice';
    label.innerHTML = '<input type="radio" name="goalSaving"><span></span>';
    label.firstChild.value = c.value;
    label.firstChild.checked = i === 0;
    label.lastChild.textContent = c.text;
    return label;
  }));
  pickBox.hidden = false;
  document.getElementById('guApply').textContent = '이 지역으로 다시 계산';
}

function resetApplyLabel() {
  if (!selectedGu || !openedRegion) return;
  const price = getGuPrice(findDistrict(selectedGu), getPriceBasis());
  document.getElementById('guApply').textContent = formatMoney(price) + '을 목표 가격으로 적용';
}

// 지도 위쪽 요약: 조건, 기준 자료, 상태별 개수, 맞는 곳이 없을 때 가까운 후보
function renderGoalSummary() {
  const box = document.getElementById('goalSummary');
  if (!goal || typeof KOREA_DATA === 'undefined') { box.hidden = true; return; }
  const region = findRegion(goal.regionId);
  const values = readCalcValues();
  const basis = getPriceBasis();
  box.hidden = false;
  box.replaceChildren();

  const head = document.createElement('div');
  head.className = 'goal-summary__head';
  head.innerHTML = '<p class="goal-summary__label">내 목표 조건</p><p class="goal-summary__cond"></p><button class="link goal-summary__edit" type="button">조건 고치기</button>';
  head.children[1].textContent = region.name + ' · 목표 ' + goal.years + '년 · 월 저축 증액 상한 ' + formatMoney(goal.extra) + ' · 대출 ' + (goal.loanMode === 'none' ? '없이' : '가정 유지');
  head.children[2].addEventListener('click', function () { document.getElementById('finder').scrollIntoView({ block: 'start' }); document.getElementById('goalRegion').focus({ preventScroll: true }); });
  box.appendChild(head);

  const basisLine = document.createElement('p');
  basisLine.className = 'goal-summary__basis';
  basisLine.textContent = '기준: ' + (basis === 'm84' ? '전용 84㎡ 안팎' : '모든 면적') + ' 아파트 중간 거래가, 계약 ' + KOREA_DATA.period
    + (values ? ' · 계산기 조건: 자산 ' + formatMoney(values.currentAsset) + ', 월 저축 ' + formatMoney(values.monthlySaving) + ', 집값 상승률 ' + values.riseRate + '%, 저축 수익률 ' + values.returnRate + '%' : '');
  box.appendChild(basisLine);

  if (!values) {
    const warn = document.createElement('p');
    warn.className = 'goal-summary__warn';
    warn.innerHTML = '계산기에 현재 자산과 월 저축액을 넣으면 구·군별 결과가 나옵니다. <a class="link" href="#calc">계산기로 가기</a>';
    box.appendChild(warn);
    return;
  }

  const infos = region.districts.map(function (d) { return { name: d.name, info: classifyPlace(d, basis, values) }; });
  const count = function (s) { return infos.filter(function (x) { return x.info.state === s; }).length; };
  const counts = document.createElement('ul');
  counts.className = 'goal-summary__counts';
  ['now', 'boost', 'over', 'none'].forEach(function (s) {
    const li = document.createElement('li');
    li.innerHTML = '<span class="gu-legend__swatch"></span><span></span><strong></strong>';
    li.children[0].dataset.step = 'goal-' + s;
    li.children[1].textContent = GOAL_STATES[s].label;
    li.children[2].textContent = count(s) + '곳';
    counts.appendChild(li);
  });
  box.appendChild(counts);

  if (count('now') + count('boost') > 0) return;
  // 맞는 곳이 0개: 저축 상한을 적용했을 때 목표에 가장 가까운 후보 최대 2곳
  const near = infos.filter(function (x) { return x.info.state === 'over' && x.info.boosted.status !== 'impossible'; })
    .sort(function (a, b) { return a.info.boosted.years - b.info.boosted.years || a.info.price - b.info.price; })
    .slice(0, 2);
  const zero = document.createElement('div');
  zero.className = 'goal-summary__zero';
  const title = document.createElement('p');
  title.className = 'goal-summary__zero-title';
  title.textContent = region.name + '에는 ' + goal.years + '년 목표에 맞는 구·군이 없습니다.';
  zero.appendChild(title);
  if (near.length === 0) {
    const p = document.createElement('p');
    p.textContent = '저축 상한을 적용해도 모든 지역이 ' + getWaitLabel({ status: 'impossible' }) + '입니다. 목표 기간이나 저축 상한을 늘려 보세요.';
    zero.appendChild(p);
  } else {
    const p = document.createElement('p');
    p.textContent = '저축 상한을 적용했을 때 목표에 가장 가까운 후보:';
    zero.appendChild(p);
    const ul = document.createElement('ul');
    near.forEach(function (x) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'goal-summary__near';
      button.textContent = region.name + ' ' + x.name + ' · ' + getWaitLabel(x.info.boosted) + ', 목표보다 ' + (x.info.boosted.years - goal.years) + '년 더';
      button.addEventListener('click', function () {
        if (!openedRegion || openedRegion.id !== region.id) openRegion(region.id, x.name); else selectGu(x.name);
      });
      li.appendChild(button);
      ul.appendChild(li);
    });
    zero.appendChild(ul);
  }
  box.appendChild(zero);
}

// ----- 4. 입력 → AI 정리 → 확인 -----

function setFinderStatus(text, tone) {
  const el = document.getElementById('finderStatus');
  el.textContent = text;
  el.dataset.tone = tone || '';
}

function showCheck(id, text) {
  const el = document.getElementById(id + 'Check');
  el.hidden = !text;
  el.textContent = text ? '확인 필요: ' + text : '';
  document.getElementById(id).setAttribute('aria-invalid', String(Boolean(text)));
}

// 계산기 조건 요약 또는 빈 칸 안내
function renderFinderCalc() {
  const values = readCalcValues();
  const calc = document.getElementById('finderCalc');
  if (!calc) return;
  calc.textContent = values
    ? '계산기 조건으로 계산합니다: 자산 ' + formatMoney(values.currentAsset) + ', 월 저축 ' + formatMoney(values.monthlySaving) + ', 대출 가정 ' + formatMoney(values.loanAmount) + ', 집값 상승률 ' + values.riseRate + '%, 저축 수익률 ' + values.returnRate + '%'
    : '';
  document.getElementById('finderGuard').hidden = values !== null;
}

// AI 결과(또는 빈 값)로 확인 양식을 채웁니다.
function fillGoalForm(parsed, fromAi) {
  const form = document.getElementById('finderForm');
  form.hidden = false;
  document.getElementById('finderFormTitle').textContent = fromAi ? 'AI가 정리한 조건' : '조건 직접 입력';
  const region = parsed.region ? KOREA_DATA.regions.find(function (r) { return r.name === parsed.region; }) : null;
  document.getElementById('goalRegion').value = region ? region.id : '';
  document.getElementById('goalYears').value = parsed.years ? String(parsed.years) : '';
  document.getElementById('goalExtra').value = parsed.extraSaving !== null && parsed.extraSaving !== undefined ? String(parsed.extraSaving) : '';
  document.getElementById('goalLoan').value = parsed.loanMode === 'none' ? 'none' : 'keep';
  const unclear = parsed.unclear || [];
  const mention = parsed.regionMention ? '"' + parsed.regionMention + '"' : '';
  showCheck('goalRegion', fromAi && (!region || unclear.includes('region')) ? (mention ? mention + '을(를) 어느 지역으로 볼지 골라 주세요' : '문장에서 지역을 찾지 못했습니다') : '');
  showCheck('goalYears', fromAi && (!parsed.years || unclear.includes('years')) ? '몇 년 안에 사고 싶은지 적어 주세요' : '');
  showCheck('goalExtra', fromAi && (parsed.extraSaving === null || parsed.extraSaving === undefined || unclear.includes('extraSaving')) ? '월 저축을 최대 얼마까지 늘릴 수 있는지 적어 주세요 (못 늘리면 0)' : '');
  showCheck('goalLoan', fromAi && (parsed.loanMode === 'unknown' || unclear.includes('loanMode')) ? '대출 언급이 없어 계산기 값을 그대로 쓰도록 두었습니다' : '');
  renderFinderCalc();
  document.getElementById('finderFormError').textContent = '';
  const firstCheck = form.querySelector('[aria-invalid="true"]');
  (firstCheck || form.querySelector('.finder__submit')).focus({ preventScroll: true });
  form.scrollIntoView({ block: 'nearest' });
}

async function parseGoalText() {
  const text = document.getElementById('finderText').value.trim();
  if (text.length < 4) { setFinderStatus('지역과 기간이 들어간 문장을 적어 주세요. 예시로 체험하기를 눌러도 됩니다.', 'warn'); return; }
  const button = document.getElementById('finderParse');
  button.disabled = true;
  setFinderStatus('AI가 문장을 조건으로 정리하는 중입니다…', 'busy');
  try {
    const res = await fetch('api/parse-goal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text }) });
    const data = await res.json().catch(function () { return {}; });
    if (!res.ok || !data.result) throw new Error(data.error || 'AI 응답 오류');
    const r = data.result;
    const missing = ['region', 'years', 'extraSaving'].filter(function (k) { return r[k] === null || r[k] === undefined || (r.unclear || []).includes(k); });
    setFinderStatus(missing.length ? 'AI가 조건을 정리했습니다. 비어 있거나 확인이 필요한 칸을 채워 주세요.' : 'AI가 조건을 정리했습니다. 맞는지 확인해 주세요.', 'ok');
    fillGoalForm(r, true);
  } catch (e) {
    setFinderStatus('AI가 문장을 읽지 못했습니다(' + e.message + '). 아래에 조건을 직접 입력하면 지도 비교를 이어갈 수 있습니다.', 'warn');
    fillGoalForm({ region: null, years: null, extraSaving: null, loanMode: 'keep' }, false);
  } finally {
    button.disabled = false;
  }
}

function readNumber(id, min, max) {
  const n = parseNumber(document.getElementById(id).value);
  return n !== null && !Number.isNaN(n) && n >= min && n <= max ? n : null;
}

// 확인 → 지도 이동과 지역별 계산
function confirmGoal(event) {
  event.preventDefault();
  const regionId = document.getElementById('goalRegion').value;
  const years = readNumber('goalYears', 1, MAX_YEARS);
  const extra = readNumber('goalExtra', 0, 10000);
  const errors = [];
  showCheck('goalRegion', regionId ? '' : '지역을 골라 주세요');
  showCheck('goalYears', years !== null && Number.isInteger(years) ? '' : '1~' + MAX_YEARS + ' 사이 정수로 적어 주세요');
  showCheck('goalExtra', extra !== null ? '' : '0 이상 금액(만원)으로 적어 주세요. 못 늘리면 0');
  showCheck('goalLoan', '');
  if (!regionId) errors.push('희망 지역');
  if (years === null || !Number.isInteger(years)) errors.push('목표 기간');
  if (extra === null) errors.push('월 저축 증액 상한');
  if (errors.length) {
    document.getElementById('finderFormError').textContent = errors.join(', ') + '을(를) 확인해 주세요.';
    document.getElementById('finderForm').querySelector('[aria-invalid="true"]').focus();
    return;
  }
  if (!readCalcValues()) {
    document.getElementById('finderFormError').textContent = '계산기 조건이 비어 있습니다. 예시 조건으로 채우거나 계산기에 직접 입력해 주세요.';
    renderFinderCalc();
    document.getElementById('finderUsePreset').focus();
    return;
  }
  document.getElementById('finderFormError').textContent = '';
  goal = { regionId: regionId, years: years, extra: extra, loanMode: document.getElementById('goalLoan').value };

  const goalRadio = document.querySelector('input[name="mapMetric"][value="goal"]');
  goalRadio.disabled = false;
  goalRadio.checked = true;
  placeSort = { key: 'years', down: false };
  document.getElementById('guSearch').value = '';
  if (!openedRegion || openedRegion.id !== regionId) openRegion(regionId);
  else { clearGuSelection(); renderExplorer(); }
  setFinderStatus(findRegion(regionId).name + ' 구·군을 내 목표 기준으로 칠했습니다. 지도나 목록에서 지역을 고르면 자세한 결과가 나옵니다.', 'ok');
  document.getElementById('goalSummary').scrollIntoView({ block: 'start' });
}

function useStarterPreset() {
  applyPreset('starter');
  renderFinderCalc();
  setFinderStatus('계산기에 사회초년생 예시(자산 3,000만원, 월 저축 150만원, 대출 가정 2억원)를 채웠습니다.', 'ok');
}

function tryExample() {
  document.getElementById('finderText').value = GOAL_EXAMPLE;
  if (!readCalcValues()) useStarterPreset();
  parseGoalText();
}

function openManualForm() {
  setFinderStatus('');
  fillGoalForm({ region: null, years: null, extraSaving: null, loanMode: 'keep' }, false);
}

document.addEventListener('DOMContentLoaded', function () {
  if (typeof KOREA_DATA === 'undefined') { document.getElementById('finder').hidden = true; return; }
  const select = document.getElementById('goalRegion');
  KOREA_DATA.regions.forEach(function (r) {
    const option = document.createElement('option');
    option.value = r.id;
    option.textContent = r.full;
    select.appendChild(option);
  });
  document.getElementById('finderParse').addEventListener('click', parseGoalText);
  document.getElementById('finderExample').addEventListener('click', tryExample);
  document.getElementById('finderManual').addEventListener('click', openManualForm);
  document.getElementById('finderUsePreset').addEventListener('click', useStarterPreset);
  document.getElementById('finderForm').addEventListener('submit', confirmGoal);
  document.getElementById('finderText').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) parseGoalText();
  });
});
