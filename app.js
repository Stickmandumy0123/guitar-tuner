import { detectPitch, midiToFreq, centsBetween, noteName, octave } from './pitch.js';

const TUNINGS = {
  'Standard': [40, 45, 50, 55, 59, 64],
  'Drop D': [38, 45, 50, 55, 59, 64],
  'Half step down (E♭)': [39, 44, 49, 54, 58, 63],
  'Drop C♯': [37, 44, 49, 54, 58, 63],
  'Whole step down (D)': [38, 43, 48, 53, 57, 62],
  'Drop C': [36, 43, 48, 53, 57, 62],
  'Drop B': [35, 42, 47, 52, 56, 61],
  'Drop A': [33, 40, 45, 50, 54, 59],
  'DADGAD': [38, 45, 50, 55, 57, 62],
  'Open D': [38, 45, 50, 54, 57, 62],
  'Open E': [40, 47, 52, 56, 59, 64],
  'Open G': [38, 43, 50, 55, 59, 62],
  'Open C': [36, 43, 48, 55, 60, 64],
};
const IN_TUNE = 4;      // cents counted as in tune
const HOLD_MS = 500;    // how long it must stay there to earn the tick
const GAUGES = [7, 5.5, 4.2, 3, 2.3, 1.7];
const LOWEST = 33, HIGHEST = 69;

