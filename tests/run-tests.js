import { clamp, fmtTime, fmtBytes } from '../js/ui-utils.js';
import { detectBeat } from '../js/beat-detector.js';
import { createDemoSong, DEMO_META } from '../js/demo-song.js';
import { separateInstant } from '../js/stem-separator.js';
import { EFFECT_IDS, EffectRack, createReverbImpulse } from '../js/effects-rack.js';

const resultsEl = document.getElementById('results');
const summaryEl = document.getElementById('summary');
const runBtn = document.getElementById('run');

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed');
}
function assertClose(actual, expected, tolerance, label) {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > tolerance) {
    throw new Error(`${label || 'Value'}: expected ${expected} ± ${tolerance}, got ${actual}`);
  }
}

function addRow(name, status, detail = '') {
  const li = document.createElement('li');
  li.className = 'test';
  const top = document.createElement('div'); top.className = 'top';
  const mark = document.createElement('span'); mark.className = `mark ${status}`;
  mark.textContent = status === 'pass' ? 'PASS' : status === 'fail' ? 'FAIL' : 'RUN';
  const title = document.createElement('span'); title.className = 'name'; title.textContent = name;
  top.appendChild(mark); top.appendChild(title); li.appendChild(top);
  if (detail) {
    const d = document.createElement('div'); d.className = 'detail'; d.textContent = detail; li.appendChild(d);
  }
  resultsEl.appendChild(li);
  return li;
}

function makeClickTrack(bpm, seconds = 12) {
  const sr = 44100;
  const ctx = new OfflineAudioContext(2, Math.floor(sr * seconds), sr);
  const buffer = ctx.createBuffer(2, Math.floor(sr * seconds), sr);
  const L = buffer.getChannelData(0), R = buffer.getChannelData(1);
  const beat = 60 / bpm;
  for (let t = 0.2; t < seconds - 0.2; t += beat) {
    const start = Math.floor(t * sr);
    for (let i = 0; i < Math.floor(0.04 * sr) && start + i < L.length; i++) {
      const env = Math.exp(-i / (sr * 0.008));
      const v = Math.sin(2 * Math.PI * 140 * (i / sr)) * env * 0.8 + (i < 100 ? 0.2 * (1 - i / 100) : 0);
      L[start + i] += v; R[start + i] += v;
    }
  }
  return buffer;
}

function mixDemoStems(ctx, demo) {
  const length = demo.stems.vocals.length;
  const mix = ctx.createBuffer(2, length, demo.stems.vocals.sampleRate);
  const outL = mix.getChannelData(0), outR = mix.getChannelData(1);
  for (const key of ['vocals', 'drums', 'bass', 'other']) {
    const b = demo.stems[key];
    const l = b.getChannelData(0), r = b.getChannelData(1);
    for (let i = 0; i < length; i++) { outL[i] += l[i]; outR[i] += r[i]; }
  }
  return mix;
}

