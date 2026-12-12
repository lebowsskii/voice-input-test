'use strict';

const btn = document.getElementById('rec');
const text = document.getElementById('text');
const err = document.getElementById('err');

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
let running = false;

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

btn.addEventListener('click', () => {
  if (running) {
    rec.stop();
    return;
  }
  if (!SR) {
    err.textContent = 'Распознавание речи не поддерживается в этом браузере';
    return;
  }
  const r = new SR();
  rec = r;
  r.lang = 'ru-RU';
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;

  show('', '');
  err.textContent = '';

  r.onresult = (e) => {
    const final = [];
    const interim = [];
    for (let k = 0; k < e.results.length; k++) {
      const res = e.results[k];
      (res.isFinal ? final : interim).push(res[0].transcript.trim());
    }
    show(final.join(' '), interim.join(' '));
  };
  r.onerror = (e) => {
    err.textContent = `Ошибка: ${e.error}${e.message ? ' — ' + e.message : ''}`;
    if (rec === r) setRunning(false);
  };
  r.onend = () => {
    if (rec === r) setRunning(false);
  };

  try {
    r.start();
    setRunning(true);
  } catch (e) {
    err.textContent = `Ошибка: ${e.name} — ${e.message}`;
  }
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
