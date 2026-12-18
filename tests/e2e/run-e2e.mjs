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

  console.log('1/4 Browser DSP tests…');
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

  console.log('2/4 Launch studio + MIDI simulation + undo/redo…');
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

  console.log('3/4 MIDI view DOM + rendering…');
  await page.click('.tab-btn[data-view="midi"]');
  await page.waitForSelector('#view-midi.active');
  const midiDom = await page.evaluate(() => ({
    pads: document.querySelectorAll('#midiVirtualPads .midi-pad').length,
    keys: document.querySelectorAll('#midiVirtualKeys .midi-key').length,
    knobs: document.querySelectorAll('#midiVirtualKnobs input[data-midi-knob]').length,
    transport: document.querySelectorAll('#midiVirtualTransport .midi-transport-btn').length,
    mappings: document.querySelectorAll('#midiMappings .midi-map-row').length,
    learnButtons: document.querySelectorAll('#midiMappings [data-midi-learn]').length,
    profileOptions: document.querySelectorAll('#midiProfileSelect option').length
  }));
  check(midiDom.pads === 8, `Expected 8 virtual pads, got ${midiDom.pads}`);
  check(midiDom.keys === 25, `Expected 25 virtual keys, got ${midiDom.keys}`);
  check(midiDom.knobs === 8, `Expected 8 virtual knobs, got ${midiDom.knobs}`);
  check(midiDom.transport === 6, `Expected 6 transport buttons, got ${midiDom.transport}`);
  check(midiDom.mappings === 29, `Expected 29 mapping rows, got ${midiDom.mappings}`);
  check(midiDom.learnButtons === 29, `Expected 29 Learn buttons, got ${midiDom.learnButtons}`);
  check(midiDom.profileOptions === 4, `Expected 4 built-in profiles, got ${midiDom.profileOptions}`);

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

  // Portable project round-trip: export, mutate mix + MIDI config, import and verify.
  const projectResult = await page.evaluate(async () => {
    const api = window.pocketRemixStudio;
    api.state.stems.vocals.fader = 0.31;
    api.state.stems.bass.fader = 0.47;
    api.state.eq.low = 3.5;
    api.state.quantize = 0.25;
    const project = api.buildProjectFile();
    const original = {
      vocal: api.state.stems.vocals.fader,
      bass: api.state.stems.bass.fader,
      eqLow: api.state.eq.low,
      quantize: api.state.quantize,
      pad8: api.midi.activeProfile().logicalActions.pad8,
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
    await api.applyImportedProject(JSON.parse(JSON.stringify(project)));
    return {
      original,
      restored: {
        vocal: api.state.stems.vocals.fader,
        bass: api.state.stems.bass.fader,
        eqLow: api.state.eq.low,
        quantize: api.state.quantize,
        pad8: api.midi.activeProfile().logicalActions.pad8
      }
    };
  });
  check(projectResult.original.format === 'prs-project', 'Project format marker is missing');
  check(projectResult.original.version === 2, 'Project version is not 2');
  check(projectResult.original.hasMidi, 'Project file is missing MIDI profiles/settings');
  check(projectResult.original.hasTrack, 'Project file is missing the demo track reference');
  check(projectResult.original.hasAudio === false, 'Project file unexpectedly embeds an audio field');
  check(Math.abs(projectResult.restored.vocal - 0.31) < 1e-9, `Project import did not restore vocal fader: ${projectResult.restored.vocal}`);
  check(Math.abs(projectResult.restored.bass - 0.47) < 1e-9, `Project import did not restore bass fader: ${projectResult.restored.bass}`);
  check(Math.abs(projectResult.restored.eqLow - 3.5) < 1e-9, `Project import did not restore EQ: ${projectResult.restored.eqLow}`);
  check(Math.abs(projectResult.restored.quantize - 0.25) < 1e-9, `Project import did not restore quantize: ${projectResult.restored.quantize}`);
  check(projectResult.restored.pad8 === 'loop.toggle:16', `Project import did not restore the MIDI profile mapping: ${projectResult.restored.pad8}`);

  // Persistence across reload: localStorage restores the edited MIDI profile/action.
  pageErrors.length = 0;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.pocketRemixStudio?.midi), null, { timeout: 30000 });
  const persisted = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    const saved = JSON.parse(localStorage.getItem('prs_midi_profiles_v1') || '[]');
    const profile = saved.find((p) => p.id === api.midi.activeProfileId());
    return {
      action: api.midi.activeProfile().logicalActions.pad8,
      savedAction: profile?.logicalActions?.pad8 || '',
      activeProfileId: api.midi.activeProfileId()
    };
  });
  check(persisted.action === 'loop.toggle:16', `Pad 8 action was not restored after reload: ${persisted.action}`);
  check(persisted.savedAction === 'loop.toggle:16', `Saved MIDI profile did not contain Pad 8 action: ${persisted.savedAction}`);
  check(persisted.activeProfileId === 'lx25-studio', `Active profile was not restored after reload: ${persisted.activeProfileId}`);

  if (pageErrors.length) {
    throw new Error(`Page errors during the desktop web-app checks:\n${pageErrors.join('\n')}`);
  }
  console.log('   PASS — launch, demo, MIDI routing, undo/redo, virtual surface, mapping editor, Learn, sampler, panic, project round-trip and reload persistence.');

  console.log('4/4 Mock Web MIDI input: LX25+ detection, note events, disconnect panic, reconnect, CC 120…');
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
    window.__fakeMidiInput = input;
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () => ({
        inputs,
        outputs: new Map(),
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
  if (midiErrors.length) {
    throw new Error(`Page errors during mock Web MIDI checks:\n${midiErrors.join('\n')}`);
  }
  await midiContext.close();
  console.log('   PASS — mock Impact LX25+ detection, hardware-path pad/note routing, disconnect panic, reconnect and CC 120.');
  console.log('All end-to-end checks passed.');
} finally {
  await browser.close().catch(() => {});
  await new Promise((resolve) => server.close(resolve));
}
