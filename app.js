'use strict';

const btn = document.getElementById('rec');
const text = document.getElementById('text');
const err = document.getElementById('err');

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

// ?debug=1 — журнал событий на экране; ?reuse=1 — один объект распознавания на все нажатия;
// ?probe=0 — не проверять микрофон перед запуском (для сравнения).
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const REUSE = params.has('reuse');
const PROBE = params.get('probe') !== '0';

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
let busy = false;
let attempt = 0;
let lastEndAt = 0;

function setRunning(value) {
  running = value;
  btn.textContent = value ? 'Стоп' : 'Говорить';
  btn.classList.toggle('on', value);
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

// Проверка готовности микрофона: пробуем его захватить. Удалось — система его отдала,
// сразу отпускаем и можно запускать распознавание. Занят — повторяем до ~5 с.
async function waitForMic() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    log('probe: getUserMedia нет, проверка пропущена');
    return true;
  }
  const deadline = performance.now() + 5000;
  for (let n = 1; ; n++) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const track = stream.getAudioTracks()[0];
      log(`probe #${n}: микрофон захвачен (readyState=${track && track.readyState}, muted=${track && track.muted})`);
      stream.getTracks().forEach((t) => t.stop());
      return true;
    } catch (e) {
      log(`probe #${n}: ${e.name} ${e.message}`);
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') {
        err.textContent = 'Нет доступа к микрофону. Разреши его в настройках браузера.';
        return false;
      }
      if (performance.now() > deadline) {
        err.textContent = `Микрофон не готов: ${e.name}`;
        return false;
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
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
    if (rec === r) setRunning(false);
  };
  r.onend = () => {
    lastEndAt = performance.now();
    log(`#${attempt} end (running was ${running})`);
    if (rec === r) setRunning(false);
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

btn.addEventListener('click', async () => {
  log(`click running=${running} busy=${busy}`);
  if (running) {
    log(`#${attempt} stop()`);
    rec.stop();
    return;
  }
  if (busy) return;
  if (!SR) {
    err.textContent = 'Распознавание речи не поддерживается в этом браузере';
    log('API нет');
    return;
  }
  attempt += 1;
  err.textContent = '';

  if (PROBE) {
    busy = true;
    btn.disabled = true;
    btn.textContent = 'Проверяю микрофон…';
    const t = performance.now();
    const ok = await waitForMic();
    log(`#${attempt} проверка микрофона: ${ok ? 'ok' : 'не прошла'}, ${Math.round(performance.now() - t)} мс`);
    busy = false;
    btn.disabled = false;
    btn.textContent = 'Говорить';
    if (!ok) return;
  }

  rec = getRecognition();
  show('', '');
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
  log(`режим: ${REUSE ? 'reuse' : 'new-each-time'}, проверка микрофона: ${PROBE ? 'вкл' : 'выкл'}, API: ${window.SpeechRecognition ? 'SpeechRecognition' : window.webkitSpeechRecognition ? 'webkitSpeechRecognition' : 'нет'}, standalone: ${matchMedia('(display-mode: standalone)').matches || navigator.standalone === true}`);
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
