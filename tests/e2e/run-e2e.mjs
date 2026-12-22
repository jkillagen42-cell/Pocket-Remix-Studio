/**
 * Headless browser checks for Pocket Remix Studio.
 * Run `npx playwright install chromium` once, then `npm run test:e2e`.
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8'
};

function resolvePath(rawUrl) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(rawUrl, 'http://127.0.0.1').pathname); }
  catch (_) { return null; }
  if (pathname === '/') pathname = '/index.html';
  const full = path.normalize(path.join(root, pathname));
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  if (full.includes(`${path.sep}node_modules${path.sep}`) || full.includes(`${path.sep}.git${path.sep}`)) return null;
  return full;
}

function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const filePath = resolvePath(req.url || '/');
      if (!filePath) { res.writeHead(404); res.end('Not found'); return; }
      let stat;
      try { stat = await fsp.stat(filePath); }
      catch (_) { res.writeHead(404); res.end('Not found'); return; }
      const target = stat.isDirectory() ? path.join(filePath, 'index.html') : filePath;
      let data;
      try { data = await fsp.readFile(target); }
      catch (_) { res.writeHead(404); res.end('Not found'); return; }
      res.writeHead(200, {
        'content-type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-store'
      });
      res.end(data);
    } catch (err) {
      res.writeHead(500);
      res.end(String(err?.message || err));
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${address.port}` });
    });
  });
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

const { server, baseUrl } = await startServer();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PRS_CHROMIUM_PATH || undefined,
  args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox', '--disable-dev-shm-usage']
});

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('[browser console error]', msg.text());
  });

  console.log('1/7 Browser DSP tests…');
  await page.goto(`${baseUrl}/tests/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const el = document.getElementById('summary');
    return Boolean(el && (el.classList.contains('pass') || el.classList.contains('fail')));
  }, null, { timeout: 180000 });
  const testSummary = await page.evaluate(() => {
    const el = document.getElementById('summary');
    return { text: el.textContent, cls: el.className, results: document.getElementById('results')?.innerText || '' };
  });
  if (!testSummary.cls.includes('pass')) {
    console.error(testSummary.results);
    throw new Error(`Browser tests failed: ${testSummary.text}`);
  }
  console.log(`   PASS — ${testSummary.text}`);

  console.log('2/7 Launch studio + MIDI simulation + undo/redo…');
  pageErrors.length = 0;
  await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.pocketRemixStudio?.midi), null, { timeout: 30000 });
  await page.click('#btnLaunch');
  await page.waitForFunction(() => {
    const api = window.pocketRemixStudio;
    return Boolean(api?.state?.launched && api?.engine?.loaded && api?.state?.currentTrack);
  }, null, { timeout: 90000 });
  const launched = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    return {
      track: api.state.currentTrack?.name,
      origin: api.state.currentTrack?.origin,
      bpm: api.engine.bpm,
      duration: api.engine.duration,
      sampler: Boolean(api.midiSampler),
      midiProfile: api.midi?.activeProfile()?.id
    };
  });
  check(launched.origin === 'demo', `Expected the demo track to load, got ${launched.origin}`);
  check(launched.bpm === 100, `Expected 100 BPM demo, got ${launched.bpm}`);
  check(Math.abs(launched.duration - 19.2) < 0.1, `Unexpected demo duration ${launched.duration}`);
  check(launched.sampler, 'MidiSampler was not created on launch');
  check(launched.midiProfile === 'lx25-studio', `Unexpected active MIDI profile ${launched.midiProfile}`);

  // Virtual LX25+ pad 1 → toggle vocals mute. Then undo/redo via the UI buttons.
  const midiToggle = await page.evaluate(async () => {
    const api = window.pocketRemixStudio;
    const before = api.state.stems.vocals.muted;
    api.midi.simulateControl('pad1', 1);
    api.midi.simulateControl('pad1', 0);
    const after = api.state.stems.vocals.muted;
    return { before, after };
  });
  check(midiToggle.after === !midiToggle.before, 'MIDI pad 1 did not toggle the vocals mute state');

  const undoDisabledBefore = await page.isDisabled('#btnUndo');
  check(!undoDisabledBefore, 'Undo should be enabled after a MIDI mixer change');
  await page.click('#btnUndo');
  const afterUndo = await page.evaluate(() => window.pocketRemixStudio.state.stems.vocals.muted);
  check(afterUndo === midiToggle.before, 'Undo did not restore the previous mute state');
  check(!(await page.isDisabled('#btnRedo')), 'Redo should be enabled after Undo');
  await page.click('#btnRedo');
  const afterRedo = await page.evaluate(() => window.pocketRemixStudio.state.stems.vocals.muted);
  check(afterRedo === midiToggle.after, 'Redo did not re-apply the mute change');

  // Virtual knob 1 should auto-detect a hardware preset and change the vocal volume.
  const knobResult = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    const input = document.querySelector('input[data-midi-knob="knob1"]');
    input.value = '32';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return {
      volume: api.state.stems.vocals.fader,
      detected: api.midi.detectedPreset,
      viaMonitor: api.midi.getSnapshot().monitor.slice(-1)[0]?.via || ''
    };
  });
  check(Math.abs(knobResult.volume - 32 / 127) < 1e-6, `Virtual knob 1 did not set vocal volume: ${knobResult.volume}`);
  check(knobResult.viaMonitor === 'lx25-knob', `Virtual knob 1 did not use the LX25+ knob mapping: ${knobResult.viaMonitor}`);

  // Chromatic sampler: simulated keyboard note creates and releases a voice.
  const synthResult = await page.evaluate(async () => {
    const api = window.pocketRemixStudio;
    api.midi.simulateControl('keyboard', 1, { note: 60, velocity: 0.9 });
    const on = api.midiSampler.voiceCount;
    const active = api.midi.getSnapshot().activeNotes;
    api.midi.simulateControl('keyboard', 0, { note: 60 });
    const off = api.midiSampler.voiceCount;
    return { on, off, active };
  });
  check(synthResult.on >= 1, `Sampler did not create a voice (count ${synthResult.on})`);
  check(synthResult.off === 0, `Sampler did not release the voice (count ${synthResult.off})`);

  // Program Change switches profiles and Panic releases everything.
  const profileResult = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    api.midi.simulateRawMessage({ type: 'program', channel: 1, value: 1 });
    const switched = api.midi.activeProfileId();
    api.midi.selectProfile('lx25-studio');
    api.midi.simulateControl('keyboard', 1, { note: 62, velocity: 0.8 });
    const beforePanic = api.midiSampler.voiceCount;
    api.midi.panic('test panic');
    return { switched, beforePanic, afterPanic: api.midiSampler.voiceCount };
  });
  check(profileResult.switched === 'lx25-live', `Program Change 1 did not switch to LX25+ Live Remix: ${profileResult.switched}`);
  check(profileResult.beforePanic >= 1, 'No sampler voice before panic');
  check(profileResult.afterPanic === 0, 'Panic did not release sampler voices');

  console.log('3/7 MIDI view DOM + rendering…');
  await page.click('.tab-btn[data-view="midi"]');
  await page.waitForSelector('#view-midi.active');
  const midiDom = await page.evaluate(() => ({
    pads: document.querySelectorAll('#midiVirtualPads .midi-pad').length,
    keys: document.querySelectorAll('#midiVirtualKeys .midi-key').length,
    knobs: document.querySelectorAll('#midiVirtualKnobs input[data-midi-knob]').length,
    transport: document.querySelectorAll('#midiVirtualTransport .midi-transport-btn').length,
    mappings: document.querySelectorAll('#midiMappings .midi-map-row').length,
    learnButtons: document.querySelectorAll('#midiMappings [data-midi-learn]').length,
    profileOptions: document.querySelectorAll('#midiProfileSelect option').length,
    encoderModeOptions: document.querySelectorAll('#midiEncoderMode option').length,
    softTakeoverControl: Boolean(document.getElementById('midiSoftTakeover')),
    outputSelect: Boolean(document.getElementById('midiOutputSelect')),
    outputChannelOptions: document.querySelectorAll('#midiOutputChannel option').length,
    ledFeedbackControl: Boolean(document.getElementById('midiLedFeedback')),
    clockOutControl: Boolean(document.getElementById('midiClockOut')),
    outputLog: Boolean(document.getElementById('midiOutputList')),
    fxBankGroup: Array.from(document.querySelectorAll('#midiMappings .midi-map-group-title')).some((el) => el.textContent === 'FX bank (Mixer button)')
  }));
  check(midiDom.pads === 8, `Expected 8 virtual pads, got ${midiDom.pads}`);
  check(midiDom.keys === 25, `Expected 25 virtual keys, got ${midiDom.keys}`);
  check(midiDom.knobs === 8, `Expected 8 virtual knobs, got ${midiDom.knobs}`);
  check(midiDom.transport === 6, `Expected 6 transport buttons, got ${midiDom.transport}`);
  // 29 original controls + 8 FX-bank knobs + 1 FX-bank fader from the Responsive dual-bank MIDI change.
  check(midiDom.mappings === 38, `Expected 38 mapping rows, got ${midiDom.mappings}`);
  check(midiDom.learnButtons === 38, `Expected 38 Learn buttons, got ${midiDom.learnButtons}`);
  check(midiDom.fxBankGroup, 'FX bank (Mixer button) mapping group is missing');
  check(midiDom.profileOptions === 5, `Expected 5 built-in profiles, got ${midiDom.profileOptions}`);
  check(midiDom.encoderModeOptions === 4, `Expected 4 knob encoder modes, got ${midiDom.encoderModeOptions}`);
  check(midiDom.softTakeoverControl, 'Soft takeover checkbox is missing');
  check(midiDom.outputSelect, 'MIDI output selector is missing');
  check(midiDom.outputChannelOptions === 16, `Expected 16 feedback channel options, got ${midiDom.outputChannelOptions}`);
  check(midiDom.ledFeedbackControl && midiDom.clockOutControl, 'MIDI feedback/clock switches are missing');
  check(midiDom.outputLog, 'MIDI output log is missing');

  // Clicking the virtual pad DOM triggers pointer events and toggles the stem too.
  const padBefore = await page.evaluate(() => window.pocketRemixStudio.state.stems.drums.muted);
  await page.click('#midiVirtualPads .midi-pad:nth-child(2)');
  const padAfter = await page.evaluate(() => window.pocketRemixStudio.state.stems.drums.muted);
  check(padAfter === !padBefore, 'Clicking the virtual Pad 2 did not toggle the drums mute');

  // Mapping editor: change Pad 8 action and verify persistence in localStorage.
  await page.selectOption('#midiMappings select[data-midi-action="pad8"]', 'loop.toggle:16');
  const actionSaved = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    const saved = JSON.parse(localStorage.getItem('prs_midi_profiles_v1') || '[]');
    const profile = saved.find((p) => p.id === api.midi.activeProfileId());
    return { action: api.midi.activeProfile().logicalActions.pad8, saved: profile?.logicalActions?.pad8 || '' };
  });
  check(actionSaved.action === 'loop.toggle:16', 'Mapping editor did not update Pad 8 action');
  check(actionSaved.saved === 'loop.toggle:16', 'Mapping change was not auto-saved to localStorage');

  // Learn: arm Pad 3, send a CC through the same routing path, verify override + clear.
  const learnResult = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    api.midi.armLearn('pad3');
    api.midi.simulateRawMessage({ type: 'cc', channel: 2, cc: 33, value: 127 });
    const override = api.midi.activeProfile().overrides.pad3 || '';
    const via = api.midi.getSnapshot().monitor.slice(-1)[0]?.via || '';
    api.midi.clearMapping('pad3');
    return {
      override,
      via,
      afterClear: api.midi.activeProfile().overrides.pad3 || ''
    };
  });
  check(learnResult.override === 'cc:33@2', `MIDI Learn did not capture CC 33 on channel 2: ${learnResult.override}`);
  check(learnResult.afterClear === '', 'Clearing a learned mapping failed');

  // Virtual keys highlight while a note is active (simulated keyboard).
  const keyHighlight = await page.evaluate(async () => {
    const api = window.pocketRemixStudio;
    api.midi.simulateControl('keyboard', 1, { note: 60, velocity: 0.8 });
    await new Promise((resolve) => setTimeout(resolve, 120));
    const active = document.querySelector('#midiVirtualKeys .midi-key.active');
    api.midi.simulateControl('keyboard', 0, { note: 60 });
    return Boolean(active);
  });
  check(keyHighlight, 'Virtual keyboard did not highlight the active note');

  // Per-profile encoder settings through the UI, saved to localStorage.
  await page.selectOption('#midiEncoderMode', 'relative-offset');
  await page.check('#midiSoftTakeover');
  const encoderSettings = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    const saved = JSON.parse(localStorage.getItem('prs_midi_profiles_v1') || '[]');
    const profile = saved.find((p) => p.id === api.midi.activeProfileId());
    return {
      encoderMode: api.midi.activeProfile().encoderMode,
      softTakeover: api.midi.activeProfile().softTakeover,
      savedMode: profile?.encoderMode || '',
      savedSoft: Boolean(profile?.softTakeover),
      selectValue: document.getElementById('midiEncoderMode').value,
      checked: document.getElementById('midiSoftTakeover').checked
    };
  });
  check(encoderSettings.encoderMode === 'relative-offset', `Encoder mode did not apply: ${encoderSettings.encoderMode}`);
  check(encoderSettings.softTakeover === true, 'Soft takeover did not apply');
  check(encoderSettings.savedMode === 'relative-offset', `Encoder mode was not saved: ${encoderSettings.savedMode}`);
  check(encoderSettings.savedSoft === true, 'Soft takeover was not saved');
  check(encoderSettings.selectValue === 'relative-offset' && encoderSettings.checked === true, 'Encoder setting controls are out of sync');

  // MIDI Out: select the simulated output path and channel through the UI.
  await page.selectOption('#midiOutputSelect', 'simulated');
  await page.selectOption('#midiOutputChannel', '5');
  const outputSettings = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    const snap = api.midi.getSnapshot();
    const saved = JSON.parse(localStorage.getItem('prs_midi_settings_v1') || '{}');
    return {
      outputId: snap.settings.outputId,
      outputChannel: snap.settings.outputChannel,
      ledFeedback: snap.settings.ledFeedback,
      clockOut: snap.settings.clockOut,
      savedOutputId: saved.outputId || '',
      savedChannel: saved.outputChannel,
      selectValue: document.getElementById('midiOutputSelect').value,
      channelValue: document.getElementById('midiOutputChannel').value,
      outbox: snap.outbox.length,
      simulatedDelivered: snap.outbox.filter((e) => e.simulated && e.delivered).length,
      selectedOutputName: snap.selectedOutputName
    };
  });
  check(outputSettings.outputId === 'simulated', `MIDI output did not select simulated: ${outputSettings.outputId}`);
  check(outputSettings.outputChannel === 5, `Feedback channel did not update: ${outputSettings.outputChannel}`);
  check(outputSettings.savedOutputId === 'simulated' && outputSettings.savedChannel === 5, 'MIDI output settings were not saved');
  check(outputSettings.selectValue === 'simulated' && outputSettings.channelValue === '5', 'MIDI output controls are out of sync');
  check(outputSettings.outbox > 0 && outputSettings.simulatedDelivered > 0, 'Simulated output path did not record LED feedback');
  await page.waitForFunction(() => document.querySelectorAll('#midiOutputList .midi-monitor-row').length > 0, null, { timeout: 5000 });

  // Portable project round-trip: export, mutate mix + MIDI config, import and verify.
  const projectResult = await page.evaluate(async () => {
    const api = window.pocketRemixStudio;
    api.state.stems.vocals.fader = 0.31;
    api.state.stems.bass.fader = 0.47;
    api.state.eq.low = 3.5;
    api.state.quantize = 0.25;
    const settings = api.midi.getSnapshot().settings;
    const project = api.buildProjectFile();
    const original = {
      vocal: api.state.stems.vocals.fader,
      bass: api.state.stems.bass.fader,
      eqLow: api.state.eq.low,
      quantize: api.state.quantize,
      pad8: api.midi.activeProfile().logicalActions.pad8,
      encoderMode: api.midi.activeProfile().encoderMode,
      softTakeover: api.midi.activeProfile().softTakeover,
      outputId: settings.outputId,
      outputChannel: settings.outputChannel,
      ledFeedback: settings.ledFeedback,
      clockOut: settings.clockOut,
      format: project.format,
      version: project.version,
      hasMidi: Boolean(project.midi && project.midi.profiles && project.midi.profiles.length >= 4),
      hasTrack: Boolean(project.track && project.track.origin === 'demo'),
      hasAudio: 'audio' in project || 'blob' in project
    };
    api.state.stems.vocals.fader = 0.93;
    api.state.stems.bass.fader = 0.12;
    api.state.eq.low = -7;
    api.state.quantize = 2;
    api.midi.setAction('pad8', 'loop.toggle:2');
    api.midi.setEncoderMode('relative-twos');
    api.midi.setSoftTakeover(false);
    api.midi.setOutput('');
    api.midi.setOutputChannel(2);
    api.midi.setLedFeedback(false);
    api.midi.setClockOut(true);
    await api.applyImportedProject(JSON.parse(JSON.stringify(project)));
    const restoredSettings = api.midi.getSnapshot().settings;
    return {
      original,
      restored: {
        vocal: api.state.stems.vocals.fader,
        bass: api.state.stems.bass.fader,
        eqLow: api.state.eq.low,
        quantize: api.state.quantize,
        pad8: api.midi.activeProfile().logicalActions.pad8,
        encoderMode: api.midi.activeProfile().encoderMode,
        softTakeover: api.midi.activeProfile().softTakeover,
        outputId: restoredSettings.outputId,
        outputChannel: restoredSettings.outputChannel,
        ledFeedback: restoredSettings.ledFeedback,
        clockOut: restoredSettings.clockOut
      }
    };
  });
  check(projectResult.original.format === 'prs-project', 'Project format marker is missing');
  check(projectResult.original.version === 3, 'Project version is not 3');
  check(projectResult.original.hasMidi, 'Project file is missing MIDI profiles/settings');
  check(projectResult.original.hasTrack, 'Project file is missing the demo track reference');
  check(projectResult.original.hasAudio === false, 'Project file unexpectedly embeds an audio field');
  check(Math.abs(projectResult.restored.vocal - 0.31) < 1e-9, `Project import did not restore vocal fader: ${projectResult.restored.vocal}`);
  check(Math.abs(projectResult.restored.bass - 0.47) < 1e-9, `Project import did not restore bass fader: ${projectResult.restored.bass}`);
  check(Math.abs(projectResult.restored.eqLow - 3.5) < 1e-9, `Project import did not restore EQ: ${projectResult.restored.eqLow}`);
  check(Math.abs(projectResult.restored.quantize - 0.25) < 1e-9, `Project import did not restore quantize: ${projectResult.restored.quantize}`);
  check(projectResult.restored.pad8 === 'loop.toggle:16', `Project import did not restore the MIDI profile mapping: ${projectResult.restored.pad8}`);
  check(projectResult.restored.encoderMode === 'relative-offset', `Project import did not restore the encoder mode: ${projectResult.restored.encoderMode}`);
  check(projectResult.restored.softTakeover === true, 'Project import did not restore soft takeover');
  check(projectResult.restored.outputId === 'simulated' && projectResult.restored.outputChannel === 5, 'Project import did not restore MIDI output settings');
  check(projectResult.restored.ledFeedback === true && projectResult.restored.clockOut === false, 'Project import did not restore LED/clock settings');

  // Multi-song project + scene chain round-trip, UI and MIDI switching.
  const multiSong = await page.evaluate(async () => {
    const api = window.pocketRemixStudio;
    const waitFor = async (fn, ms = 6000) => {
      const start = Date.now();
      while (Date.now() - start < ms) {
        try { if (fn()) return true; } catch (_) { /* keep waiting */ }
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      return false;
    };
    const pad7 = api.midi.activeProfile().logicalActions.pad7;
    const pad8 = api.midi.activeProfile().logicalActions.pad8;

    // Capture two scenes on the current song with distinct mix, cue and pad state.
    api.state.stems.vocals.fader = 0.4;
    api.state.stems.drums.fader = 0.6;
    api.state.eq.high = 2;
    api.state.quantize = 0.5;
    api.state.cues[0] = 2.5;
    api.state.padConfigs.cues[0].label = 'Intro Cue';
    api.state.activeBank = 'cues';
    api.state.activeTarget = 'vocals';
    const sceneA1 = await api.captureProjectScene('Intro A');

    api.state.stems.vocals.fader = 0.9;
    api.state.stems.drums.fader = 0.25;
    api.state.eq.high = -4;
    api.state.quantize = 1;
    api.state.cues[0] = 5.75;
    api.state.padConfigs.cues[0].label = 'Drop Cue';
    api.state.activeBank = 'samples';
    api.state.activeTarget = 'mix';
    const sceneA2 = await api.captureProjectScene('Drop A');

    const songA = JSON.parse(JSON.stringify(api.project.songs[0]));
    songA.id = 'song-a';
    songA.name = 'Song A';
    songA.mix.stems.vocals.fader = 0.55;
    songA.mix.stems.bass.fader = 0.44;
    songA.mix.eq.high = -1;
    songA.quantize = 0.25;
    songA.loop = null;
    songA.cues = [1.25, 3.5, null, null, null, null, null, null];
    songA.pads.cues[0].label = 'Song A Cue';
    songA.activeBank = 'cues';
    songA.activeTarget = 'drums';

    const songB = JSON.parse(JSON.stringify(songA));
    songB.id = 'song-b';
    songB.name = 'Song B';
    songB.track = {
      name: 'Song B', origin: 'demo', sourceType: 'demo',
      offlineId: 'offlineB', serverPath: 'Music/B.wav', hash: 'hashB',
      mime: 'audio/wav', size: 12345,
      stemCache: { offlineId: 'offlineB', serverPath: 'Music/B.wav', hash: 'hashB' }
    };
    songB.mix.stems.vocals.fader = 0.2;
    songB.mix.stems.bass.fader = 0.8;
    songB.mix.masterVolume = 0.8;
    songB.mix.eq = { low: 4, mid: -2, high: 1 };
    songB.quantize = 1;
    songB.loop = { start: 1, end: 3 };
    songB.cues = [9.5, null, null, null, null, null, null, null];
    songB.pads = JSON.parse(JSON.stringify(songA.pads));
    songB.pads.cues[0].label = 'Song B Cue';
    songB.activeBank = 'cues';
    songB.activeTarget = 'drums';
    songB.scenes = songA.scenes.map((scene, i) => {
      const pads = JSON.parse(JSON.stringify(scene.pads));
      pads.cues[0].label = i === 0 ? 'Verse B Cue' : 'Chorus B Cue';
      const mix = JSON.parse(JSON.stringify(scene.mix));
      mix.masterVolume = i === 0 ? 0.5 : 0.7;
      mix.stems.vocals.fader = i === 0 ? 0.15 : 0.35;
      mix.stems.bass.fader = i === 0 ? 0.65 : 0.85;
      return {
        ...scene,
        id: `scene-b-${i}`,
        name: i === 0 ? 'Verse B' : 'Chorus B',
        mix,
        quantize: i === 0 ? 1 : 0.25,
        cues: [i === 0 ? 7.5 : 11.5, null, null, null, null, null, null, null],
        pads,
        activeBank: i === 0 ? 'samples' : 'loops',
        activeTarget: i === 0 ? 'bass' : 'other'
      };
    });
    songB.activeScene = -1;

    const baseProject = JSON.parse(JSON.stringify(api.buildProjectFile()));
    const imported = JSON.parse(JSON.stringify(baseProject));
    imported.project = api.normalizeLiveProject({
      name: 'Saturday Set', songs: [songA, songB], activeSongId: 'song-b'
    });
    imported.track = songB.track;
    imported.grid = songB.grid;
    imported.mix = songB.mix;
    imported.quantize = songB.quantize;
    imported.loop = songB.loop;
    imported.cues = songB.cues;
    imported.pads = songB.pads;
    imported.activeBank = songB.activeBank;
    imported.activeTarget = songB.activeTarget;
    await api.applyImportedProject(imported);
    await new Promise((resolve) => setTimeout(resolve, 60));

    const songRowNames = () => Array.from(document.querySelectorAll('#projectSongList .project-song-item .list-main strong')).map((el) => el.textContent);
    const sceneRowNames = () => Array.from(document.querySelectorAll('#projectSceneList .project-scene-item .list-main strong')).map((el) => el.textContent);
    const importedState = {
      version: baseProject.version,
      songs: api.project.songs.length,
      names: api.project.songs.map((s) => s.name),
      activeSongId: api.project.activeSongId,
      activeSong: api.project.songs.find((s) => s.id === api.project.activeSongId)?.name || '',
      sceneNames: api.project.songs[1].scenes.map((s) => s.name),
      hashB: api.project.songs[1].track.stemCache.hash,
      offlineB: api.project.songs[1].track.stemCache.offlineId,
      serverPathB: api.project.songs[1].track.stemCache.serverPath,
      vocal: api.state.stems.vocals.fader,
      bass: api.state.stems.bass.fader,
      cue0: api.state.cues[0],
      padLabel: api.state.padConfigs.cues[0].label,
      activeBank: api.state.activeBank,
      activeTarget: api.state.activeTarget,
      uiSongNames: songRowNames(),
      uiSceneNames: sceneRowNames(),
      uiSceneSong: document.getElementById('projectSceneSongName')?.textContent || '',
      pill: document.getElementById('projectSongPill')?.textContent || ''
    };

    // Launch scene 1 (Verse B) through its row button and verify state + activeScene.
    document.querySelector('#projectSceneList [data-scene-launch="0"]')?.click();
    const sceneLaunched = await waitFor(() => api.project.songs[1].activeScene === 0 &&
      Math.abs(api.state.stems.vocals.fader - 0.15) < 1e-9 && Math.abs(api.state.stems.bass.fader - 0.65) < 1e-9);
    const sceneState = {
      launched: sceneLaunched,
      activeScene: api.project.songs[1].activeScene,
      vocal: api.state.stems.vocals.fader,
      bass: api.state.stems.bass.fader,
      cue0: api.state.cues[0],
      padLabel: api.state.padConfigs.cues[0].label,
      activeBank: api.state.activeBank,
      activeTarget: api.state.activeTarget,
      quantize: api.state.quantize
    };

    // MIDI: pad 8 → scene.next should launch the second scene (Chorus B).
    api.midi.setAction('pad8', 'scene.next');
    api.midi.simulateControl('pad8', 1);
    api.midi.simulateControl('pad8', 0);
    const sceneNextOk = await waitFor(() => api.project.songs[1].activeScene === 1 &&
      Math.abs(api.state.stems.vocals.fader - 0.35) < 1e-9 && api.state.padConfigs.cues[0].label === 'Chorus B Cue');
    api.midi.setAction('pad8', pad8);
    const sceneNext = {
      ok: sceneNextOk,
      activeScene: api.project.songs[1].activeScene,
      vocal: api.state.stems.vocals.fader,
      padLabel: api.state.padConfigs.cues[0].label,
      activeBank: api.state.activeBank,
      activeTarget: api.state.activeTarget,
      quantize: api.state.quantize
    };

    // MIDI: pad 7 → project.nextSong wraps from Song B to Song A.
    api.midi.setAction('pad7', 'project.nextSong');
    api.midi.simulateControl('pad7', 1);
    api.midi.simulateControl('pad7', 0);
    const nextSongOk = await waitFor(() => api.project.activeSongId === 'song-a' &&
      Math.abs(api.state.stems.vocals.fader - 0.55) < 1e-9 && api.state.padConfigs.cues[0].label === 'Song A Cue');
    api.midi.setAction('pad7', pad7);
    const nextSong = {
      ok: nextSongOk,
      activeSongId: api.project.activeSongId,
      vocal: api.state.stems.vocals.fader,
      bass: api.state.stems.bass.fader,
      cue0: api.state.cues[0],
      padLabel: api.state.padConfigs.cues[0].label,
      activeBank: api.state.activeBank,
      activeTarget: api.state.activeTarget,
      activeScene: api.project.songs[0].activeScene,
      uiSongNames: songRowNames(),
      uiSceneNames: sceneRowNames(),
      uiSceneSong: document.getElementById('projectSceneSongName')?.textContent || '',
      pad7Restored: api.midi.activeProfile().logicalActions.pad7,
      pad8Restored: api.midi.activeProfile().logicalActions.pad8
    };

    // UI row buttons: load Song B, verify its scenes/state, then load Song A again.
    document.querySelector('#projectSongList [data-song-load="song-b"]')?.click();
    const songBLoaded = await waitFor(() => api.project.activeSongId === 'song-b' &&
      Math.abs(api.state.stems.vocals.fader - 0.35) < 1e-9 && api.project.songs[1].activeScene === 1);
    const songBUi = {
      loaded: songBLoaded,
      activeSongId: api.project.activeSongId,
      sceneNames: sceneRowNames(),
      sceneSong: document.getElementById('projectSceneSongName')?.textContent || '',
      padLabel: api.state.padConfigs.cues[0].label
    };
    document.querySelector('#projectSongList [data-song-load="song-a"]')?.click();
    const songALoaded = await waitFor(() => api.project.activeSongId === 'song-a' &&
      Math.abs(api.state.stems.vocals.fader - 0.55) < 1e-9);
    const exported = api.buildProjectFile();
    const savedProject = JSON.parse(localStorage.getItem('prs_project_v1') || '{}');
    const finalState = {
      loaded: songALoaded,
      activeSongId: api.project.activeSongId,
      sceneNames: sceneRowNames(),
      uiSceneSong: document.getElementById('projectSceneSongName')?.textContent || '',
      uiSongNames: songRowNames(),
      activeSceneA: api.project.songs[0].activeScene,
      exportedVersion: exported.version,
      exportedSongs: exported.project?.songs?.length || 0,
      exportedActive: exported.project?.activeSongId || '',
      exportedScenes: exported.project?.songs?.map((s) => s.scenes.length) || [],
      exportedNames: exported.project?.songs?.map((s) => s.name) || [],
      exportedHashB: exported.project?.songs?.[1]?.track?.stemCache?.hash || '',
      exportedOfflineB: exported.project?.songs?.[1]?.track?.stemCache?.offlineId || '',
      exportedServerB: exported.project?.songs?.[1]?.track?.stemCache?.serverPath || '',
      topStemCache: exported.track?.stemCache || null,
      savedSongs: savedProject.songs?.length || 0,
      savedActive: savedProject.activeSongId || ''
    };
    return { pad7, pad8, sceneA1: sceneA1?.name || '', sceneA2: sceneA2?.name || '', importedState, sceneState, sceneNext, nextSong, songBUi, finalState };
  });
  const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  check(multiSong.pad8 === 'loop.toggle:16', `Unexpected pre-scene Pad 8 mapping: ${multiSong.pad8}`);
  check(multiSong.sceneA1 === 'Intro A' && multiSong.sceneA2 === 'Drop A', 'Scene capture did not return the named scenes');
  check(multiSong.importedState.version === 3, `Multi-song project version is not 3: ${multiSong.importedState.version}`);
  check(multiSong.importedState.songs === 2, `Expected 2 imported songs, got ${multiSong.importedState.songs}`);
  check(sameList(multiSong.importedState.names, ['Song A', 'Song B']), `Unexpected song names: ${JSON.stringify(multiSong.importedState.names)}`);
  check(multiSong.importedState.activeSongId === 'song-b' && multiSong.importedState.activeSong === 'Song B', 'Imported active song is not Song B');
  check(sameList(multiSong.importedState.sceneNames, ['Verse B', 'Chorus B']), `Unexpected Song B scene names: ${JSON.stringify(multiSong.importedState.sceneNames)}`);
  check(multiSong.importedState.hashB === 'hashB' && multiSong.importedState.offlineB === 'offlineB' && multiSong.importedState.serverPathB === 'Music/B.wav',
    'Imported Song B stem-cache references were not preserved');
  check(Math.abs(multiSong.importedState.vocal - 0.2) < 1e-9 && Math.abs(multiSong.importedState.bass - 0.8) < 1e-9,
    'Import did not apply the active Song B mix');
  check(multiSong.importedState.cue0 === 9.5 && multiSong.importedState.padLabel === 'Song B Cue' &&
    multiSong.importedState.activeBank === 'cues' && multiSong.importedState.activeTarget === 'drums',
    'Import did not apply Song B cues/pads/bank/target');
  check(sameList(multiSong.importedState.uiSongNames, ['Song A', 'Song B']), `UI song rows are wrong: ${JSON.stringify(multiSong.importedState.uiSongNames)}`);
  check(sameList(multiSong.importedState.uiSceneNames, ['Verse B', 'Chorus B']), `UI scene rows are wrong: ${JSON.stringify(multiSong.importedState.uiSceneNames)}`);
  check(multiSong.importedState.uiSceneSong === 'Song B', `Scene chain header is wrong: ${multiSong.importedState.uiSceneSong}`);
  check(/2 songs/.test(multiSong.importedState.pill), `Project pill is wrong: ${multiSong.importedState.pill}`);
  check(multiSong.sceneState.launched === true, 'Scene row button did not launch Verse B');
  check(multiSong.sceneState.activeScene === 0 && Math.abs(multiSong.sceneState.vocal - 0.15) < 1e-9 && Math.abs(multiSong.sceneState.bass - 0.65) < 1e-9,
    'Verse B scene did not apply its mix');
  check(multiSong.sceneState.cue0 === 7.5 && multiSong.sceneState.padLabel === 'Verse B Cue' &&
    multiSong.sceneState.activeBank === 'samples' && multiSong.sceneState.activeTarget === 'bass' && multiSong.sceneState.quantize === 1,
    'Verse B scene did not apply cues/pads/bank/target/quantize');
  check(multiSong.sceneNext.ok === true, 'MIDI scene.next did not launch Chorus B');
  check(multiSong.sceneNext.activeScene === 1 && Math.abs(multiSong.sceneNext.vocal - 0.35) < 1e-9 && multiSong.sceneNext.padLabel === 'Chorus B Cue' &&
    multiSong.sceneNext.activeBank === 'loops' && multiSong.sceneNext.activeTarget === 'other' && multiSong.sceneNext.quantize === 0.25,
    'MIDI scene.next did not apply the Chorus B scene');
  check(multiSong.nextSong.ok === true, 'MIDI project.nextSong did not switch to Song A');
  check(multiSong.nextSong.activeSongId === 'song-a' && Math.abs(multiSong.nextSong.vocal - 0.55) < 1e-9 && Math.abs(multiSong.nextSong.bass - 0.44) < 1e-9,
    'MIDI project.nextSong did not apply the Song A mix');
  check(multiSong.nextSong.cue0 === 1.25 && multiSong.nextSong.padLabel === 'Song A Cue' &&
    multiSong.nextSong.activeBank === 'cues' && multiSong.nextSong.activeTarget === 'drums' && multiSong.nextSong.activeScene === 1,
    'MIDI project.nextSong did not apply Song A cues/pads/bank/target/scene');
  check(sameList(multiSong.nextSong.uiSceneNames, ['Intro A', 'Drop A']) && multiSong.nextSong.uiSceneSong === 'Song A',
    `UI did not refresh for Song A scenes: ${JSON.stringify(multiSong.nextSong.uiSceneNames)} / ${multiSong.nextSong.uiSceneSong}`);
  check(multiSong.nextSong.pad7Restored === multiSong.pad7 && multiSong.nextSong.pad8Restored === multiSong.pad8,
    'Temporary project/scene MIDI mappings were not restored');
  check(multiSong.songBUi.loaded === true && multiSong.songBUi.activeSongId === 'song-b' && sameList(multiSong.songBUi.sceneNames, ['Verse B', 'Chorus B']) &&
    multiSong.songBUi.sceneSong === 'Song B' && multiSong.songBUi.padLabel === 'Chorus B Cue',
    `UI Song B load did not restore its saved state/scenes: ${JSON.stringify(multiSong.songBUi)}`);
  check(multiSong.finalState.loaded === true && multiSong.finalState.activeSongId === 'song-a' && sameList(multiSong.finalState.sceneNames, ['Intro A', 'Drop A']) &&
    multiSong.finalState.uiSceneSong === 'Song A' && multiSong.finalState.activeSceneA === 1,
    'UI Song A load did not restore its saved state/scenes');
  check(multiSong.finalState.exportedVersion === 3 && multiSong.finalState.exportedSongs === 2 &&
    multiSong.finalState.exportedActive === 'song-a' && sameList(multiSong.finalState.exportedScenes, [2, 2]) &&
    sameList(multiSong.finalState.exportedNames, ['Song A', 'Song B']),
    'Exported multi-song project is missing songs/scenes/active song');
  check(multiSong.finalState.exportedHashB === 'hashB' && multiSong.finalState.exportedOfflineB === 'offlineB' &&
    multiSong.finalState.exportedServerB === 'Music/B.wav',
    'Exported Song B stem-cache references were lost');
  check(multiSong.finalState.topStemCache && typeof multiSong.finalState.topStemCache === 'object' &&
    ['offlineId', 'serverPath', 'hash'].every((key) => key in multiSong.finalState.topStemCache),
    'Exported top-level track reference is missing its stemCache object');
  check(multiSong.finalState.savedSongs === 2 && multiSong.finalState.savedActive === 'song-a',
    'Live multi-song project was not persisted to localStorage');

  // Non-native PWA/desktop export keeps the existing download behavior and label.
  const nonNativeLabels = await page.evaluate(() => ({
    project: document.getElementById('btnProjectExport')?.textContent || '',
    canShare: typeof window.prsNative?.shareFile === 'function'
  }));
  check(nonNativeLabels.project === 'Export Project' && !nonNativeLabels.canShare,
    `PWA/desktop Export Project label changed: ${JSON.stringify(nonNativeLabels)}`);
  const [projectDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.evaluate(() => { document.getElementById('btnProjectExport')?.click(); })
  ]);
  const downloadedPath = await projectDownload.path();
  const downloadedProject = JSON.parse(fs.readFileSync(downloadedPath, 'utf8'));
  check(/^pocket-remix-.*\.prs\.json$/.test(projectDownload.suggestedFilename()) &&
    downloadedProject.format === 'prs-project' && downloadedProject.version === 3 &&
    downloadedProject.project?.songs?.length === 2,
    `PWA project export download failed: ${projectDownload.suggestedFilename()}`);

  // Persistence across reload: localStorage restores the edited MIDI profile/action/settings and live project.
  pageErrors.length = 0;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.pocketRemixStudio?.midi), null, { timeout: 30000 });
  const persisted = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    const saved = JSON.parse(localStorage.getItem('prs_midi_profiles_v1') || '[]');
    const profile = saved.find((p) => p.id === api.midi.activeProfileId());
    const savedSettings = JSON.parse(localStorage.getItem('prs_midi_settings_v1') || '{}');
    const settings = api.midi.getSnapshot().settings;
    return {
      action: api.midi.activeProfile().logicalActions.pad8,
      savedAction: profile?.logicalActions?.pad8 || '',
      encoderMode: api.midi.activeProfile().encoderMode,
      softTakeover: api.midi.activeProfile().softTakeover,
      savedMode: profile?.encoderMode || '',
      savedSoft: Boolean(profile?.softTakeover),
      activeProfileId: api.midi.activeProfileId(),
      outputId: settings.outputId,
      outputChannel: settings.outputChannel,
      savedOutputId: savedSettings.outputId || '',
      savedOutputChannel: savedSettings.outputChannel,
      savedLed: savedSettings.ledFeedback,
      savedClock: savedSettings.clockOut,
      projectSongs: api.project?.songs?.length || 0,
      projectNames: api.project?.songs?.map((s) => s.name) || [],
      projectScenes: api.project?.songs?.map((s) => s.scenes.length) || [],
      projectActive: api.project?.activeSongId || '',
      projectHashB: api.project?.songs?.[1]?.track?.stemCache?.hash || '',
      projectStoredSongs: JSON.parse(localStorage.getItem('prs_project_v1') || '{}').songs?.length || 0
    };
  });
  check(persisted.action === 'loop.toggle:16', `Pad 8 action was not restored after reload: ${persisted.action}`);
  check(persisted.savedAction === 'loop.toggle:16', `Saved MIDI profile did not contain Pad 8 action: ${persisted.savedAction}`);
  check(persisted.encoderMode === 'relative-offset', `Encoder mode was not restored after reload: ${persisted.encoderMode}`);
  check(persisted.softTakeover === true, 'Soft takeover was not restored after reload');
  check(persisted.savedMode === 'relative-offset' && persisted.savedSoft === true, 'Saved MIDI profile is missing encoder settings');
  check(persisted.activeProfileId === 'lx25-studio', `Active profile was not restored after reload: ${persisted.activeProfileId}`);
  check(persisted.outputId === 'simulated' && persisted.outputChannel === 5, 'MIDI output settings were not restored after reload');
  check(persisted.savedOutputId === 'simulated' && persisted.savedOutputChannel === 5, 'Saved MIDI settings are missing output settings');
  check(persisted.savedLed === true && persisted.savedClock === false, 'Saved MIDI settings are missing LED/clock settings');
  check(persisted.projectSongs === 2 && persisted.projectStoredSongs === 2, `Live multi-song project was not restored after reload: ${persisted.projectSongs}/${persisted.projectStoredSongs}`);
  check(JSON.stringify(persisted.projectNames) === JSON.stringify(['Song A', 'Song B']), `Project song names were not restored after reload: ${JSON.stringify(persisted.projectNames)}`);
  check(JSON.stringify(persisted.projectScenes) === JSON.stringify([2, 2]), `Scene chains were not restored after reload: ${JSON.stringify(persisted.projectScenes)}`);
  check(persisted.projectActive === 'song-a', `Active project song was not restored after reload: ${persisted.projectActive}`);
  check(persisted.projectHashB === 'hashB', `Song stem-cache reference was not restored after reload: ${persisted.projectHashB}`);

  if (pageErrors.length) {
    throw new Error(`Page errors during the desktop web-app checks:\n${pageErrors.join('\n')}`);
  }
  console.log('   PASS — launch, demo, MIDI routing, undo/redo, virtual surface, mapping editor, Learn, sampler, panic, project round-trip, multi-song scenes and reload persistence.');

  console.log('4/7 Mock Web MIDI input: LX25+ detection, note events, disconnect panic, reconnect, CC 120…');
  const midiContext = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: 'block'
  });
  const midiPage = await midiContext.newPage();
  const midiErrors = [];
  midiPage.on('pageerror', (err) => midiErrors.push(String(err)));
  await midiPage.addInitScript(() => {
    class FakeMidiInput {
      constructor(id, name, manufacturer) {
        this.id = id;
        this.name = name;
        this.manufacturer = manufacturer;
        this.state = 'connected';
        this.connection = 'open';
        this.onmidimessage = null;
        this.onstatechange = null;
      }
      send(bytes) {
        if (this.onmidimessage) this.onmidimessage({ data: new Uint8Array(bytes) });
      }
      setConnected(connected) {
        this.state = connected ? 'connected' : 'disconnected';
        this.connection = connected ? 'open' : 'closed';
        if (this.onstatechange) this.onstatechange({ port: this });
      }
    }
    const input = new FakeMidiInput('lx25-test', 'Impact LX25+', 'Nektar');
    const inputs = new Map([['lx25-test', input]]);
    class FakeMidiOutput {
      constructor(id, name, manufacturer) {
        this.id = id;
        this.name = name;
        this.manufacturer = manufacturer;
        this.state = 'connected';
        this.connection = 'open';
        this.sent = [];
      }
      send(bytes) {
        this.sent.push(Array.from(bytes).map((b) => Number(b) & 255));
      }
      clear() { this.sent.length = 0; }
    }
    const output = new FakeMidiOutput('lx25-out', 'Impact LX25+ Out', 'Nektar');
    const outputs = new Map([['lx25-out', output]]);
    window.__fakeMidiInput = input;
    window.__fakeMidiOutput = output;
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () => ({
        inputs,
        outputs,
        sysexEnabled: false,
        onstatechange: null
      })
    });
  });
  await midiPage.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
  await midiPage.waitForFunction(() => Boolean(window.pocketRemixStudio?.midi), null, { timeout: 30000 });
  await midiPage.click('#btnLaunch');
  await midiPage.waitForFunction(() => {
    const api = window.pocketRemixStudio;
    return Boolean(api?.state?.launched && api?.engine?.loaded && api?.midi?.getSnapshot().connected);
  }, null, { timeout: 90000 });
  const mockConnected = await midiPage.evaluate(() => {
    const snap = window.pocketRemixStudio.midi.getSnapshot();
    return {
      connected: snap.connected, lx25: snap.lx25Detected, name: snap.selectedInputName,
      inputs: snap.inputs.map((i) => ({ id: i.id, name: i.name, isLx25: i.isLx25, state: i.state }))
    };
  });
  check(mockConnected.connected, 'Mock LX25+ input was not connected');
  check(mockConnected.lx25, 'Mock Impact LX25+ was not detected as LX25');
  check(/Impact LX25\+/.test(mockConnected.name), `Unexpected selected input name: ${mockConnected.name}`);
  check(mockConnected.inputs.length === 1 && mockConnected.inputs[0].state === 'connected', 'Mock input list state is wrong');

  const hardwarePath = await midiPage.evaluate(() => {
    const api = window.pocketRemixStudio;
    const input = window.__fakeMidiInput;
    const beforeMute = api.state.stems.vocals.muted;
    input.send([0x90, 36, 100]); // Pad 1 on channel 1
    input.send([0x80, 36, 0]);
    const afterMute = api.state.stems.vocals.muted;
    input.send([0x90, 60, 110]); // chromatic sampler note
    const activeDuring = api.midi.getSnapshot().activeNotes;
    const voicesDuring = api.midiSampler.voiceCount;
    input.setConnected(false); // unplug/reconnect path
    const afterDisconnect = {
      connected: api.midi.getSnapshot().connected,
      active: api.midi.getSnapshot().activeNotes,
      voices: api.midiSampler.voiceCount
    };
    input.setConnected(true);
    const afterReconnect = {
      connected: api.midi.getSnapshot().connected,
      name: api.midi.getSnapshot().selectedInputName
    };
    input.send([0x90, 62, 100]);
    const voicesBeforeAllOff = api.midiSampler.voiceCount;
    input.send([0xB0, 120, 0]); // All Sound Off
    return {
      beforeMute, afterMute, activeDuring, voicesDuring,
      afterDisconnect, afterReconnect,
      voicesBeforeAllOff,
      afterAllOff: { active: api.midi.getSnapshot().activeNotes, voices: api.midiSampler.voiceCount }
    };
  });
  check(hardwarePath.afterMute === !hardwarePath.beforeMute, 'Hardware-path Pad 1 did not toggle vocals mute');
  check(hardwarePath.activeDuring >= 1, 'Mock note-on was not tracked by the stuck-note guard');
  check(hardwarePath.voicesDuring >= 1, 'Mock keyboard note did not start a sampler voice');
  check(hardwarePath.afterDisconnect.connected === false, 'Disconnected mock input still reads connected');
  check(hardwarePath.afterDisconnect.active === 0, 'Disconnect did not release active notes');
  check(hardwarePath.afterDisconnect.voices === 0, 'Disconnect did not release sampler voices');
  check(hardwarePath.afterReconnect.connected === true, 'Reconnected mock input did not return to connected');
  check(/Impact LX25\+/.test(hardwarePath.afterReconnect.name), 'Reconnect lost the selected LX25+ input');
  check(hardwarePath.voicesBeforeAllOff >= 1, 'Sampler did not start a voice before CC 120');
  check(hardwarePath.afterAllOff.active === 0 && hardwarePath.afterAllOff.voices === 0, 'CC 120 did not release all notes/voices');

  const ccModes = await midiPage.evaluate(() => {
    const api = window.pocketRemixStudio;
    const input = window.__fakeMidiInput;
    api.midi.setEncoderMode('absolute');
    api.midi.setSoftTakeover(true);
    const startMaster = api.state.masterVolume;
    const startVocal = api.state.stems.vocals.fader;

    // Soft takeover on the fader (Preset 4 fader CC 3, master.volume 0.85).
    input.send([0xB0, 3, 20]);
    const masterAfter20 = api.state.masterVolume;
    input.send([0xB0, 3, 50]);
    input.send([0xB0, 3, 110]); // crossing target 108
    const masterAfterPickup = api.state.masterVolume;
    const faderPickupMonitor = api.midi.getSnapshot().monitor.slice(-1)[0]?.continuous || null;
    input.send([0xB0, 3, 112]);
    const masterAfterMove = api.state.masterVolume;

    // Soft takeover on Knob 1 (CC 89 detected as LX25+ Preset 4, stem.volume:vocals 0.82).
    input.send([0xB0, 89, 10]);
    const vocalAfter10 = api.state.stems.vocals.fader;
    input.send([0xB0, 89, 50]);
    input.send([0xB0, 89, 100]);
    const vocalAfter100 = api.state.stems.vocals.fader;
    const knobWaitingMonitor = api.midi.getSnapshot().monitor.slice(-1)[0]?.continuous || null;
    input.send([0xB0, 89, 110]); // crossing target 104
    const vocalAfterPickup = api.state.stems.vocals.fader;
    const knobPickupMonitor = api.midi.getSnapshot().monitor.slice(-1)[0]?.continuous || null;
    input.send([0xB0, 89, 112]);
    const vocalAfterMove = api.state.stems.vocals.fader;
    const knobMoveMonitor = api.midi.getSnapshot().monitor.slice(-1)[0]?.continuous || null;

    // Relative modes on Knob 1.
    api.midi.setSoftTakeover(false);
    api.midi.setEncoderMode('relative-offset');
    api.state.stems.vocals.fader = 0.5;
    input.send([0xB0, 89, 65]); // 65 = +1 from seed 64
    const vocalRelativeUp = api.state.stems.vocals.fader;
    const relativeUpMonitor = api.midi.getSnapshot().monitor.slice(-1)[0]?.continuous || null;
    input.send([0xB0, 89, 63]); // -1 back to 64
    const vocalRelativeDown = api.state.stems.vocals.fader;
    input.send([0xB0, 89, 64]); // zero step, no dispatch
    const vocalRelativeZero = api.state.stems.vocals.fader;
    const relativeZeroMonitor = api.midi.getSnapshot().monitor.slice(-1)[0]?.continuous || null;
    api.midi.setEncoderMode('relative-twos');
    input.send([0xB0, 89, 127]); // -1 -> 63
    const vocalRelativeTwos = api.state.stems.vocals.fader;
    api.midi.setEncoderMode('relative-sign');
    input.send([0xB0, 89, 65]); // -1 -> 62
    const vocalRelativeSign = api.state.stems.vocals.fader;

    // The virtual knob stays absolute and bypasses relative decoding.
    api.midi.simulateControl('knob1', 32 / 127);
    const vocalVirtual = api.state.stems.vocals.fader;

    // Per-profile settings are saved to localStorage.
    api.midi.setSoftTakeover(true);
    const saved = JSON.parse(localStorage.getItem('prs_midi_profiles_v1') || '[]')
      .find((p) => p.id === api.midi.activeProfileId());
    const savedMode = saved?.encoderMode || '';
    const savedSoft = Boolean(saved?.softTakeover);
    api.midi.setEncoderMode('absolute');
    api.midi.setSoftTakeover(false);

    return {
      startMaster, startVocal, masterAfter20, masterAfterPickup, masterAfterMove, faderPickupMonitor,
      vocalAfter10, vocalAfter100, vocalAfterPickup, vocalAfterMove, knobWaitingMonitor,
      knobPickupMonitor, knobMoveMonitor, vocalRelativeUp, relativeUpMonitor,
      vocalRelativeDown, vocalRelativeZero, relativeZeroMonitor, vocalRelativeTwos,
      vocalRelativeSign, vocalVirtual, savedMode, savedSoft
    };
  });
  check(Math.abs(ccModes.masterAfter20 - ccModes.startMaster) < 1e-9, 'Fader changed before soft-takeover pickup');
  check(Math.abs(ccModes.masterAfterPickup - ccModes.startMaster) < 1e-9, 'Fader jumped on soft-takeover pickup');
  check(ccModes.faderPickupMonitor && ccModes.faderPickupMonitor.phase === 'pickup' &&
    ccModes.faderPickupMonitor.pickup === true &&
    ccModes.faderPickupMonitor.targetRaw === Math.round(ccModes.startMaster * 127),
    `Fader pickup monitor state is wrong: ${JSON.stringify(ccModes.faderPickupMonitor)}`);
  check(Math.abs(ccModes.masterAfterMove - 112 / 127) < 1e-9, `Fader did not move after pickup: ${ccModes.masterAfterMove}`);
  check(Math.abs(ccModes.vocalAfter10 - ccModes.startVocal) < 1e-9 &&
    Math.abs(ccModes.vocalAfter100 - ccModes.startVocal) < 1e-9,
    'Knob soft takeover changed the value before pickup');
  check(ccModes.knobWaitingMonitor && ccModes.knobWaitingMonitor.phase === 'waiting' &&
    ccModes.knobWaitingMonitor.engaged === false,
    `Knob waiting monitor state is wrong: ${JSON.stringify(ccModes.knobWaitingMonitor)}`);
  check(ccModes.knobPickupMonitor && ccModes.knobPickupMonitor.phase === 'pickup' &&
    ccModes.knobPickupMonitor.pickup === true &&
    ccModes.knobPickupMonitor.targetRaw === Math.round(ccModes.startVocal * 127),
    `Knob pickup monitor state is wrong: ${JSON.stringify(ccModes.knobPickupMonitor)}`);
  check(Math.abs(ccModes.vocalAfterPickup - ccModes.startVocal) < 1e-9, 'Knob jumped on soft-takeover pickup');
  check(Math.abs(ccModes.vocalAfterMove - 112 / 127) < 1e-9, `Knob did not move after pickup: ${ccModes.vocalAfterMove}`);
  check(ccModes.knobMoveMonitor && ccModes.knobMoveMonitor.engaged === true && ccModes.knobMoveMonitor.phase === 'move',
    'Knob was not marked engaged after pickup');
  check(Math.abs(ccModes.vocalRelativeUp - 65 / 127) < 1e-9, `Relative offset +1 failed: ${ccModes.vocalRelativeUp}`);
  check(ccModes.relativeUpMonitor && ccModes.relativeUpMonitor.relative === true && ccModes.relativeUpMonitor.delta === 1,
    'Relative up step was not reported as delta +1');
  check(Math.abs(ccModes.vocalRelativeDown - 64 / 127) < 1e-9, `Relative offset -1 failed: ${ccModes.vocalRelativeDown}`);
  check(Math.abs(ccModes.vocalRelativeZero - 64 / 127) < 1e-9, 'Relative zero step changed the value');
  check(ccModes.relativeZeroMonitor && ccModes.relativeZeroMonitor.delta === 0 && ccModes.relativeZeroMonitor.dispatch === false,
    'Relative zero step was not suppressed');
  check(Math.abs(ccModes.vocalRelativeTwos - 63 / 127) < 1e-9, `Relative two's-complement failed: ${ccModes.vocalRelativeTwos}`);
  check(Math.abs(ccModes.vocalRelativeSign - 62 / 127) < 1e-9, `Relative sign-bit failed: ${ccModes.vocalRelativeSign}`);
  check(Math.abs(ccModes.vocalVirtual - 32 / 127) < 1e-9, `Virtual knob did not bypass relative decoding: ${ccModes.vocalVirtual}`);
  check(ccModes.savedMode === 'relative-sign' && ccModes.savedSoft === true,
    `Per-profile encoder settings were not saved: ${ccModes.savedMode}/${ccModes.savedSoft}`);

  const outFeedback = await midiPage.evaluate(async () => {
    const api = window.pocketRemixStudio;
    const out = window.__fakeMidiOutput;
    const wasLaunched = api.state.launched;
    api.state.launched = false; // pause frame polling during deterministic clock checks
    try {
      api.engine.playing = false;
      api.midi.setSoftTakeover(false);
      api.midi.setEncoderMode('absolute');
      api.midi.setHardwarePreset('4');
      api.midi.setOutput('lx25-out');
      api.midi.setOutputChannel(3);
      api.midi.setLedFeedback(true);

      // LED feedback: pad 1 on (vocals muted), pad 2 off, knob 1 value, transport off.
      out.sent.length = 0;
      api.state.stems.vocals.muted = true;
      api.state.stems.vocals.fader = 0.5;
      api.midi.refreshFeedback(true);
      const ledSent = out.sent.map((a) => a.slice());

      out.sent.length = 0;
      api.engine.playing = true;
      api.midi.refreshFeedback();
      const transportOn = out.sent.length ? out.sent[out.sent.length - 1].slice() : [];
      api.engine.playing = false;
      api.midi.refreshFeedback();
      const transportOff = out.sent.length ? out.sent[out.sent.length - 1].slice() : [];

      // Physical output clock: Start, ticks, Stop, then SPP + Continue from 5 s.
      api.midi.setClockOut(true);
      out.sent.length = 0;
      api.midi.syncTransport({ playing: true, bpm: 120, position: 0 });
      const started = api.midi.getSnapshot().clockRunning;
      await new Promise((resolve) => setTimeout(resolve, 110));
      const physicalClock = out.sent.map((a) => a.slice());
      api.midi.syncTransport({ playing: false, bpm: 120, position: 0 });
      const stopped = !api.midi.getSnapshot().clockRunning;
      const stopSent = out.sent.some((a) => a.length === 1 && a[0] === 0xFC);
      out.sent.length = 0;
      api.midi.syncTransport({ playing: true, bpm: 120, position: 5 });
      const sppSent = out.sent.map((a) => a.slice());
      await new Promise((resolve) => setTimeout(resolve, 25));

      // Panic while a LED note is on and the clock is running.
      out.sent.length = 0;
      api.midi.panic('test output panic');
      const panicSent = out.sent.map((a) => a.slice());
      const panicState = {
        active: api.midi.getSnapshot().activeOutNotes,
        clock: api.midi.getSnapshot().clockRunning
      };

      // Simulated output path records without touching the physical output.
      api.midi.setClockOut(false);
      api.midi.setOutput('simulated');
      out.sent.length = 0;
      api.midi.setLedFeedback(true);
      api.midi.setClockOut(true);
      api.midi.syncTransport({ playing: true, bpm: 120, position: 0 });
      await new Promise((resolve) => setTimeout(resolve, 80));
      api.midi.syncTransport({ playing: false, bpm: 120, position: 0 });
      const simOutbox = api.midi.getSnapshot().outbox.slice(-50);
      const sim = {
        delivered: simOutbox.filter((e) => e.simulated && e.delivered).length,
        hasStart: simOutbox.some((e) => e.bytes[0] === 0xFA),
        hasClock: simOutbox.some((e) => e.bytes[0] === 0xF8),
        hasStop: simOutbox.some((e) => e.bytes[0] === 0xFC),
        hardwareUntouched: out.sent.length === 0
      };
      api.midi.setClockOut(false);
      api.midi.setOutput('');
      api.midi.setLedFeedback(true);
      return {
        ledSent, transportOn, transportOff, started, physicalClock,
        stopped, stopSent, sppSent, panicSent, panicState, sim
      };
    } finally {
      api.engine.playing = false;
      api.state.launched = wasLaunched;
    }
  });
  const hasBytes = (list, arr) => list.some((m) => m.length === arr.length && m.every((v, i) => v === arr[i]));
  check(hasBytes(outFeedback.ledSent, [0x92, 36, 127]), 'Pad 1 LED on note was not sent to the physical output');
  check(hasBytes(outFeedback.ledSent, [0x92, 37, 0]), 'Pad 2 LED off note was not sent');
  check(hasBytes(outFeedback.ledSent, [0xB2, 89, 64]), 'Knob 1 LED CC feedback was not sent');
  check(hasBytes(outFeedback.ledSent, [0xB2, 106, 0]), 'Transport play LED off was not sent');
  check(hasBytes([outFeedback.transportOn], [0xB2, 106, 127]), `Transport play LED on was not sent: ${JSON.stringify(outFeedback.transportOn)}`);
  check(hasBytes([outFeedback.transportOff], [0xB2, 106, 0]), `Transport play LED off was not sent: ${JSON.stringify(outFeedback.transportOff)}`);
  check(outFeedback.started === true, 'MIDI clock did not start');
  check(outFeedback.physicalClock.some((m) => m.length === 1 && m[0] === 0xFA), 'MIDI Start (0xFA) was not sent');
  check(outFeedback.physicalClock.filter((m) => m.length === 1 && m[0] === 0xF8).length >= 2, 'MIDI clock ticks were not sent');
  check(outFeedback.stopped === true && outFeedback.stopSent, 'MIDI Stop (0xFC) was not sent');
  check(hasBytes(outFeedback.sppSent, [0xF2, 40, 0]), 'MIDI Song Position Pointer for 5 s at 120 BPM was not sent');
  check(outFeedback.sppSent.some((m) => m.length === 1 && m[0] === 0xFB), 'MIDI Continue (0xFB) was not sent');
  check(hasBytes(outFeedback.panicSent, [0x82, 36, 0]), 'Panic did not send Note Off for the active LED note');
  check(hasBytes(outFeedback.panicSent, [0xB2, 123, 0]) && hasBytes(outFeedback.panicSent, [0xB2, 120, 0]), 'Panic did not send All Notes Off/All Sound Off');
  check(hasBytes(outFeedback.panicSent, [0xB2, 64, 0]) && hasBytes(outFeedback.panicSent, [0xE2, 0, 64]), 'Panic did not reset sustain/pitch bend');
  check(hasBytes(outFeedback.panicSent, [0xFC]), 'Panic did not stop the MIDI clock');
  check(outFeedback.panicState.active === 0 && outFeedback.panicState.clock === false, 'Panic left output notes/clock active');
  check(outFeedback.sim.delivered > 0 && outFeedback.sim.hasStart && outFeedback.sim.hasClock && outFeedback.sim.hasStop,
    'Simulated output path did not record clock/transport messages');
  check(outFeedback.sim.hardwareUntouched === true, 'Simulated output path sent to the physical output');
  if (midiErrors.length) {
    throw new Error(`Page errors during mock Web MIDI checks:\n${midiErrors.join('\n')}`);
  }
  await midiContext.close();
  console.log('   PASS — mock Impact LX25+ detection, hardware-path pad/note routing, disconnect panic, reconnect, CC 120, soft takeover on knob/fader and all relative encoder modes.');

  console.log('5/7 Native iOS shell bridge: Core MIDI fallback, Now Playing, remote commands, Share sheet, Files exports…');
  const iosContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block'
  });
  const iosPage = await iosContext.newPage();
  const iosErrors = [];
  iosPage.on('pageerror', (err) => iosErrors.push(String(err)));
  await iosPage.addInitScript(() => {
    const state = {
      remoteHandler: null,
      nowPlaying: [],
      downloads: [],
      shares: [],
      midiSent: [],
      midiPorts: {
        inputs: [{ id: 'coremidi:in:1', name: 'Impact LX25+', manufacturer: 'Nektar', state: 'connected', connection: 'open' }],
        outputs: [{ id: 'coremidi:out:2', name: 'Impact LX25+ Out', manufacturer: 'Nektar', state: 'connected', connection: 'open' }]
      }
    };
    window.__iosNative = state;
    window.prsNative = {
      isNative: true,
      platform: 'ios',
      bridgeVersion: 1,
      appVersion: '2.7.0',
      setNowPlaying(info) { state.nowPlaying.push(info || {}); },
      beginDownload(filename) { state.downloads.push(String(filename || '')); },
      shareFile(payload) { state.shares.push(payload || {}); return true; },
      onRemoteCommand(handler) {
        state.remoteHandler = handler;
        return () => { if (state.remoteHandler === handler) state.remoteHandler = null; };
      }
    };
    window.prsNativeMidi = {
      available: true,
      onMessage: null,
      onStateChanged: null,
      list: async () => ({
        inputs: state.midiPorts.inputs.map((port) => ({ ...port })),
        outputs: state.midiPorts.outputs.map((port) => ({ ...port }))
      }),
      send(outputId, bytes) { state.midiSent.push({ outputId, bytes: Array.from(bytes || []) }); }
    };
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () => { throw new DOMException('Web MIDI unavailable in this test', 'NotSupportedError'); }
    });
  });
  await iosPage.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
  await iosPage.waitForFunction(() => Boolean(window.pocketRemixStudio?.midi), null, { timeout: 30000 });
  await iosPage.click('#btnLaunch');
  await iosPage.waitForFunction(() => {
    const api = window.pocketRemixStudio;
    return Boolean(api?.state?.launched && api?.engine?.loaded && api?.state?.currentTrack);
  }, null, { timeout: 90000 });
  await iosPage.waitForFunction(() => {
    const snap = window.pocketRemixStudio?.midi?.getSnapshot();
    return Boolean(snap?.initialized && snap?.backend === 'coremidi' && snap?.connected);
  }, null, { timeout: 10000 });
  await iosPage.waitForFunction(() => /Native iOS shell/.test(document.getElementById('desktopInfoLine')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  const iosInitial = await iosPage.evaluate(() => {
    const api = window.pocketRemixStudio;
    const snap = api.midi.getSnapshot();
    const native = window.__iosNative;
    const nowPlaying = native.nowPlaying[native.nowPlaying.length - 1] || {};
    return {
      native: window.prsNative?.isNative === true,
      appVersion: window.prsNative?.appVersion || '',
      backend: snap.backend,
      nativeBackend: snap.nativeBackend,
      supported: snap.supported,
      connected: snap.connected,
      selectedInputId: snap.selectedInputId,
      selectedInputName: snap.selectedInputName,
      inputs: snap.inputs.length,
      outputs: snap.outputs.length,
      lx25: snap.lx25Detected,
      nowPlaying,
      desktopPill: document.getElementById('desktopServerPill')?.textContent || '',
      desktopInfo: document.getElementById('desktopInfoLine')?.textContent || '',
      projectExportLabel: document.getElementById('btnProjectExport')?.textContent || '',
      canShare: typeof window.prsNative?.shareFile === 'function'
    };
  });
  check(iosInitial.native && iosInitial.appVersion === '2.7.0', 'Native iOS bridge was not detected');
  check(iosInitial.canShare && iosInitial.projectExportLabel === 'Share Project',
    `Native Share sheet was not reported: ${JSON.stringify({ canShare: iosInitial.canShare, label: iosInitial.projectExportLabel })}`);
  check(iosInitial.backend === 'coremidi' && iosInitial.nativeBackend, `MIDI did not fall back to native Core MIDI: ${iosInitial.backend}`);
  check(iosInitial.supported && iosInitial.connected && iosInitial.selectedInputId === 'coremidi:in:1', 'Native Core MIDI input was not auto-connected');
  check(iosInitial.selectedInputName === 'Impact LX25+' && iosInitial.lx25, `Native LX25+ input was not detected: ${iosInitial.selectedInputName}`);
  check(iosInitial.inputs === 1 && iosInitial.outputs === 1, 'Native Core MIDI port list is wrong');
  check(iosInitial.nowPlaying.active === true && /Neon Nights/.test(iosInitial.nowPlaying.title || '') &&
    iosInitial.nowPlaying.playing === false && Math.abs((iosInitial.nowPlaying.duration || 0) - 19.2) < 0.1,
    `Now Playing metadata is wrong: ${JSON.stringify(iosInitial.nowPlaying)}`);
  check(iosInitial.desktopPill === 'iOS shell' && /Native iOS shell/.test(iosInitial.desktopInfo), 'iOS shell status is not shown');

  const iosMidi = await iosPage.evaluate(() => {
    const api = window.pocketRemixStudio;
    const native = window.__iosNative;
    const before = api.state.stems.vocals.muted;
    window.prsNativeMidi.onMessage('coremidi:in:1', [0x90, 36, 100, 0x80, 36, 0]);
    const after = api.state.stems.vocals.muted;
    const monitor = api.midi.getSnapshot().monitor.slice(-2).map((entry) => ({ action: entry.action, phase: entry.phase }));
    api.midi.setOutput('coremidi:out:2');
    api.midi.setOutputChannel(3);
    api.midi.setHardwarePreset('4');
    api.midi.setLedFeedback(true);
    api.state.stems.vocals.muted = true;
    api.state.stems.drums.muted = false;
    api.midi.refreshFeedback(true);
    return {
      before, after, monitor,
      outputs: api.midi.getSnapshot().outputs.map((port) => ({ id: port.id, name: port.name })),
      selectedOutputName: api.midi.selectedOutputName(),
      midiSent: native.midiSent.map((entry) => entry.bytes)
    };
  });
  check(iosMidi.after === !iosMidi.before, 'Native Core MIDI pad note did not toggle Vocals mute');
  check(iosMidi.monitor.some((entry) => entry.action === 'stem.toggleMute:vocals' && entry.phase === 'on'),
    'Native Core MIDI message was not routed through the MIDI monitor');
  check(iosMidi.outputs.length === 1 && iosMidi.outputs[0].id === 'coremidi:out:2', 'Native Core MIDI output is missing');
  check(iosMidi.selectedOutputName === 'Impact LX25+ Out', `Native output was not selected: ${iosMidi.selectedOutputName}`);
  check(hasBytes(iosMidi.midiSent, [0x92, 36, 127]), 'LED feedback was not forwarded to the native Core MIDI output');

  const iosTransport = await iosPage.evaluate(async () => {
    const api = window.pocketRemixStudio;
    const native = window.__iosNative;
    const waitFor = async (fn, ms = 7000) => {
      const start = Date.now();
      while (Date.now() - start < ms) {
        try { if (fn()) return true; } catch (_) { /* keep waiting */ }
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      return false;
    };
    const handler = native.remoteHandler;
    if (typeof handler !== 'function') return { error: 'no remote handler' };
    handler('play', 0);
    const played = await waitFor(() => api.engine.playing === true && native.nowPlaying.slice(-1)[0]?.playing === true);
    const playingInfo = native.nowPlaying.slice(-1)[0] || {};
    handler('seek', 5);
    const sought = await waitFor(() => Math.abs(api.engine.getSourcePos() - 5) < 0.4);
    handler('pause', 0);
    const paused = await waitFor(() => api.engine.playing === false && native.nowPlaying.slice(-1)[0]?.playing === false);
    const pausedInfo = native.nowPlaying.slice(-1)[0] || {};
    return {
      handler: true, played, sought, pausedOk: paused,
      playing: { active: playingInfo.active, playing: playingInfo.playing, rate: playingInfo.rate, title: playingInfo.title },
      paused: { active: pausedInfo.active, playing: pausedInfo.playing, rate: pausedInfo.rate },
      infoCount: native.nowPlaying.length
    };
  });
  check(!iosTransport.error, `Native remote command handler is missing: ${iosTransport.error}`);
  check(iosTransport.played === true, 'Remote Play command did not start the engine');
  check(iosTransport.playing.active === true && iosTransport.playing.playing === true && iosTransport.playing.rate === 1 &&
    /Neon Nights/.test(iosTransport.playing.title || ''), `Now Playing did not update for playback: ${JSON.stringify(iosTransport.playing)}`);
  check(iosTransport.sought === true, 'Remote seek command did not move the playhead');
  check(iosTransport.pausedOk === true && iosTransport.paused.active === true && iosTransport.paused.playing === false && iosTransport.paused.rate === 0,
    `Now Playing did not update for pause: ${JSON.stringify(iosTransport.paused)}`);

  await iosPage.click('.tab-btn[data-view="sessions"]');
  await iosPage.waitForSelector('#view-sessions.active');
  const iosProjectShare = await iosPage.evaluate(async () => {
    const native = window.__iosNative;
    const waitFor = async (fn, ms = 4000) => {
      const start = Date.now();
      while (Date.now() - start < ms) {
        try { if (fn()) return true; } catch (_) { /* keep waiting */ }
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      return false;
    };
    const wait = await waitFor(() => /Share Project/.test(document.getElementById('btnProjectExport')?.textContent || ''));
    const beforeShares = native.shares.length;
    const beforeDownloads = native.downloads.length;
    document.getElementById('btnProjectExport')?.click();
    const shared = await waitFor(() => native.shares.length > beforeShares);
    const payload = native.shares[native.shares.length - 1] || {};
    let project = null;
    try {
      const binary = atob(payload.data || '');
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      project = JSON.parse(new TextDecoder().decode(bytes));
    } catch (_) { project = null; }
    return {
      wait, shared,
      shareCount: native.shares.length - beforeShares,
      downloads: native.downloads.slice(beforeDownloads),
      filename: payload.filename || '',
      mime: payload.mime || '',
      dataLength: (payload.data || '').length,
      format: project?.format || '',
      version: project?.version || 0,
      projectSongs: project?.project?.songs?.length || 0,
      label: document.getElementById('btnProjectExport')?.textContent || ''
    };
  });
  check(iosProjectShare.wait && iosProjectShare.label === 'Share Project',
    `Project button was not labeled Share: ${iosProjectShare.label}`);
  check(iosProjectShare.shared && iosProjectShare.shareCount === 1 &&
    /^pocket-remix-.*\.prs\.json$/.test(iosProjectShare.filename) && iosProjectShare.mime === 'application/json' &&
    iosProjectShare.dataLength > 100 && iosProjectShare.format === 'prs-project' && iosProjectShare.version === 3 &&
    iosProjectShare.projectSongs >= 1,
    `Project Share sheet payload is wrong: ${JSON.stringify(iosProjectShare)}`);
  check(iosProjectShare.downloads.length === 0,
    `Native project export should share instead of download: ${JSON.stringify(iosProjectShare.downloads)}`);

  await iosPage.evaluate(() => { document.getElementById('btnExport2')?.click(); });
  await iosPage.waitForFunction(() => {
    const api = window.pocketRemixStudio;
    return Boolean(api?.state?.latestTake && api.state.latestTake.kind === 'export' &&
      api.state.latestTake.size > 1000);
  }, null, { timeout: 60000 });
  const iosTakeShare = await iosPage.evaluate(async () => {
    const api = window.pocketRemixStudio;
    const native = window.__iosNative;
    const waitFor = async (fn, ms = 6000) => {
      const start = Date.now();
      while (Date.now() - start < ms) {
        try { if (fn()) return true; } catch (_) { /* keep waiting */ }
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      return false;
    };
    const result = document.getElementById('recordingResult');
    const button = Array.from(result?.querySelectorAll('button') || []).find((el) => /Share/.test(el.textContent || ''));
    const label = button?.textContent || '';
    const beforeShares = native.shares.length;
    const beforeDownloads = native.downloads.length;
    if (button) button.click();
    const shared = await waitFor(() => native.shares.length > beforeShares);
    const payload = native.shares[native.shares.length - 1] || {};
    let riff = '';
    let wave = '';
    let approxBytes = 0;
    try {
      const binary = atob((payload.data || '').slice(0, 32));
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const ascii = (start, len) => Array.from(bytes.slice(start, start + len))
        .map((b) => String.fromCharCode(b)).join('');
      riff = ascii(0, 4);
      wave = ascii(8, 4);
      approxBytes = Math.floor(((payload.data || '').length * 3) / 4);
    } catch (_) { /* ignore */ }
    return {
      label, shared,
      filename: payload.filename || '', mime: payload.mime || '',
      dataLength: (payload.data || '').length, riff, wave, approxBytes,
      downloads: native.downloads.slice(beforeDownloads),
      takeSize: api.state.latestTake?.size || 0
    };
  });
  check(iosTakeShare.label === 'Share audio file',
    `Latest take button was not labeled Share: ${iosTakeShare.label}`);
  check(iosTakeShare.shared && /^pocket-remix-.*-mix-\d+\.wav$/.test(iosTakeShare.filename) &&
    iosTakeShare.mime === 'audio/wav' && iosTakeShare.riff === 'RIFF' && iosTakeShare.wave === 'WAVE' &&
    iosTakeShare.dataLength > 100000 && iosTakeShare.approxBytes >= iosTakeShare.takeSize,
    `WAV bounce Share sheet payload is wrong: ${JSON.stringify(iosTakeShare)}`);
  check(iosTakeShare.downloads.length === 0, 'Native WAV share should not also trigger a download');

  if (iosErrors.length) {
    throw new Error(`Page errors during native iOS shell bridge checks:\n${iosErrors.join('\n')}`);
  }
  await iosContext.close();
  console.log('   PASS — native iOS shell bridge: Core MIDI fallback input/output, Now Playing metadata, remote transport commands, Share sheet for project/WAV and Files export filename hints.');

  console.log('6/7 Stem cache management: sizes, hash linking, reference warnings, row Delete and Clear all…');
  const cacheContext = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: 'block'
  });
  const cachePage = await cacheContext.newPage();
  const cacheErrors = [];
  cachePage.on('pageerror', (err) => cacheErrors.push(String(err)));
  await cachePage.addInitScript(() => {
    const fullHash = 'c1'.repeat(32);
    const legacyPrefix = 'f9'.repeat(10);
    const legacyFullHash = legacyPrefix + 'f9'.repeat(22);
    const serverOnlyHash = 'e3'.repeat(32);
    const serverOnlyPrefix = serverOnlyHash.slice(0, 20);
    const mock = {
      items: [
        {
          id: `${fullHash.slice(0, 20)}-htdemucs`, name: 'Shared Song', model: 'htdemucs', device: 'cuda',
          hash: fullHash, hash_prefix: fullHash.slice(0, 20), created_at: 1700000000, updated_at: 1700000100,
          size_bytes: 5000, cache_bytes: 4096,
          stem_bytes: { vocals: 1024, drums: 1024, bass: 1024, other: 1024 },
          library_path: 'Music/shared.mp3'
        },
        {
          id: `${legacyPrefix}-htdemucs`, name: 'Legacy Song', model: 'htdemucs', device: 'cached',
          hash: '', hash_prefix: legacyPrefix, created_at: 1699990000, updated_at: 1699990100,
          size_bytes: 4000, cache_bytes: 2048,
          stem_bytes: { vocals: 512, drums: 512, bass: 512, other: 512 },
          library_path: 'Music/legacy.mp3'
        },
        {
          id: `${serverOnlyPrefix}-htdemucs`, name: 'Server Only', model: 'htdemucs', device: 'cuda',
          hash: serverOnlyHash, hash_prefix: serverOnlyPrefix, created_at: 1700001000, updated_at: 1700001100,
          size_bytes: 3000, cache_bytes: 1024,
          stem_bytes: { vocals: 256, drums: 256, bass: 256, other: 256 },
          library_path: 'Music/server-only.mp3'
        }
      ],
      calls: [],
      confirms: []
    };
    window.__cacheMock = mock;
    window.__cacheSeeds = { fullHash, legacyPrefix, legacyFullHash, serverOnlyHash };
    localStorage.setItem('prs_server_url_v1', 'http://mock.prs');
    localStorage.setItem('prs_offline_library_v1', JSON.stringify([
      { id: 'local:aaa:1100', name: 'Shared Song', size: 1100, type: 'audio/mpeg', hash: fullHash, addedAt: 1, duration: 12, bpm: 100, sourceType: 'ai', sourceLabel: 'Imported file' },
      { id: 'local:bbb:2200', name: 'Offline Only', size: 2200, type: 'audio/mpeg', hash: 'b4'.repeat(32), addedAt: 2, duration: 20, bpm: 90, sourceType: 'instant', sourceLabel: 'Imported file' },
      { id: 'local:legacy:3300', name: 'Legacy Song', size: 3300, type: 'audio/mpeg', hash: legacyFullHash, addedAt: 3, duration: 30, bpm: 95, sourceType: 'ai', sourceLabel: 'Imported file' }
    ]));
    localStorage.setItem('prs_sessions_v1', JSON.stringify([
      {
        id: 'sess-club', name: 'Club Edit', savedAt: 1700000000000,
        track: {
          name: 'Shared Song', origin: 'offline', sourceType: 'ai', offlineId: 'local:aaa:1100',
          serverPath: 'Music/shared.mp3', hash: fullHash, mime: 'audio/mpeg', size: 1100
        },
        grid: { bpm: 100, beatOffset: 0 }, mix: {}, quantize: 1, loop: null, cues: [], pads: {},
        activeBank: 'loops', activeTarget: 'mix'
      }
    ]));
    localStorage.setItem('prs_project_v1', JSON.stringify({
      name: 'Live Set', activeSongId: 'song-live',
      songs: [
        {
          id: 'song-live', name: 'Live Opener', createdAt: 1700000000000,
          track: {
            name: 'Legacy Song', origin: 'offline', sourceType: 'ai', offlineId: 'local:legacy:3300',
            serverPath: 'Music/legacy.mp3', hash: legacyFullHash, mime: 'audio/mpeg', size: 3300,
            stemCache: { offlineId: 'local:legacy:3300', serverPath: 'Music/legacy.mp3', hash: legacyFullHash }
          },
          grid: { bpm: 100, beatOffset: 0 }, mix: {}, quantize: 1, loop: null, cues: [], pads: {},
          activeBank: 'loops', activeTarget: 'mix', scenes: [], activeScene: -1
        }
      ]
    }));
    window.confirm = (message) => {
      mock.confirms.push(String(message || ''));
      return window.__cacheConfirmResult !== false;
    };
    const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' }
    });
    window.fetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : String(input?.url || input);
      const method = String(init?.method || 'GET').toUpperCase();
      mock.calls.push({ method, url });
      let parsed;
      try { parsed = new URL(url, location.href); } catch (_) { return jsonResponse({ detail: 'Bad URL' }, 400); }
      if (parsed.origin !== 'http://mock.prs') return jsonResponse({ detail: 'Not mocked' }, 404);
      const path = parsed.pathname;
      if (path === '/api/health') {
        return jsonResponse({ status: 'ok', model: 'htdemucs', demucs_available: true, queue: 0, gpu_name: 'Mock GPU', device: 'cuda' });
      }
      if (path === '/api/library' && method === 'GET') {
        return jsonResponse({
          root: '/mock/music', count: 2,
          items: [
            { name: 'Morning Take', path: 'Morning Take.wav', size: 4321, modified: 1700000001, ext: 'wav' },
            { name: 'Night Drive', path: 'sub/Night Drive.mp3', size: 1234, modified: 1700000000, ext: 'mp3' }
          ]
        });
      }
      if (path === '/api/cache' && method === 'GET') {
        const total = mock.items.reduce((sum, item) => sum + (item.cache_bytes || 0), 0);
        return jsonResponse({ cache_dir: '/mock/cache', count: mock.items.length, total_bytes: total, items: mock.items });
      }
      if (path === '/api/cache' && method === 'DELETE') {
        const removed = mock.items.length;
        const freed = mock.items.reduce((sum, item) => sum + (item.cache_bytes || 0), 0);
        mock.items = [];
        return jsonResponse({ ok: true, removed, freed_bytes: freed });
      }
      if (path.startsWith('/api/cache/') && method === 'DELETE') {
        const id = decodeURIComponent(path.slice('/api/cache/'.length));
        const idx = mock.items.findIndex((item) => item.id === id);
        if (idx < 0) return jsonResponse({ detail: 'Cache entry not found.' }, 404);
        const [removed] = mock.items.splice(idx, 1);
        return jsonResponse({ ok: true, id, freed_bytes: removed.cache_bytes || 0 });
      }
      return jsonResponse({ detail: 'Not mocked' }, 404);
    };
  });
  await cachePage.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
  await cachePage.waitForFunction(() => Boolean(window.pocketRemixStudio?.midi), null, { timeout: 30000 });
  await cachePage.evaluate(() => { document.getElementById('startup')?.classList.add('hidden'); });
  await cachePage.click('.tab-btn[data-view="library"]');
  await cachePage.waitForSelector('#view-library.active');
  const waitCacheIdle = async (expectedRows) => {
    const cond = (rows) => {
      const api = window.pocketRemixStudio;
      const state = api?.state;
      return Boolean(state?.serverOk && state?.serverCache?.loaded && !state?.cacheBusy && !state?.cacheRefreshPromise &&
        api.cacheRows().length === rows);
    };
    await cachePage.waitForFunction(cond, expectedRows, { timeout: 20000 });
    await cachePage.waitForTimeout(250);
    await cachePage.waitForFunction(cond, expectedRows, { timeout: 5000 });
  };
  await waitCacheIdle(4);
  await cachePage.waitForFunction(() => {
    const api = window.pocketRemixStudio;
    return Boolean(api?.state?.serverLibrary?.length === 2 &&
      document.querySelectorAll('#serverLibrary .list-item').length === 2);
  }, null, { timeout: 10000 });

  const cacheInitial = await cachePage.evaluate(() => {
    const api = window.pocketRemixStudio;
    return {
      rows: api.cacheRows().map((row) => ({
        key: row.key, title: row.title, hash: row.hash, hashPrefix: row.hashPrefix,
        offlineBytes: row.offlineBytes, serverBytes: row.serverBytes, totalBytes: row.totalBytes,
        serverIds: row.serverEntries.map((entry) => entry.id),
        hasOffline: Boolean(row.offline)
      })),
      cacheCount: document.getElementById('cacheCount')?.textContent || '',
      offlineSize: document.getElementById('offlineCacheSize')?.textContent || '',
      offlineDetail: document.getElementById('offlineCacheDetail')?.textContent || '',
      serverSize: document.getElementById('serverCacheSize')?.textContent || '',
      serverDetail: document.getElementById('serverCacheDetail')?.textContent || '',
      totalSize: document.getElementById('totalCacheSize')?.textContent || '',
      cacheNote: document.getElementById('cacheNote')?.textContent || '',
      itemTitles: Array.from(document.querySelectorAll('#cacheList .cache-item strong')).map((el) => el.textContent),
      refNotes: Array.from(document.querySelectorAll('#cacheList .cache-ref')).map((el) => el.textContent),
      deleteButtons: Array.from(document.querySelectorAll('#cacheList [data-cache-delete]')).map((el) => el.dataset.cacheDelete),
      clearDisabled: document.getElementById('btnClearServerCache')?.disabled,
      refreshDisabled: document.getElementById('btnServerCacheRefresh')?.disabled,
      offlineSearchPresent: Boolean(document.getElementById('offlineLibrarySearch')),
      serverSearchPresent: Boolean(document.getElementById('serverLibrarySearch')),
      cacheSearchPresent: Boolean(document.getElementById('cacheSearch')),
      filterChips: Array.from(document.querySelectorAll('#cacheFilters [data-cache-filter]')).map((el) => el.dataset.cacheFilter),
      filterStates: Array.from(document.querySelectorAll('#cacheFilters [data-cache-filter]')).map((el) => ({
        key: el.dataset.cacheFilter,
        active: el.classList.contains('active'),
        pressed: el.getAttribute('aria-pressed')
      })),
      sortPresent: Boolean(document.getElementById('btnCacheSortLargest')),
      sortPressed: document.getElementById('btnCacheSortLargest')?.getAttribute('aria-pressed') || '',
      serverLibraryRows: Array.from(document.querySelectorAll('#serverLibrary .list-item strong')).map((el) => el.textContent),
      offlineLibraryRows: Array.from(document.querySelectorAll('#offlineLibrary .list-item strong')).map((el) => el.textContent),
      offlineCount: document.getElementById('offlineCount')?.textContent || '',
      serverCache: api.state.serverCache
    };
  });
  const cacheSeeds = await cachePage.evaluate(() => window.__cacheSeeds);
  const sharedServerId = `${cacheSeeds.fullHash.slice(0, 20)}-htdemucs`;
  const legacyServerId = `${cacheSeeds.legacyPrefix}-htdemucs`;
  check(cacheInitial.rows.length === 4 &&
    JSON.stringify(cacheInitial.itemTitles) === JSON.stringify(['Legacy Song', 'Offline Only', 'Server Only', 'Shared Song']),
    `Cache rows are wrong: ${JSON.stringify(cacheInitial.itemTitles)}`);
  const sharedRow = cacheInitial.rows.find((row) => row.title === 'Shared Song');
  check(sharedRow && sharedRow.hasOffline && sharedRow.offlineBytes === 1100 && sharedRow.serverBytes === 4096 && sharedRow.totalBytes === 5196 &&
    sharedRow.serverIds.length === 1 && sharedRow.serverIds[0] === sharedServerId,
    `Shared Song was not merged by full hash: ${JSON.stringify(sharedRow)}`);
  const legacyRow = cacheInitial.rows.find((row) => row.title === 'Legacy Song');
  check(legacyRow && legacyRow.hasOffline && legacyRow.offlineBytes === 3300 && legacyRow.serverBytes === 2048 && legacyRow.totalBytes === 5348 &&
    legacyRow.serverIds.length === 1 && legacyRow.serverIds[0] === legacyServerId && legacyRow.hashPrefix === cacheSeeds.legacyPrefix,
    `Legacy Song was not merged by hash prefix: ${JSON.stringify(legacyRow)}`);
  const offlineOnlyRow = cacheInitial.rows.find((row) => row.title === 'Offline Only');
  check(offlineOnlyRow && offlineOnlyRow.hasOffline && offlineOnlyRow.offlineBytes === 2200 && offlineOnlyRow.serverBytes === 0 && offlineOnlyRow.totalBytes === 2200,
    `Offline Only row is wrong: ${JSON.stringify(offlineOnlyRow)}`);
  const serverOnlyRow = cacheInitial.rows.find((row) => row.title === 'Server Only');
  check(serverOnlyRow && !serverOnlyRow.hasOffline && serverOnlyRow.offlineBytes === 0 && serverOnlyRow.serverBytes === 1024 && serverOnlyRow.totalBytes === 1024,
    `Server Only row is wrong: ${JSON.stringify(serverOnlyRow)}`);
  check(cacheInitial.cacheCount === '4 songs', `Unexpected cache count label: ${cacheInitial.cacheCount}`);
  check(cacheInitial.offlineSize === '6 KB' && /^3 tracks/.test(cacheInitial.offlineDetail),
    `Offline summary is wrong: ${cacheInitial.offlineSize} / ${cacheInitial.offlineDetail}`);
  check(cacheInitial.serverSize === '7 KB' && /^3 cached on PC/.test(cacheInitial.serverDetail) && /\/mock\/cache/.test(cacheInitial.serverDetail),
    `Server summary is wrong: ${cacheInitial.serverSize} / ${cacheInitial.serverDetail}`);
  check(cacheInitial.totalSize === '13 KB', `Total size is wrong: ${cacheInitial.totalSize}`);
  check(/\/mock\/cache/.test(cacheInitial.cacheNote) && /hash/.test(cacheInitial.cacheNote), 'Cache note is missing the server cache folder or hash linking');
  check(cacheInitial.clearDisabled === false && cacheInitial.refreshDisabled === false, 'Cache buttons should be enabled');
  check(cacheInitial.refNotes.some((text) => /saved session “Club Edit”/.test(text)) &&
    cacheInitial.refNotes.some((text) => /project song “Live Opener”/.test(text)),
    `Reference notes are missing saved session/project names: ${JSON.stringify(cacheInitial.refNotes)}`);
  check(cacheInitial.offlineSearchPresent && cacheInitial.serverSearchPresent && cacheInitial.cacheSearchPresent && cacheInitial.sortPresent,
    'Library/cache search controls are missing');
  check(JSON.stringify(cacheInitial.filterChips) === JSON.stringify(['all', 'offline', 'server', 'both', 'referenced']),
    `Stem cache filter chips are wrong: ${JSON.stringify(cacheInitial.filterChips)}`);
  check(cacheInitial.filterStates.every((state) => state.active === (state.key === 'all') &&
    state.pressed === (state.key === 'all' ? 'true' : 'false')) && cacheInitial.sortPressed === 'false',
    'Stem cache filter/sort initial states are wrong');
  check(JSON.stringify(cacheInitial.serverLibraryRows) === JSON.stringify(['Morning Take', 'Night Drive']),
    `Server library rows were not loaded: ${JSON.stringify(cacheInitial.serverLibraryRows)}`);
  check(JSON.stringify(cacheInitial.offlineLibraryRows) === JSON.stringify(['Shared Song', 'Offline Only', 'Legacy Song']) &&
    cacheInitial.offlineCount === '3 tracks',
    `Offline library rows/count are wrong: ${JSON.stringify(cacheInitial.offlineLibraryRows)} / ${cacheInitial.offlineCount}`);

  const cachePageState = () => cachePage.evaluate(() => ({
    cacheTitles: Array.from(document.querySelectorAll('#cacheList .cache-item strong')).map((el) => el.textContent),
    cacheText: document.getElementById('cacheList')?.textContent || '',
    cacheCount: document.getElementById('cacheCount')?.textContent || '',
    totalSize: document.getElementById('totalCacheSize')?.textContent || '',
    activeFilter: document.querySelector('#cacheFilters [data-cache-filter].active')?.dataset.cacheFilter || '',
    pressed: Array.from(document.querySelectorAll('#cacheFilters [data-cache-filter]'))
      .map((el) => `${el.dataset.cacheFilter}:${el.getAttribute('aria-pressed')}`).join(','),
    sortActive: document.getElementById('btnCacheSortLargest')?.classList.contains('active') === true,
    sortPressed: document.getElementById('btnCacheSortLargest')?.getAttribute('aria-pressed') || '',
    offlineTitles: Array.from(document.querySelectorAll('#offlineLibrary .list-item strong')).map((el) => el.textContent),
    offlineCount: document.getElementById('offlineCount')?.textContent || '',
    offlineText: document.getElementById('offlineLibrary')?.textContent || '',
    serverTitles: Array.from(document.querySelectorAll('#serverLibrary .list-item strong')).map((el) => el.textContent),
    serverText: document.getElementById('serverLibrary')?.textContent || ''
  }));

  // Offline Library search: song name, hash prefix and empty state.
  await cachePage.fill('#offlineLibrarySearch', 'legacy');
  let searchState = await cachePageState();
  check(JSON.stringify(searchState.offlineTitles) === JSON.stringify(['Legacy Song']) && searchState.offlineCount === '1 of 3 tracks',
    `Offline search by name failed: ${JSON.stringify(searchState.offlineTitles)} / ${searchState.offlineCount}`);
  await cachePage.fill('#offlineLibrarySearch', cacheSeeds.legacyFullHash.slice(0, 12).toUpperCase());
  searchState = await cachePageState();
  check(JSON.stringify(searchState.offlineTitles) === JSON.stringify(['Legacy Song']) && searchState.offlineCount === '1 of 3 tracks',
    `Offline search by hash prefix failed: ${JSON.stringify(searchState.offlineTitles)}`);
  await cachePage.fill('#offlineLibrarySearch', 'zzz');
  searchState = await cachePageState();
  check(searchState.offlineTitles.length === 0 && /No imported tracks match this search\./.test(searchState.offlineText) &&
    searchState.offlineCount === '0 of 3 tracks',
    `Offline search empty state failed: ${JSON.stringify(searchState)}`);
  await cachePage.fill('#offlineLibrarySearch', '');
  searchState = await cachePageState();
  check(searchState.offlineTitles.length === 3 && searchState.offlineCount === '3 tracks',
    `Clearing Offline search failed: ${JSON.stringify(searchState.offlineTitles)} / ${searchState.offlineCount}`);

  // Server Music Library search: song name, filename/path and empty state.
  await cachePage.fill('#serverLibrarySearch', 'morning take.wav');
  searchState = await cachePageState();
  check(JSON.stringify(searchState.serverTitles) === JSON.stringify(['Morning Take']),
    `Server library filename search failed: ${JSON.stringify(searchState.serverTitles)}`);
  await cachePage.fill('#serverLibrarySearch', 'SUB/');
  searchState = await cachePageState();
  check(JSON.stringify(searchState.serverTitles) === JSON.stringify(['Night Drive']),
    `Server library path search failed: ${JSON.stringify(searchState.serverTitles)}`);
  await cachePage.fill('#serverLibrarySearch', 'zzz');
  searchState = await cachePageState();
  check(searchState.serverTitles.length === 0 && /No server audio files match this search\./.test(searchState.serverText),
    `Server library empty search state failed: ${JSON.stringify(searchState)}`);
  await cachePage.fill('#serverLibrarySearch', '');
  searchState = await cachePageState();
  check(searchState.serverTitles.length === 2, 'Clearing server library search failed');

  // Stem cache search: title, full hash prefix, legacy prefix, server filename and empty state.
  await cachePage.fill('#cacheSearch', 'shared');
  searchState = await cachePageState();
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Shared Song']) &&
    searchState.cacheCount === '1 of 4 songs' && searchState.totalSize === '13 KB',
    `Cache search by name failed: ${JSON.stringify(searchState.cacheTitles)} / ${searchState.cacheCount} / ${searchState.totalSize}`);
  await cachePage.fill('#cacheSearch', cacheSeeds.fullHash.slice(0, 12).toUpperCase());
  searchState = await cachePageState();
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Shared Song']) && searchState.cacheCount === '1 of 4 songs',
    `Cache search by full-hash prefix failed: ${JSON.stringify(searchState.cacheTitles)}`);
  await cachePage.fill('#cacheSearch', cacheSeeds.legacyPrefix.toUpperCase());
  searchState = await cachePageState();
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Legacy Song']) && searchState.cacheCount === '1 of 4 songs',
    `Cache search by legacy hash prefix failed: ${JSON.stringify(searchState.cacheTitles)}`);
  await cachePage.fill('#cacheSearch', 'Music/legacy.mp3');
  searchState = await cachePageState();
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Legacy Song']) && searchState.cacheCount === '1 of 4 songs',
    `Cache search by server filename failed: ${JSON.stringify(searchState.cacheTitles)}`);
  await cachePage.fill('#cacheSearch', cacheSeeds.serverOnlyHash.slice(0, 12));
  searchState = await cachePageState();
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Server Only']) && searchState.cacheCount === '1 of 4 songs',
    `Cache search by server hash prefix failed: ${JSON.stringify(searchState.cacheTitles)}`);
  await cachePage.fill('#cacheSearch', 'zzz');
  searchState = await cachePageState();
  check(searchState.cacheTitles.length === 0 && /No cached songs match this search or filter\./.test(searchState.cacheText) &&
    searchState.cacheCount === '0 of 4 songs' && searchState.totalSize === '13 KB',
    `Cache search empty state failed: ${JSON.stringify(searchState)}`);
  await cachePage.fill('#cacheSearch', '');
  searchState = await cachePageState();
  check(searchState.cacheTitles.length === 4 && searchState.cacheCount === '4 songs', 'Clearing cache search failed');

  // Stem cache filter chips: All, Offline only, Server only, Both, Referenced.
  const clickCacheFilter = async (filter) => {
    await cachePage.click(`#cacheFilters [data-cache-filter="${filter}"]`);
    return cachePageState();
  };
  searchState = await clickCacheFilter('offline');
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Offline Only']) && searchState.cacheCount === '1 of 4 songs' &&
    searchState.activeFilter === 'offline' &&
    searchState.pressed === 'all:false,offline:true,server:false,both:false,referenced:false',
    `Offline-only filter failed: ${JSON.stringify(searchState)}`);
  searchState = await clickCacheFilter('server');
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Server Only']) && searchState.cacheCount === '1 of 4 songs' &&
    searchState.activeFilter === 'server',
    `Server-only filter failed: ${JSON.stringify(searchState.cacheTitles)}`);
  searchState = await clickCacheFilter('both');
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Legacy Song', 'Shared Song']) &&
    searchState.cacheCount === '2 of 4 songs' && searchState.activeFilter === 'both',
    `Both filter failed: ${JSON.stringify(searchState.cacheTitles)}`);
  searchState = await clickCacheFilter('referenced');
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Legacy Song', 'Shared Song']) &&
    searchState.cacheCount === '2 of 4 songs' && searchState.activeFilter === 'referenced',
    `Referenced filter failed: ${JSON.stringify(searchState.cacheTitles)}`);
  await cachePage.fill('#cacheSearch', 'legacy');
  searchState = await cachePageState();
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Legacy Song']) && searchState.cacheCount === '1 of 4 songs',
    `Filter + search did not combine: ${JSON.stringify(searchState.cacheTitles)}`);
  await cachePage.fill('#cacheSearch', '');
  searchState = await clickCacheFilter('all');
  check(searchState.cacheTitles.length === 4 && searchState.cacheCount === '4 songs' && searchState.activeFilter === 'all',
    `All filter failed: ${JSON.stringify(searchState.cacheTitles)}`);

  // Quick largest-first sort and back to alphabetical.
  await cachePage.click('#btnCacheSortLargest');
  searchState = await cachePageState();
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Legacy Song', 'Shared Song', 'Offline Only', 'Server Only']) &&
    searchState.sortActive && searchState.sortPressed === 'true' && searchState.cacheCount === '4 songs',
    `Largest-first sort failed: ${JSON.stringify(searchState)}`);
  await cachePage.click('#btnCacheSortLargest');
  searchState = await cachePageState();
  check(JSON.stringify(searchState.cacheTitles) === JSON.stringify(['Legacy Song', 'Offline Only', 'Server Only', 'Shared Song']) &&
    !searchState.sortActive && searchState.sortPressed === 'false',
    `Turning off largest-first sort failed: ${JSON.stringify(searchState)}`);

  // Cancel Clear all first: nothing may be deleted or requested.
  const callsBeforeCancel = await cachePage.evaluate(() => {
    window.__cacheConfirmResult = false;
    return window.__cacheMock.calls.length;
  });
  await cachePage.click('#btnClearServerCache');
  const afterCancel = await cachePage.evaluate(() => ({
    confirms: window.__cacheMock.confirms.slice(),
    calls: window.__cacheMock.calls.length,
    rows: window.pocketRemixStudio.cacheRows().length,
    offlineMeta: JSON.parse(localStorage.getItem('prs_offline_library_v1') || '[]').length,
    offlineLibraryRows: document.querySelectorAll('#offlineLibrary .list-item').length
  }));
  check(afterCancel.confirms.length === 1 && /Clear all cached stems\?/.test(afterCancel.confirms[0]) &&
    /Live Opener/.test(afterCancel.confirms[0]) && /hash links/.test(afterCancel.confirms[0]),
    `Clear-all confirmation is missing the reference warning: ${JSON.stringify(afterCancel.confirms)}`);
  check(afterCancel.calls === callsBeforeCancel && afterCancel.rows === 4 && afterCancel.offlineMeta === 3 && afterCancel.offlineLibraryRows === 3,
    `Cancelling Clear all changed the cache: ${JSON.stringify(afterCancel)}`);

  // Row Delete removes offline audio + matching server cache, but keeps session/project hash links.
  await cachePage.evaluate(() => { window.__cacheConfirmResult = true; });
  await cachePage.click('#cacheList [data-cache-delete="offline:local:aaa:1100"]');
  await waitCacheIdle(3);
  const afterDelete = await cachePage.evaluate(() => {
    const api = window.pocketRemixStudio;
    const file = api.buildProjectFile();
    return {
      confirm: window.__cacheMock.confirms[1] || '',
      showsFallback: window.__cacheMock.confirms.length === 2,
      calls: window.__cacheMock.calls,
      serverItems: window.__cacheMock.items.map((item) => item.id),
      rows: api.cacheRows().map((row) => ({ key: row.key, title: row.title, totalBytes: row.totalBytes, serverIds: row.serverEntries.map((entry) => entry.id), hasOffline: Boolean(row.offline) })),
      offlineMeta: JSON.parse(localStorage.getItem('prs_offline_library_v1') || '[]').map((item) => item.id),
      countLabel: document.getElementById('cacheCount')?.textContent || '',
      totalSize: document.getElementById('totalCacheSize')?.textContent || '',
      projectStemHash: file.project?.songs?.[0]?.track?.stemCache?.hash || '',
      projectSongHash: file.project?.songs?.[0]?.track?.hash || '',
      sessionHash: file.sessions?.[0]?.track?.hash || '',
      sessionOfflineId: file.sessions?.[0]?.track?.offlineId || ''
    };
  });
  check(afterDelete.showsFallback && /Referenced by saved session “Club Edit”/.test(afterDelete.confirm) &&
    /keeps? their hash links|hash links/.test(afterDelete.confirm) && /not touched/.test(afterDelete.confirm) &&
    /1 KB of offline audio/.test(afterDelete.confirm) && /4 KB of cached stems/.test(afterDelete.confirm),
    `Row Delete confirmation did not warn about references: ${afterDelete.confirm}`);
  check(afterDelete.calls.some((call) => call.method === 'DELETE' && call.url === `http://mock.prs/api/cache/${sharedServerId}`),
    `Row Delete did not call the server cache API: ${JSON.stringify(afterDelete.calls)}`);
  check(afterDelete.serverItems.length === 2 && !afterDelete.serverItems.includes(sharedServerId),
    `Deleted server cache is still in the mock: ${JSON.stringify(afterDelete.serverItems)}`);
  check(afterDelete.rows.length === 3 && !afterDelete.rows.some((row) => row.title === 'Shared Song') &&
    afterDelete.rows.some((row) => row.title === 'Legacy Song' && row.serverIds.length === 1),
    `After Delete rows are wrong: ${JSON.stringify(afterDelete.rows)}`);
  check(afterDelete.offlineMeta.length === 2 && !afterDelete.offlineMeta.includes('local:aaa:1100') &&
    afterDelete.offlineMeta.includes('local:legacy:3300') && afterDelete.offlineMeta.includes('local:bbb:2200'),
    `Offline metadata after Delete is wrong: ${JSON.stringify(afterDelete.offlineMeta)}`);
  check(afterDelete.countLabel === '3 songs' && afterDelete.totalSize === '8 KB',
    `Cache summary did not update after Delete: ${afterDelete.countLabel} / ${afterDelete.totalSize}`);
  check(afterDelete.projectStemHash === cacheSeeds.legacyFullHash && afterDelete.projectSongHash === cacheSeeds.legacyFullHash &&
    afterDelete.sessionHash === cacheSeeds.fullHash && afterDelete.sessionOfflineId === 'local:aaa:1100',
    `Saved-session/project hash links changed after cache deletion: ${JSON.stringify(afterDelete)}`);

  // Clear all cached stems: offline audio + server stems go, project/session hash links stay.
  await cachePage.click('#btnClearServerCache');
  await waitCacheIdle(0);
  const afterClear = await cachePage.evaluate(() => {
    const api = window.pocketRemixStudio;
    const file = api.buildProjectFile();
    return {
      confirms: window.__cacheMock.confirms,
      calls: window.__cacheMock.calls,
      rows: api.cacheRows().length,
      serverItems: window.__cacheMock.items.length,
      offlineMeta: JSON.parse(localStorage.getItem('prs_offline_library_v1') || '[]').length,
      offlineLibraryText: document.getElementById('offlineLibrary')?.textContent || '',
      countLabel: document.getElementById('cacheCount')?.textContent || '',
      offlineSize: document.getElementById('offlineCacheSize')?.textContent || '',
      offlineDetail: document.getElementById('offlineCacheDetail')?.textContent || '',
      serverSize: document.getElementById('serverCacheSize')?.textContent || '',
      serverDetail: document.getElementById('serverCacheDetail')?.textContent || '',
      totalSize: document.getElementById('totalCacheSize')?.textContent || '',
      listText: document.getElementById('cacheList')?.textContent || '',
      clearDisabled: document.getElementById('btnClearServerCache')?.disabled,
      projectStemHash: file.project?.songs?.[0]?.track?.stemCache?.hash || '',
      sessionHash: file.sessions?.[0]?.track?.hash || ''
    };
  });
  check(afterClear.confirms.length === 3, `Expected three confirmations: ${JSON.stringify(afterClear.confirms)}`);
  check(/Clear all cached stems\?/.test(afterClear.confirms[2]) && /Live Opener/.test(afterClear.confirms[2]) && /hash links/.test(afterClear.confirms[2]),
    `Clear-all confirmation did not warn about project references: ${afterClear.confirms[2]}`);
  check(afterClear.calls.some((call) => call.method === 'DELETE' && call.url === 'http://mock.prs/api/cache'),
    'Clear all did not call DELETE /api/cache');
  check(afterClear.rows === 0 && afterClear.serverItems === 0 && afterClear.offlineMeta === 0,
    `Cache was not fully cleared: ${JSON.stringify(afterClear)}`);
  check(afterClear.countLabel === '0 songs' && afterClear.offlineSize === '0 B' && afterClear.offlineDetail === '0 tracks in browser storage' &&
    afterClear.serverSize === '0 B' && afterClear.totalSize === '0 B',
    `Cache summary is wrong after Clear all: ${JSON.stringify(afterClear)}`);
  check(/No cached stems yet/.test(afterClear.listText) && /No imported tracks yet/.test(afterClear.offlineLibraryText) && afterClear.clearDisabled === true,
    'Empty cache/offline state is wrong after Clear all');
  check(afterClear.projectStemHash === cacheSeeds.legacyFullHash && afterClear.sessionHash === cacheSeeds.fullHash,
    'Saved-session/project hash links were not kept after clearing caches');

  if (cacheErrors.length) {
    throw new Error(`Page errors during stem cache checks:\n${cacheErrors.join('\n')}`);
  }
  await cacheContext.close();
  console.log('   PASS — cache sizes, full/prefix hash merging, reference warnings, row Delete (offline + server) and Clear all keep session/project hash links.');

  console.log('7/7 Installable PWA + offline launch: manifest, service worker cache, offline reload and demo…');
  const pwaContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'allow'
  });
  const pwaPage = await pwaContext.newPage();
  const pwaErrors = [];
  pwaPage.on('pageerror', (err) => pwaErrors.push(String(err)));
  await pwaPage.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
  await pwaPage.waitForFunction(() => Boolean(window.pocketRemixStudio?.midi), null, { timeout: 30000 });
  const pwaInfo = await pwaPage.evaluate(async () => {
    const manifestLink = document.querySelector('link[rel="manifest"]');
    const appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
    let manifest = null;
    let manifestOk = false;
    if (manifestLink) {
      try {
        const res = await fetch(manifestLink.href);
        manifestOk = res.ok;
        manifest = await res.json();
      } catch (_) { manifest = null; }
    }
    if (!('serviceWorker' in navigator)) return { manifest, manifestOk, swSupported: false };
    let reg;
    try {
      reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Service worker did not become ready.')), 15000))
      ]);
    } catch (err) {
      return { manifest, manifestOk, swSupported: true, error: String(err?.message || err) };
    }
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 6000);
        navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(timer); resolve(); }, { once: true });
      });
    }
    const cacheNames = await caches.keys();
    const cacheName = cacheNames.find((key) => /^pocket-remix-v\d+$/.test(key)) || '';
    let paths = [];
    if (cacheName) {
      const cache = await caches.open(cacheName);
      paths = (await cache.keys()).map((req) => new URL(req.url).pathname);
    }
    return {
      manifest, manifestOk,
      manifestHref: manifestLink?.href || '',
      appleIcon: appleIcon?.href || '',
      appleCapable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute('content') || '',
      swSupported: true,
      scope: reg.scope,
      script: reg.active?.scriptURL || '',
      state: reg.active?.state || '',
      controller: Boolean(navigator.serviceWorker.controller),
      cacheName, cacheNames, paths
    };
  });
  const pwaRequiredPaths = [
    '/', '/index.html', '/manifest.webmanifest', '/css/app.css', '/js/app.js',
    '/js/audio-engine.js', '/js/effects-rack.js', '/js/pitch-shifter-worklet.js',
    '/js/bitcrusher-worklet.js', '/js/ios-bridge.js', '/js/cache-utils.js',
    '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png'
  ];
  check(pwaInfo.manifestOk && pwaInfo.manifest?.display === 'standalone' &&
    pwaInfo.manifest?.short_name === 'Pocket Remix' && pwaInfo.manifest?.start_url === './index.html' &&
    (pwaInfo.manifest?.icons || []).some((icon) => icon.sizes === '192x192') &&
    (pwaInfo.manifest?.icons || []).some((icon) => icon.sizes === '512x512') &&
    /manifest\.webmanifest$/.test(pwaInfo.manifestHref) && /apple-touch-icon\.png$/.test(pwaInfo.appleIcon) &&
    pwaInfo.appleCapable === 'yes',
    `PWA manifest/install metadata is wrong: ${JSON.stringify({ manifest: pwaInfo.manifest, href: pwaInfo.manifestHref, apple: pwaInfo.appleIcon, capable: pwaInfo.appleCapable })}`);
  check(!pwaInfo.error && pwaInfo.swSupported && pwaInfo.controller && pwaInfo.state === 'activated' &&
    pwaInfo.script === `${baseUrl}/sw.js` && pwaInfo.scope === `${baseUrl}/` &&
    /^pocket-remix-v\d+$/.test(pwaInfo.cacheName || '') &&
    pwaRequiredPaths.every((pathname) => pwaInfo.paths.includes(pathname)),
    `Service worker cache is incomplete: ${JSON.stringify({ error: pwaInfo.error, state: pwaInfo.state, script: pwaInfo.script, controller: pwaInfo.controller, cacheName: pwaInfo.cacheName, paths: pwaInfo.paths })}`);

  await pwaContext.setOffline(true);
  await pwaPage.reload({ waitUntil: 'domcontentloaded' });
  await pwaPage.waitForFunction(() => Boolean(window.pocketRemixStudio?.midi), null, { timeout: 30000 });
  const offlineBoot = await pwaPage.evaluate(() => ({
    online: navigator.onLine,
    controlled: Boolean(navigator.serviceWorker?.controller),
    title: document.title,
    launchButton: document.getElementById('btnLaunch')?.textContent || ''
  }));
  check(offlineBoot.online === false && offlineBoot.controlled && offlineBoot.title === 'Pocket Remix Studio' &&
    offlineBoot.launchButton === 'Launch Studio',
    `Offline PWA boot failed: ${JSON.stringify(offlineBoot)}`);
  await pwaPage.click('#btnLaunch');
  await pwaPage.waitForFunction(() => {
    const api = window.pocketRemixStudio;
    return Boolean(api?.state?.launched && api?.engine?.loaded && api?.state?.currentTrack?.origin === 'demo');
  }, null, { timeout: 90000 });
  const offlineLaunch = await pwaPage.evaluate(() => {
    const api = window.pocketRemixStudio;
    return {
      launched: api.state.launched,
      loaded: api.engine.loaded,
      origin: api.state.currentTrack?.origin || '',
      title: api.state.currentTrack?.name || '',
      bpm: api.engine.bpm,
      duration: api.engine.duration,
      online: navigator.onLine,
      controlled: Boolean(navigator.serviceWorker?.controller)
    };
  });
  check(offlineLaunch.launched && offlineLaunch.loaded && offlineLaunch.origin === 'demo' &&
    /Neon Nights/.test(offlineLaunch.title || '') && offlineLaunch.bpm === 100 &&
    Math.abs(offlineLaunch.duration - 19.2) < 0.1 && offlineLaunch.online === false && offlineLaunch.controlled,
    `Offline demo launch failed: ${JSON.stringify(offlineLaunch)}`);
  if (pwaErrors.length) {
    throw new Error(`Page errors during PWA/offline checks:\n${pwaErrors.join('\n')}`);
  }
  await pwaContext.close();
  console.log('   PASS — manifest + icons metadata, active service worker app-shell cache, offline reload and demo launch without a network.');
  console.log('All end-to-end checks passed.');
} finally {
  await browser.close().catch(() => {});
  await new Promise((resolve) => server.close(resolve));
}
