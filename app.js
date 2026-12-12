'use strict';

const btn = document.getElementById('rec');
const text = document.getElementById('text');
const err = document.getElementById('err');

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

// ?debug=1 — журнал событий на экране; ?reuse=1 — один объект распознавания на все запуски;
// ?continuous=0 — режим «одна фраза» у движка; ?restart=мс — пауза перед перезапуском (по умолчанию 300).
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const REUSE = params.has('reuse');
const CONTINUOUS = params.get('continuous') !== '0';
const RESTART_MS = params.has('restart') ? Number(params.get('restart')) || 0 : 300;

// Safari сам обрывает сессию после секунды тишины. Пока пользователь не нажал «Стоп»,
// страница перезапускает распознавание и склеивает текст из всех сессий.
const IDLE_LIMIT_MS = 60000; // столько тишины подряд — и слушать перестаём
const ABORT_STREAK_LIMIT = 2; // подряд столько aborted без единого слова — микрофон не включился
// Ошибки, после которых перезапуск бессмыслен. no-speech и aborted — не ошибки, а «пока тихо».
const SOFT_ERRORS = new Set(['no-speech', 'aborted']);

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
let listening = false; // пользователь нажал «Говорить» и ещё не нажал «Стоп»
let restartTimer = null;
let attempt = 0;
let lastEndAt = 0;
let lastActivityAt = 0;
let abortStreak = 0;
let committed = ''; // текст из закончившихся сессий
let sessionFinal = '';
let sessionInterim = '';

const join = (...parts) => parts.filter(Boolean).join(' ');

function setButton() {
  btn.textContent = listening ? 'Стоп' : 'Говорить';
  btn.classList.toggle('on', listening);
}

function render() {
  text.textContent = '';
  const f = document.createElement('span');
  f.textContent = join(committed, sessionFinal);
  const i = document.createElement('span');
  i.className = 'interim';
  i.textContent = sessionInterim ? ` ${sessionInterim}` : '';
  text.append(f, i);
}

// Перенос текста текущей сессии в общий; недофинализированное тоже забираем.
function flushSession() {
  committed = join(committed, sessionFinal, sessionInterim);
  sessionFinal = '';
  sessionInterim = '';
}

function stopListening(message) {
  listening = false;
  clearTimeout(restartTimer);
  restartTimer = null;
  if (rec) {
    try {
      rec.stop();
    } catch {
      /* сессия уже закончилась */
    }
  }
  flushSession();
  render();
  setButton();
  if (message) err.textContent = message;
}

function bind(r) {
  for (const ev of ['start', 'audiostart', 'soundstart', 'speechstart', 'speechend', 'soundend', 'audioend', 'nomatch']) {
    r.addEventListener(ev, () => log(`#${attempt} ${ev}`));
  }
  r.onresult = (e) => {
    if (rec !== r) return;
    const final = [];
    const interim = [];
    for (let k = 0; k < e.results.length; k++) {
      const res = e.results[k];
      (res.isFinal ? final : interim).push(res[0].transcript.trim());
    }
    sessionFinal = final.join(' ');
    sessionInterim = interim.join(' ');
    lastActivityAt = performance.now();
    abortStreak = 0;
    log(`#${attempt} result final="${sessionFinal}" interim="${sessionInterim}"`);
    render();
  };
  r.onerror = (e) => {
    if (rec !== r) return;
    log(`#${attempt} ERROR ${e.error} ${e.message || ''}`);
    if (e.error === 'aborted') abortStreak += 1;
    if (SOFT_ERRORS.has(e.error)) {
      if (listening && abortStreak >= ABORT_STREAK_LIMIT) {
        stopListening('Микрофон не включился. Нажми «Говорить» ещё раз.');
      }
      return; // дальше придёт end, и сессия перезапустится
    }
    stopListening(`Ошибка: ${e.error}${e.message ? ' — ' + e.message : ''}`);
  };
  r.onend = () => {
    if (rec !== r) return;
    lastEndAt = performance.now();
    log(`#${attempt} end (listening=${listening})`);
    flushSession();
    render();
    if (!listening) return;
    if (performance.now() - lastActivityAt > IDLE_LIMIT_MS) {
      stopListening('Долго не было речи, запись остановлена.');
      return;
    }
    restartTimer = setTimeout(startSession, RESTART_MS);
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
  r.continuous = CONTINUOUS;
  r.maxAlternatives = 1;
  return r;
}

function startSession() {
  restartTimer = null;
  if (!listening) return;
  attempt += 1;
  rec = getRecognition();
  sessionFinal = '';
  sessionInterim = '';
  const since = lastEndAt ? Math.round(performance.now() - lastEndAt) : null;
  try {
    rec.start();
    log(`#${attempt} start() ok, ${REUSE ? 'тот же объект' : 'новый объект'}, с прошлого end: ${since ?? '—'} мс`);
  } catch (e) {
    log(`#${attempt} start() бросил ${e.name}: ${e.message}`);
    stopListening(`Ошибка: ${e.name} — ${e.message}`);
  }
}

btn.addEventListener('click', () => {
  log(`click listening=${listening}`);
  if (listening) {
    log('стоп по кнопке');
    stopListening();
    return;
  }
  if (!SR) {
    err.textContent = 'Распознавание речи не поддерживается в этом браузере';
    log('API нет');
    return;
  }
  listening = true;
  committed = '';
  abortStreak = 0;
  lastActivityAt = performance.now();
  err.textContent = '';
  setButton();
  render();
  startSession();
});

if (DEBUG) {
  document.getElementById('debugBox').hidden = false;
  log(`UA: ${navigator.userAgent}`);
  log(`режим: ${REUSE ? 'reuse' : 'new-each-time'}, continuous: ${CONTINUOUS}, перезапуск через ${RESTART_MS} мс, API: ${window.SpeechRecognition ? 'SpeechRecognition' : window.webkitSpeechRecognition ? 'webkitSpeechRecognition' : 'нет'}, standalone: ${matchMedia('(display-mode: standalone)').matches || navigator.standalone === true}`);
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