const $ = id => document.getElementById(id);
const store = { get(k) { try { return JSON.parse(localStorage.getItem('tuner-' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('tuner-' + k, JSON.stringify(v)); } catch {} } };
const validNotes = n => Array.isArray(n) && n.length === 6 && n.every(m => Number.isInteger(m) && m >= LOWEST && m <= HIGHEST);

let custom = validNotes(store.get('custom')) ? store.get('custom') : [...TUNINGS['Drop D']];
let name = store.get('name');
if (!(name in TUNINGS) && name !== 'Custom') name = Object.keys(TUNINGS)[0];
let a4 = store.get('a4') >= 415 && store.get('a4') <= 466 ? store.get('a4') : 440;
let locked = -1, active = -1, done = Array(6).fill(false);
let goodSince = 0, badSince = 0, lastHeard = 0, history = [];
let ctx, analyser, stream, timer, buf, muteUntil = 0;

const notes = () => name === 'Custom' ? custom : TUNINGS[name];
const label = m => noteName(m) + octave(m);

/* ---------- strings and tunings ---------- */
$('tuning').innerHTML = [...Object.keys(TUNINGS), 'Custom'].map(n => `<option>${n}</option>`).join('');
$('strings').innerHTML = GAUGES.map((w, i) => `<button class="string" data-i="${i}" style="--w:${w}">
  <svg class="wire" viewBox="0 0 20 100" preserveAspectRatio="none" aria-hidden="true"><path d="M10 0Q20 50 10 100"/></svg>
  <span class="peg"></span><span class="mark"></span></button>`).join('');
const els = [...document.querySelectorAll('.string')];

function drawStrings() {
  els.forEach((el, i) => {
    const m = notes()[i];
    el.querySelector('.peg').textContent = noteName(m);
    el.setAttribute('aria-label', `String ${6 - i}, ${label(m)}${done[i] ? ', in tune' : ''}`);
    el.setAttribute('aria-pressed', i === locked);
    el.classList.toggle('active', i === active);
    const mark = el.querySelector('.mark');
    if (done[i] !== el.classList.contains('done') || !mark.hasChildNodes()) {
      el.classList.toggle('done', done[i]);
      mark.innerHTML = done[i] ? '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 13 5 5 9-11"/></svg>' : 6 - i;
    }
  });
  $('tuning').value = name;
  $('autoPanel').hidden = locked >= 0;
  $('editPanel').hidden = locked < 0;
  if (locked >= 0) {
    const m = notes()[locked];
    $('editNote').textContent = label(m);
    $('down').disabled = m <= LOWEST; $('up').disabled = m >= HIGHEST;
  }
}
function resetReading() { history = []; goodSince = badSince = 0; active = -1; idle(); drawStrings(); }

$('tuning').onchange = e => { name = e.target.value; store.set('name', name); done.fill(false); resetReading(); };
$('a4').value = a4;
$('a4').onchange = e => {
  a4 = Math.min(466, Math.max(415, Math.round(+e.target.value) || 440));
  e.target.value = a4; store.set('a4', a4); done.fill(false); resetReading();
};
els.forEach((el, i) => el.onclick = () => { locked = locked === i ? -1 : i; resetReading(); });
$('auto').onclick = () => { locked = -1; resetReading(); };
const step = d => () => {
  custom = [...notes()]; custom[locked] += d; name = 'Custom';
  store.set('custom', custom); store.set('name', name);
  done[locked] = false; resetReading();
};
$('down').onclick = step(-1); $('up').onclick = step(1);

/* ---------- reference tone ---------- */
$('hear').onclick = async () => {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  await ctx.resume();
  const t = ctx.currentTime, f = midiToFreq(notes()[locked], a4), out = ctx.createGain();
  out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.35, t + 0.01); out.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
  out.connect(ctx.destination);
  for (let h = 1; h <= 6; h++) { // overtones, so low notes are audible on a phone speaker
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = f * h; g.gain.value = 0.5 / h; o.connect(g).connect(out); o.start(t); o.stop(t + 2.5);
  }
  muteUntil = performance.now() + 2700; // never tune against our own tone
};

const PICK = '<svg class="pick" viewBox="0 0 88 100" aria-hidden="true"><path d="M44 100C30 100 0 44 0 24 0 8 20 0 44 0s44 8 44 24c0 20-30 76-44 76Z"></path></svg>';

/* ---------- readout ---------- */
let shown;
function show({ note = PICK, say, detail, cents = 0, on = false, ok = false }) {
  if (shown !== note) $('note').innerHTML = shown = note;
  if ($('say').textContent !== say) $('say').textContent = say;
  if ($('detail').textContent !== detail) $('detail').textContent = detail;
  $('marker').style.transform = `translateX(${Math.max(-50, Math.min(50, cents)) * 0.98}%)`;
  $('marker').classList.toggle('on', on);
  document.body.classList.toggle('ok', ok);
}
const big = m => `${noteName(m)}<sub>${octave(m)}</sub>`;
function idle() {
  const m = locked >= 0 ? notes()[locked] : null;
  if (!analyser) return show({ note: m ? big(m) : PICK, say: 'Ready to tune', detail: 'Allow the microphone, then pluck one string at a time.' });
  if (done.every(Boolean)) return show({ note: 'Done', say: 'All six strings are in tune', detail: 'Play each one once more. The tick goes away if a string slipped.', ok: true });
  const left = done.filter(d => !d).length;
  show({ note: m ? big(m) : PICK, say: m ? `Pluck string ${6 - locked}` : 'Pluck a string',
    detail: done.some(Boolean) ? `${left} ${left === 1 ? 'string' : 'strings'} left.` : 'One at a time, and let it ring.' });
}
function amount(c) {
  const a = Math.round(Math.abs(c)), semis = Math.floor(a / 100), rest = a % 100, parts = [];
  if (semis) parts.push(`${semis} ${semis === 1 ? 'semitone' : 'semitones'}`);
  if (rest) parts.push(`${rest} ${rest === 1 ? 'cent' : 'cents'}`);
  return parts.join(' + ');
}

/* ---------- listening ---------- */
function listen() {
  const now = performance.now();
  if (now < muteUntil) return;
  analyser.getFloatTimeDomainData(buf);
  const { freq, rms } = detectPitch(buf, ctx.sampleRate);
  if (!freq) {
    goodSince = badSince = 0;
    if (active >= 0 && now - lastHeard > 1800) resetReading();
    return;
  }
  if (history.length && Math.abs(centsBetween(freq, history.at(-1))) > 80) { history = []; goodSince = badSince = 0; }
  history.push(freq); if (history.length > 5) history.shift();
  if (history.length < 3) return; // skips the pick noise
  lastHeard = now;
  const f = [...history].sort((a, b) => a - b)[history.length >> 1];

  const goals = notes().map(m => midiToFreq(m, a4));
  const near = locked >= 0 ? locked : goals.reduce((b, g, i) => Math.abs(centsBetween(f, g)) < Math.abs(centsBetween(f, goals[b])) ? i : b, 0);
  if (near !== active) { goodSince = badSince = 0; active = near; }
  const c = centsBetween(f, goals[active]), ok = Math.abs(c) <= IN_TUNE;

  if (ok) { badSince = 0; goodSince ||= now; } else { goodSince = 0; badSince ||= now; }
  if (ok && !done[active] && now - goodSince >= HOLD_MS) {
    done[active] = true; navigator.vibrate?.(60);
    $('live').textContent = `String ${6 - active} is in tune`;
  }
  if (Math.abs(c) > IN_TUNE * 2 && done[active] && now - badSince >= HOLD_MS) done[active] = false;

  els[active].style.setProperty('--amp', Math.min(0.7, 0.12 + rms * 5).toFixed(2));
  drawStrings();
  const m = notes()[active], heard = Math.round(69 + 12 * Math.log2(f / a4));
  show({
    note: big(m), cents: c, on: true, ok,
    say: ok ? (done[active] ? 'In tune' : 'Hold it there') : `${c < 0 ? 'Tighten: up' : 'Loosen: down'} ${amount(c)}`,
    detail: Math.abs(c) > 500 ? `Hearing ${label(heard)}, far from ${label(m)}. Is this string ${6 - active}?`
      : `String ${6 - active}: now ${label(heard)} (${f.toFixed(1)}\u00a0Hz), goal ${label(m)} (${goals[active].toFixed(1)}\u00a0Hz)`,
  });
}

function stop(say, detail) {
  clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); analyser = stream = null;
  active = -1; drawStrings(); show({ say, detail });
  $('start').hidden = false; $('start').disabled = false; $('start').textContent = 'Try again';
}
$('start').onclick = async () => {
  $('start').disabled = true; $('start').textContent = 'Waiting for microphone';
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw { name: 'Unsupported' };
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume();
    // Voice clean-up filters would eat a ringing string
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    await ctx.resume();
    analyser = ctx.createAnalyser(); analyser.fftSize = 8192; buf = new Float32Array(8192);
    ctx.createMediaStreamSource(stream).connect(analyser);
    stream.getAudioTracks()[0].onended = () => stop('Microphone disconnected', 'Plug it back in, then try again.');
    timer = setInterval(listen, 50);
    $('start').hidden = true;
    keepAwake(); resetReading();
  } catch (e) {
    stop(...({
      NotAllowedError: ['Microphone is blocked', 'Allow the microphone for this page in your browser settings, then try again.'],
      NotFoundError: ['No microphone found', 'Connect one, then try again.'],
      NotReadableError: ['Microphone is busy', 'Close other apps that use it, then try again.'],
      Unsupported: ['This browser can’t use the microphone here', 'Open the page over https in Chrome, Safari or Firefox.'],
    }[e.name] ?? ['The microphone did not start', 'Reload the page and try again.']));
  }
};
const keepAwake = () => navigator.wakeLock?.request('screen').catch(() => {});
document.addEventListener('visibilitychange', () => { if (!document.hidden && analyser) { ctx.resume(); keepAwake(); } });

drawStrings(); idle();
