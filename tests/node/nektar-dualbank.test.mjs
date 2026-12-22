import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOGICAL_BY_ID, CONTROL_GROUPS, isFxBankControl, normalizeProfiles, resolveMessage,
  messageToSource, defaultMidiProfiles
} from '../../js/midi-profiles.js';
import { MidiController } from '../../js/midi-engine.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'Nektar-LX25-Final.json');
const exported = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const studio = exported.profiles.find((p) => p.id === 'lx25-studio');

function withFakeStorage(seed, run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const data = { ...seed };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem(key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
      setItem(key, value) { data[key] = String(value); },
      removeItem(key) { delete data[key]; }
    }
  });
  try { return run(); }
  finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
}

test('exported Nektar LX25+ configuration keeps all 34 learned overrides and the keyboard zone', () => {
  assert.ok(studio, 'lx25-studio profile exists in the export');
  const overrides = studio.overrides || {};
  assert.equal(Object.keys(overrides).length, 34);
  for (let i = 1; i <= 8; i += 1) {
    assert.ok(overrides[`pad${i}`], `pad${i} preserved`);
    assert.ok(overrides[`knob${i}`], `knob${i} preserved`);
    assert.ok(overrides[`fxBankKnob${i}`], `fxBankKnob${i} preserved`);
    assert.ok(LOGICAL_BY_ID[`fxBankKnob${i}`], `fxBankKnob${i} is a logical control`);
    assert.equal(LOGICAL_BY_ID[`fxBankKnob${i}`].defaultAction, `fx.${['reverb','echo','delay','distortion','bassboost','flanger','bitcrusher','vinyl'][i - 1]}`);
  }
  assert.equal(overrides.fxBankFader, 'cc:20@16');
  assert.equal(overrides.fader1, 'cc:46@16');
  assert.equal(overrides.transportPlay, 'cc:106@16');
  assert.equal(overrides.pitchBend, 'bend@1');
  assert.equal(overrides.modWheel, 'cc:1@1');
  assert.deepEqual(studio.keyboardZone, { low: 60, high: 84 });
  assert.equal(studio.softTakeover, false);
  assert.ok(CONTROL_GROUPS.includes('FX bank (Mixer button)'));
  assert.equal(isFxBankControl('fxBankKnob1'), true);
  assert.equal(isFxBankControl('fxBankFader'), true);
  assert.equal(isFxBankControl('knob1'), false);
  assert.equal(isFxBankControl('fader1'), false);
});

test('saved Responsive profile list migrates to 2.8.0 and keeps the learned overrides', () => {
  withFakeStorage({ prs_midi_profiles_v1: JSON.stringify(exported.profiles) }, () => {
    const controller = new MidiController({});
    try {
      assert.equal(controller.profiles.length, 5, 'new lx25-clonehero profile is appended');
      assert.ok(controller.profiles.some((p) => p.id === 'lx25-clonehero'));
      const saved = controller.profiles.find((p) => p.id === 'lx25-studio');
      assert.equal(Object.keys(saved.overrides).length, 34);
      assert.equal(saved.overrides.fxBankKnob1, 'cc:12@16');
      assert.equal(saved.overrides.fxBankFader, 'cc:20@16');
      assert.deepEqual(saved.keyboardZone, { low: 60, high: 84 });
    } finally {
      controller.dispose();
    }
  });
});

test('every exported learned control resolves to its own logical control and action', () => {
  const profile = normalizeProfiles(exported.profiles).find((p) => p.id === 'lx25-studio');
  for (const logical of Object.keys(studio.overrides)) {
    const key = studio.overrides[logical];
    let message;
    if (key.startsWith('bend@')) {
      message = { type: 'pitchbend', channel: Number(key.split('@')[1]), value: 0.5 };
    } else {
      const [kind, rest] = key.split(':');
      const [first, channel] = rest.split('@');
      if (kind === 'cc') message = { type: 'cc', channel: Number(channel), cc: Number(first), value: 100 };
      else if (kind === 'note') message = { type: 'noteon', channel: Number(channel), note: Number(first), velocity: 100 };
      else throw new Error('unexpected source ' + key);
    }
    const resolved = resolveMessage(profile, message, null);
    assert.equal(resolved.logical, logical, `${key} maps only to ${logical}`);
    assert.equal(resolved.action, profile.logicalActions[logical], `${logical} keeps its action`);
  }
});