async function runTests() {
  resultsEl.innerHTML = '';
  runBtn.disabled = true;
  summaryEl.className = 'summary';
  summaryEl.textContent = 'Running tests…';
  const tests = [];
  const define = (name, fn) => tests.push({ name, fn });

  define('Helpers: clamp, time and bytes formatting', () => {
    assert(clamp(5, 0, 1) === 1, 'clamp high failed');
    assert(clamp(-5, 0, 1) === 0, 'clamp low failed');
    assert(clamp(0.4, 0, 1) === 0.4, 'clamp middle failed');
    assert(fmtTime(0) === '0:00', 'fmtTime 0');
    assert(fmtTime(65.9) === '1:05', 'fmtTime 65.9');
    assert(fmtBytes(1024) === '1 KB', 'fmtBytes KB');
    return 'clamp/fmtTime/fmtBytes passed';
  });

  define('BPM detector: generated 100 and 128 BPM clicks', () => {
    const a = detectBeat(makeClickTrack(100));
    const b = detectBeat(makeClickTrack(128));
    assertClose(a.bpm, 100, 2, '100 BPM detection');
    assertClose(b.bpm, 128, 2, '128 BPM detection');
    assert(a.offset >= 0 && a.offset < 0.35, '100 BPM phase out of range');
    assert(b.offset >= 0 && b.offset < 0.35, '128 BPM phase out of range');
    return `100 BPM → ${a.bpm.toFixed(1)} (offset ${a.offset.toFixed(3)} s); 128 BPM → ${b.bpm.toFixed(1)} (offset ${b.offset.toFixed(3)} s)`;
  });

  let demoCache = null;
  define('Demo synth: four stereo stems, 19.2 s, no clipping', () => {
    const offline = new OfflineAudioContext(2, 48000, 48000);
    const demo = createDemoSong(offline);
    demoCache = demo;
    assertClose(demo.bpm, 100, 0.01, 'demo BPM');
    assertClose(demo.duration, 19.2, 0.05, 'demo duration');
    for (const key of ['vocals', 'drums', 'bass', 'other']) {
      const b = demo.stems[key];
      assert(b, `missing ${key}`);
      assert(b.numberOfChannels === 2, `${key} is not stereo`);
      assertClose(b.duration, 19.2, 0.05, `${key} duration`);
      let peak = 0;
      for (let c = 0; c < 2; c++) {
        const d = b.getChannelData(c);
        for (let i = 0; i < d.length; i += 13) peak = Math.max(peak, Math.abs(d[i]));
      }
      assert(peak > 0.02, `${key} is silent`);
      assert(peak <= 1.0001, `${key} clipped at ${peak}`);
    }
    return 'Four 19.2 s stereo stems generated with peaks ≤ 1';
  });

  define('Instant DSP split: four stems reconstruct the mix', async () => {
    const sr = 44100;
    const offline = new OfflineAudioContext(2, sr, sr);
    const mix = offline.createBuffer(2, sr, sr);
    const L = mix.getChannelData(0), R = mix.getChannelData(1);
    for (let i = 0; i < sr; i++) {
      const t = i / sr;
      const center = Math.sin(2 * Math.PI * 440 * t) * 0.3 * Math.min(1, t * 4) * Math.min(1, (1 - t) * 4);
      const side = Math.sin(2 * Math.PI * 220 * t) * 0.2;
      L[i] = center + side;
      R[i] = center - side;
    }
    const out = await separateInstant(offline, mix, {});
    const keys = ['vocals', 'drums', 'bass', 'other'];
    for (const key of keys) {
      assert(out.stems[key], `missing ${key}`);
      assert(out.stems[key].length === sr, `${key} length mismatch`);
    }
    let maxErr = 0;
    for (let i = 0; i < sr; i++) {
      let sl = 0, sr2 = 0;
      for (const key of keys) {
        sl += out.stems[key].getChannelData(0)[i];
        sr2 += out.stems[key].getChannelData(1)[i];
      }
      maxErr = Math.max(maxErr, Math.abs(sl - L[i]), Math.abs(sr2 - R[i]));
    }
    assert(maxErr < 1e-4, `stem sum deviates from mix by ${maxErr}`);
    return `Four stems sum back to the mix (max error ${maxErr.toExponential(2)})`;
  });

  let rackCache = null;
  define('FX rack: all ten effects and real AudioParam mapping', () => {
    const offline = new OfflineAudioContext(2, 4800, 48000);
    const rack = new EffectRack(offline, { useWorklet: false, impulse: createReverbImpulse(offline) });
    rackCache = rack;
    for (const id of EFFECT_IDS) assert(rack.nodes[id], `missing effect ${id}`);
    assert(EFFECT_IDS.length === 10, 'expected ten effects');
    rack.setValue('lowpass', 0.5, 0.5);
    assert(rack.nodes.lowpass.filter.frequency.value < 5000, 'low-pass did not lower cutoff');
    assert(rack.nodes.lowpass.filter.frequency.value > 1000, 'low-pass cutoff too low');
    rack.setValue('bassboost', 0.5, 0.5);
    assertClose(rack.nodes.bassboost.filter.gain.value, 9, 0.01, 'bass boost gain');
    rack.setValue('bitcrusher', 1, 0.5);
    assert(rack.nodes.bitcrusher.node.curve, 'bitcrusher fallback curve missing');
    return `Ten effects built; low-pass ${Math.round(rack.nodes.lowpass.filter.frequency.value)} Hz; bass boost +${rack.nodes.bassboost.filter.gain.value.toFixed(1)} dB`;
  });

  let failed = 0;
  for (const test of tests) {
    const row = addRow(test.name, 'run');
    try {
      const detail = await test.fn();
      row.querySelector('.mark').className = 'mark pass';
      row.querySelector('.mark').textContent = 'PASS';
      if (detail) {
        const d = document.createElement('div'); d.className = 'detail'; d.textContent = detail; row.appendChild(d);
      }
    } catch (err) {
      failed++;
      row.querySelector('.mark').className = 'mark fail';
      row.querySelector('.mark').textContent = 'FAIL';
      const d = document.createElement('div'); d.className = 'detail';
      d.textContent = `${err?.name || 'Error'}: ${err?.message || err}`;
      row.appendChild(d);
    }
  }
  const passed = tests.length - failed;
  summaryEl.className = `summary ${failed ? 'fail' : 'pass'}`;
  summaryEl.textContent = failed
    ? `${passed} of ${tests.length} tests passed; ${failed} failed. See details below.`
    : `All ${tests.length} tests passed. Offline DSP, demo synthesis and FX rack checks are healthy.`;
  runBtn.disabled = false;
}

runBtn.addEventListener('click', () => { runTests(); });
runTests().catch((err) => {
  summaryEl.className = 'summary fail';
  summaryEl.textContent = `Test runner error: ${err?.message || err}`;
  runBtn.disabled = false;
});
