'use strict';

const btn = document.getElementById('rec');
const text = document.getElementById('text');
const err = document.getElementById('err');

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

// ?debug=1 — журнал событий на экране; ?reuse=1 — один объект распознавания на все нажатия.
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const REUSE = params.has('reuse');

// На iPhone Safari держит микрофон ещё ~3-4 с после конца распознавания; новый start() в это
// время не захватывает микрофон (aborted / No speech detected). Поэтому после записи — пауза.
// ?cooldown=0 выключает паузу, ?cooldown=N задаёт её в миллисекундах.
const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const COOLDOWN_MS = params.has('cooldown') ? Number(params.get('cooldown')) || 0 : IS_IOS ? 4000 : 0;

const T0 = performance.now();
const logLines = [];
function log(msg) {
  if (!DEBUG) return;
  const t = ((performance.now() - T0) / 1000).toFixed(2).padStart(7);
  logLines.push(`${t}s ${msg}`);
  const pre = document.getElementById('dbg');
  pre.textContent = logLines.join('\n');
  pre.scrollTop = pre.scrollHeight;
}

let rec = null;
let shared = null;
let running = false;
let attempt = 0;
let lastEndAt = 0;

function setRunning(value) {
  running = value;
  btn.textContent = value ? 'Стоп' : 'Говорить';
  btn.classList.toggle('on', value);
}

let cooldownTimer = null;
function startCooldown() {
  if (!COOLDOWN_MS) return;
  const until = performance.now() + COOLDOWN_MS;
  btn.disabled = true;
  log(`пауза ${COOLDOWN_MS} мс`);
  clearInterval(cooldownTimer);
  const tick = () => {
    const left = until - performance.now();
    if (left <= 0) {
      clearInterval(cooldownTimer);
      cooldownTimer = null;
      btn.disabled = false;
      btn.textContent = 'Говорить';
      log('пауза закончилась');
      return;
    }
    btn.textContent = `Подождите… ${Math.ceil(left / 1000)}`;
  };
  tick();
  cooldownTimer = setInterval(tick, 200);
}

// Сессия закончилась (end или error): один раз сбрасываем кнопку и включаем паузу.
function endSession(r) {
  if (rec !== r || !running) return;
  setRunning(false);
  startCooldown();
}

function show(final, interim) {
  text.textContent = '';
  const f = document.createElement('span');
  f.textContent = final;
  const i = document.createElement('span');
  i.className = 'interim';
  i.textContent = interim ? ` ${interim}` : '';
  text.append(f, i);
}

function bind(r) {
  for (const ev of ['start', 'audiostart', 'soundstart', 'speechstart', 'speechend', 'soundend', 'audioend', 'nomatch']) {
    r.addEventListener(ev, () => log(`#${attempt} ${ev}`));
  }
  r.onresult = (e) => {
    const final = [];
    const interim = [];
    for (let k = 0; k < e.results.length; k++) {
      const res = e.results[k];
      (res.isFinal ? final : interim).push(res[0].transcript.trim());
    }
    log(`#${attempt} result final="${final.join(' ')}" interim="${interim.join(' ')}"`);
    show(final.join(' '), interim.join(' '));
  };
  r.onerror = (e) => {
    log(`#${attempt} ERROR ${e.error} ${e.message || ''}`);
    err.textContent = `Ошибка: ${e.error}${e.message ? ' — ' + e.message : ''}`;
    endSession(r);
  };
  r.onend = () => {
    lastEndAt = performance.now();
    log(`#${attempt} end (running was ${running})`);
    endSession(r);
  };
}

function getRecognition() {
  let r;
  if (REUSE) {
    if (!shared) {
      shared = new SR();
      bind(shared);
    }
    r = shared;
  } else {
    r = new SR();
    bind(r);
  }
  r.lang = 'ru-RU';
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  return r;
}

btn.addEventListener('click', () => {
  log(`click running=${running}`);
  if (running) {
    log(`#${attempt} stop()`);
    rec.stop();
    return;
  }
  if (!SR) {
    err.textContent = 'Распознавание речи не поддерживается в этом браузере';
    log('API нет');
    return;
  }
  attempt += 1;
  rec = getRecognition();
  show('', '');
  err.textContent = '';
  const since = lastEndAt ? Math.round(performance.now() - lastEndAt) : null;
  try {
    rec.start();
    setRunning(true);
    log(`#${attempt} start() ok, ${REUSE ? 'тот же объект' : 'новый объект'}, с прошлого end: ${since ?? '—'} мс`);
  } catch (e) {
    err.textContent = `Ошибка: ${e.name} — ${e.message}`;
    log(`#${attempt} start() бросил ${e.name}: ${e.message}`);
  }
});

if (DEBUG) {
  document.getElementById('debugBox').hidden = false;
  log(`UA: ${navigator.userAgent}`);
  log(`пауза после записи: ${COOLDOWN_MS} мс (iOS: ${IS_IOS})`);
  log(`режим: ${REUSE ? 'reuse' : 'new-each-time'}, API: ${window.SpeechRecognition ? 'SpeechRecognition' : window.webkitSpeechRecognition ? 'webkitSpeechRecognition' : 'нет'}, standalone: ${matchMedia('(display-mode: standalone)').matches || navigator.standalone === true}`);
  document.getElementById('dbgCopy').addEventListener('click', async () => {
    const msg = document.getElementById('dbgMsg');
    try {
      await navigator.clipboard.writeText(logLines.join('\n'));
      msg.textContent = 'Скопировано';
    } catch {
      msg.textContent = 'Не вышло: выдели текст журнала и скопируй вручную';
    }
  });
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