test('controller dispatches both Nektar banks, faders, pads, transport and wheels immediately', () => {
  const actions = [];
  const controller = new MidiController({
    onAction: (action, value, payload) => actions.push({ action, value, logical: payload.logical, phase: payload.phase })
  });
  try {
    assert.equal(controller.importConfig(exported), true);
    const send = (message) => controller._handleParsedMessage(message, 'test');
    const last = (logical) => actions.filter((a) => a.logical === logical).at(-1);

    send({ type: 'cc', channel: 16, cc: 56, value: 10 });
    assert.equal(last('knob1').action, 'stem.volume:vocals');
    assert.ok(last('knob1').value > 0.05 && last('knob1').value < 0.1);

    send({ type: 'cc', channel: 16, cc: 12, value: 90 });
    assert.equal(last('fxBankKnob1').action, 'fx.reverb');
    assert.ok(last('fxBankKnob1').value > 0.69 && last('fxBankKnob1').value < 0.73, 'first FX knob move responds immediately');
    assert.equal(controller.getSnapshot().lastKnobBank, 'Mixer / FX');

    send({ type: 'cc', channel: 16, cc: 13, value: 64 });
    assert.equal(last('fxBankKnob3').action, 'fx.delay');
    send({ type: 'cc', channel: 16, cc: 20, value: 127 });
    assert.equal(last('fxBankFader').action, 'master.volume');
    assert.equal(last('fxBankFader').value, 1);

    send({ type: 'cc', channel: 16, cc: 56, value: 80 });
    assert.equal(last('knob1').action, 'stem.volume:vocals');
    assert.ok(last('knob1').value > 0.61 && last('knob1').value < 0.65, 'Inst knob responds immediately after bank switch');
    assert.equal(controller.getSnapshot().lastKnobBank, 'Inst / original');

    send({ type: 'cc', channel: 16, cc: 46, value: 100 });
    assert.equal(last('fader1').action, 'master.volume');
    send({ type: 'cc', channel: 16, cc: 106, value: 127 });
    assert.equal(last('transportPlay').action, 'transport.togglePlay');
    send({ type: 'cc', channel: 16, cc: 102, value: 127 });
    assert.equal(last('transportLoop').action, 'transport.toggleLoop');
    send({ type: 'cc', channel: 1, cc: 1, value: 64 });
    assert.equal(last('modWheel').action, 'fx.modulation');
    send({ type: 'pitchbend', channel: 1, value: 0.5 });
    assert.equal(last('pitchBend').action, 'pitch.bend');

    actions.length = 0;
    send({ type: 'noteon', channel: 1, note: 52, velocity: 100 });
    assert.equal(actions.length, 1);
    assert.equal(actions[0].action, 'stem.toggleMute:vocals');
    assert.equal(actions[0].logical, 'pad1');

    actions.length = 0;
    send({ type: 'noteon', channel: 1, note: 60, velocity: 100 });
    assert.equal(actions.length, 1);
    assert.equal(actions[0].action, 'synth.play', 'note 60 in zone 60-84 is a keyboard note, not a pad');
    send({ type: 'noteon', channel: 1, note: 84, velocity: 100 });
    assert.equal(actions.length, 2);
    send({ type: 'noteon', channel: 1, note: 59, velocity: 100 });
    send({ type: 'noteon', channel: 1, note: 85, velocity: 100 });
    assert.equal(actions.length, 2, 'notes outside the keyboard zone do not trigger synth or pads');
  } finally {
    controller.dispose();
  }
});

test('2.8.0 default LX25 profiles still include the original four plus the Clone Hero profile', () => {
  const profiles = defaultMidiProfiles();
  assert.deepEqual(profiles.map((p) => p.id), ['lx25-studio', 'lx25-live', 'lx25-sampler', 'lx25-clonehero', 'universal']);
  assert.equal(profiles.find((p) => p.id === 'lx25-studio').softTakeover, false);
});
