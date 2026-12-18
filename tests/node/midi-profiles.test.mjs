import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIDI_PROFILE_FORMAT,
  DEFAULT_KEYBOARD_ZONE,
  MIDI_ACTIONS,
  LOGICAL_CONTROLS,
  TRANSPORT_CC,
  defaultLogicalActions,
  defaultMidiProfiles,
  defaultMidiSettings,
  normalizeProfiles,
  normalizeMidiSettings,
  normalizeKeyboardZone,
  detectControllerPreset,
  resolveMessage,
  learnAssignment,
  clearAssignment,
  displaySourceForLogical,
  sourceForLogical,
  sourceForVirtualControl,
  messageToSource,
  parseSourceKey,
  formatSourceKey,
  StuckNoteGuard,
  ENCODER_MODES,
  ENCODER_MODE_IDS,
  encoderModeLabel,
  decodeRelativeDelta,
  isRelativeEncoderMode,
  ContinuousCcProcessor
} from '../../js/midi-profiles.js';

const studioProfile = () => defaultMidiProfiles()[0];
const cc = (number, value = 64, channel = 1) => ({ type: 'cc', channel, cc: number, value });
const noteOn = (note, velocity = 100, channel = 1) => ({ type: 'noteon', channel, note, velocity });
const noteOff = (note, channel = 1) => ({ type: 'noteoff', channel, note, velocity: 0 });
const bend = (value = 0, channel = 1) => ({ type: 'pitchbend', channel, value });

test('default profiles, logical actions and settings are internally consistent', () => {
  const profiles = defaultMidiProfiles();
  assert.equal(profiles.length, 4);
  assert.deepEqual(profiles.map((p) => p.id), ['lx25-studio', 'lx25-live', 'lx25-sampler', 'universal']);
  for (const p of profiles) {
    for (const c of LOGICAL_CONTROLS) {
      const action = p.logicalActions[c.id];
      assert.ok(MIDI_ACTIONS[action], `${p.id} ${c.id} action ${action} is not defined`);
    }
  }
  for (const c of LOGICAL_CONTROLS) {
    assert.ok(MIDI_ACTIONS[c.defaultAction], `default action for ${c.id} is missing`);
  }
  const live = profiles.find((p) => p.id === 'lx25-live');
  assert.equal(live.logicalActions.pad1, 'loop.toggle:0.25');
  assert.equal(live.logicalActions.pad5, 'stem.toggleMute:vocals');
  assert.equal(live.logicalActions.footswitch, 'reverse.toggle');
  const sampler = profiles.find((p) => p.id === 'lx25-sampler');
  assert.equal(sampler.logicalActions.pad1, 'sample.trigger:0');
  assert.equal(sampler.logicalActions.footswitch, 'sample.capture');
  const settings = defaultMidiSettings();
  assert.equal(settings.version, MIDI_PROFILE_FORMAT);
  assert.equal(settings.activeProfileId, 'lx25-studio');
  assert.equal(settings.channel, 'omni');
  for (const p of profiles) {
    assert.equal(p.encoderMode, 'absolute');
    assert.equal(p.softTakeover, false);
  }
  assert.deepEqual([...ENCODER_MODE_IDS], ['absolute', 'relative-offset', 'relative-twos', 'relative-sign']);
  assert.equal(ENCODER_MODES.length, 4);
  assert.equal(encoderModeLabel('relative-offset'), ENCODER_MODES[1].label);
  assert.equal(encoderModeLabel('nope'), ENCODER_MODES[0].label);
});

test('normalization clamps zones, rejects bad sources/actions and keeps defaults', () => {
  const out = normalizeProfiles([{
    id: 'custom', name: ' Custom profile ', kind: 'universal',
    controllerPreset: 'weird',
    keyboardZone: { low: 300, high: 1 },
    logicalActions: { pad1: 'not.an.action', pad2: 'sample.trigger:1' },
    overrides: { pad1: 'bogus', pad2: 'cc:20@1', pad3: 'note:36@*' },
    encoderMode: 'bogus-mode',
    softTakeover: 1
  }]);
  assert.equal(out.length, 1);
  const p = out[0];
  assert.equal(p.name, 'Custom profile');
  assert.equal(p.kind, 'universal');
  assert.equal(p.controllerPreset, '1');
  assert.equal(p.encoderMode, 'absolute');
  assert.equal(p.softTakeover, true);
  assert.deepEqual(p.keyboardZone, { low: 103, high: 127 });
  assert.equal(p.logicalActions.pad1, defaultLogicalActions().pad1);
  assert.equal(p.logicalActions.pad2, 'sample.trigger:1');
  assert.equal(p.overrides.pad1, undefined);
  assert.equal(p.overrides.pad2, 'cc:20@1');
  assert.equal(p.overrides.pad3, 'note:36@*');
  assert.deepEqual(normalizeKeyboardZone({ low: -50 }), { low: 0, high: 24 });
  assert.deepEqual(normalizeKeyboardZone(null), { ...DEFAULT_KEYBOARD_ZONE });
  assert.equal(normalizeProfiles([]).length, 4);
  assert.equal(normalizeProfiles(null).length, 4);
  assert.equal(normalizeMidiSettings({ channel: 16 }).channel, 16);
  assert.equal(normalizeMidiSettings({ channel: '99' }).channel, 'omni');
  assert.equal(normalizeMidiSettings({ channel: 0 }).channel, 'omni');
  assert.equal(normalizeMidiSettings({ activeProfileId: 'x' }).activeProfileId, 'x');
  const relative = normalizeProfiles([{ encoderMode: 'relative-twos', softTakeover: true }])[0];
  assert.equal(relative.encoderMode, 'relative-twos');
  assert.equal(relative.softTakeover, true);
  for (const mode of ENCODER_MODE_IDS) {
    assert.equal(normalizeProfiles([{ encoderMode: mode }])[0].encoderMode, mode);
  }
});

test('LX25+ hardware Preset 1/4/5 auto-detection handles ambiguous CC 84 and fader CCs', () => {
  const p = studioProfile();
  for (const n of [89, 90, 96, 97, 116, 117, 118, 119]) {
    assert.equal(detectControllerPreset(p, cc(n), null), '4', `CC ${n} should detect Preset 4`);
  }
  for (const n of [80, 81, 82, 83, 85, 86, 87]) {
    assert.equal(detectControllerPreset(p, cc(n), null), '5', `CC ${n} should detect Preset 5`);
  }
  for (const n of [74, 71, 5, 78, 76, 77, 10]) {
    assert.equal(detectControllerPreset(p, cc(n), null), '1', `CC ${n} should detect Preset 1`);
  }
  assert.equal(detectControllerPreset(p, cc(84), null), null);
  assert.equal(detectControllerPreset(p, cc(84), '1'), '1');
  assert.equal(detectControllerPreset(p, cc(84), '5'), '5');
  assert.equal(detectControllerPreset(p, cc(3), null), '4');
  assert.equal(detectControllerPreset(p, cc(3), '5'), '5');
  assert.equal(detectControllerPreset(p, cc(7), null), '1');
  assert.equal(detectControllerPreset(p, cc(7), '4'), '4');
  assert.equal(detectControllerPreset(p, cc(7), '5'), '5');
  assert.equal(detectControllerPreset(p, cc(55), '4'), '4');
  assert.equal(detectControllerPreset({ ...p, kind: 'universal' }, cc(89), null), null);
  assert.equal(detectControllerPreset({ ...p, controllerPreset: '1' }, cc(89), null), null);
});

test('default LX25+ pads, knobs, fader and keyboard zone resolve to the requested actions', () => {
  const p = studioProfile();
  const padActions = [
    'stem.toggleMute:vocals', 'stem.toggleMute:drums', 'stem.toggleMute:bass', 'stem.toggleMute:other',
    'sample.trigger:0', 'sample.trigger:1', 'loop.toggle:4', 'loop.toggle:8'
  ];
  for (let i = 1; i <= 8; i++) {
    const r = resolveMessage(p, noteOn(35 + i), null);
    assert.equal(r.logical, `pad${i}`);
    assert.equal(r.via, 'pad');
    assert.equal(r.action, padActions[i - 1]);
  }

  const presetExpectations = {
    '1': { ccs: [74, 71, 5, 84, 78, 76, 77, 10], fader: 7 },
    '4': { ccs: [89, 90, 96, 97, 116, 117, 118, 119], fader: 3 },
    '5': { ccs: [80, 81, 82, 83, 84, 85, 86, 87], fader: 3 }
  };
  const knobActions = [
    'stem.volume:vocals', 'stem.volume:drums', 'stem.volume:bass', 'stem.volume:other',
    'fx.lowpass', 'fx.highpass', 'fx.intensity', 'loop.length'
  ];
  for (const [preset, expected] of Object.entries(presetExpectations)) {
    for (let i = 0; i < 8; i++) {
      const r = resolveMessage(p, cc(expected.ccs[i]), preset);
      assert.equal(r.logical, `knob${i + 1}`, `Preset ${preset} CC ${expected.ccs[i]}`);
      assert.equal(r.action, knobActions[i]);
      assert.equal(r.via, 'lx25-knob');
    }
    const fader = resolveMessage(p, cc(expected.fader), preset);
    assert.equal(fader.logical, 'fader1');
    assert.equal(fader.action, 'master.volume');
    assert.equal(fader.via, 'lx25-fader');
  }

  assert.equal(resolveMessage(p, cc(74), null).logical, null, 'auto mode should wait for preset detection');
  assert.equal(resolveMessage(p, noteOn(48), null).logical, 'keyboard');
  assert.equal(resolveMessage(p, noteOn(60), null).action, 'synth.play');
  assert.equal(resolveMessage(p, noteOn(72), null).logical, 'keyboard');
  assert.equal(resolveMessage(p, noteOn(47), null).logical, null, 'note 47 is between pad and keyboard zones');
  assert.equal(resolveMessage(p, noteOn(73), null).logical, null, 'note 73 is above the default zone');
  assert.equal(resolveMessage(p, noteOn(35), null).logical, null, 'note 35 is below Pad Map 1');
  assert.equal(resolveMessage(p, noteOn(44), null).logical, null);
});

test('transport, wheels, footswitch and universal MIDI routing', () => {
  const p = studioProfile();
  const transportExpectations = {
    102: ['transportLoop', 'transport.toggleLoop'],
    103: ['transportRewind', 'transport.seekBack'],
    104: ['transportForward', 'transport.seekForward'],
    105: ['transportStop', 'transport.stop'],
    106: ['transportPlay', 'transport.togglePlay'],
    107: ['transportRecord', 'transport.toggleRecord']
  };
  for (const [number, [logical, action]] of Object.entries(transportExpectations)) {
    const r = resolveMessage(p, cc(Number(number), 127, 16), null);
    assert.equal(r.logical, logical);
    assert.equal(r.action, action);
    assert.equal(r.via, 'transport');
  }
  assert.equal(Object.keys(TRANSPORT_CC).length, 6);
  const pb = resolveMessage(p, bend(-0.25), null);
  assert.equal(pb.logical, 'pitchBend');
  assert.equal(pb.action, 'pitch.bend');
  assert.equal(pb.value, -0.25);
  const mod = resolveMessage(p, cc(1, 80), null);
  assert.equal(mod.logical, 'modWheel');
  assert.equal(mod.action, 'fx.modulation');
  const foot = resolveMessage(p, cc(64, 127), null);
  assert.equal(foot.logical, 'footswitch');
  assert.equal(foot.action, 'transport.togglePlay');
  const release = resolveMessage(p, noteOff(60), null);
  assert.equal(release.type, 'noteoff');
  assert.equal(release.logical, 'keyboard');
  assert.equal(release.action, 'synth.play');

  const universal = defaultMidiProfiles().find((q) => q.kind === 'universal');
  assert.equal(resolveMessage(universal, noteOn(36), null).logical, 'pad1');
  assert.equal(resolveMessage(universal, noteOn(60), null).logical, 'keyboard');
  assert.equal(resolveMessage(universal, cc(74), null).logical, null, 'universal knobs are Learn-only');
});

test('MIDI Learn overrides win, remove conflicts and set the keyboard zone', () => {
  const p = studioProfile();
  let result = learnAssignment(p, 'knob5', cc(20, 100));
  assert.equal(result.ok, true);
  assert.equal(result.profile.overrides.knob5, 'cc:20@1');
  let r = resolveMessage(result.profile, cc(20), null);
  assert.equal(r.logical, 'knob5');
  assert.equal(r.action, 'fx.lowpass');
  assert.equal(r.via, 'override');
  // The learned source uses an exact channel, so a message on another channel
  // must not match the override.
  assert.notEqual(resolveMessage(result.profile, cc(20, 64, 2), null).via, 'override');

  const conflict = learnAssignment(result.profile, 'pad1', cc(20));
  assert.equal(conflict.ok, true);
  assert.equal(conflict.profile.overrides.pad1, 'cc:20@1');
  assert.equal(conflict.profile.overrides.knob5, undefined, 'conflicting learned source is moved, not duplicated');
  r = resolveMessage(conflict.profile, cc(20), null);
  assert.equal(r.logical, 'pad1');
  assert.equal(r.action, 'stem.toggleMute:vocals');

  const kb = learnAssignment(p, 'keyboard', noteOn(55));
  assert.equal(kb.ok, true);
  assert.deepEqual(kb.profile.keyboardZone, { low: 55, high: 79 });
  assert.equal(resolveMessage(kb.profile, noteOn(55), null).logical, 'keyboard');
  assert.equal(resolveMessage(kb.profile, noteOn(54), null).logical, null);
  assert.equal(resolveMessage(kb.profile, noteOn(79), null).logical, 'keyboard');
  assert.equal(resolveMessage(kb.profile, noteOn(80), null).logical, null);
  assert.equal(learnAssignment(p, 'keyboard', cc(20)).ok, false);

  const bendLearn = learnAssignment(p, 'pad2', bend(0.25, 4));
  assert.equal(bendLearn.ok, true);
  assert.equal(bendLearn.profile.overrides.pad2, 'bend@4');
  r = resolveMessage(bendLearn.profile, bend(0.25, 4), null);
  assert.equal(r.via, 'override');
  assert.equal(r.logical, 'pad2');
  assert.notEqual(resolveMessage(bendLearn.profile, bend(0.25, 5), null).via, 'override');

  assert.equal(learnAssignment(p, 'nope', cc(1)).ok, false);
  assert.equal(learnAssignment(p, 'pad1', { type: 'aftertouch', channel: 1 }).ok, false);

  const cleared = clearAssignment(result.profile, 'knob5');
  assert.equal(cleared.overrides.knob5, undefined);
  const clearedZone = clearAssignment(kb.profile, 'keyboard');
  assert.deepEqual(clearedZone.keyboardZone, { ...DEFAULT_KEYBOARD_ZONE });
});

test('source display and virtual control sources', () => {
  const p = studioProfile();
  assert.equal(displaySourceForLogical(p, 'knob1', '4'), 'CC 89 · Preset 4');
  assert.equal(displaySourceForLogical(p, 'fader1', '1'), 'CC 7 · Preset 1');
  assert.equal(displaySourceForLogical(p, 'pad1', null), 'Note 36 · any channel');
  assert.equal(displaySourceForLogical(p, 'pitchBend', null), 'Pitch Bend · any channel');
  assert.equal(displaySourceForLogical(p, 'modWheel', null), 'CC 1 · any channel');
  assert.equal(displaySourceForLogical(p, 'footswitch', null), 'CC 64 · any channel');
  assert.equal(displaySourceForLogical(p, 'keyboard', null), 'Notes 48–72');
  assert.equal(displaySourceForLogical(p, 'knob1', null), 'Auto-detect LX25+ preset…');
  assert.equal(sourceForLogical(p, 'knob2', '1', 3), 'cc:71@3');
  assert.equal(sourceForVirtualControl(p, 'knob1', null), 'cc:89@*');
  assert.equal(sourceForVirtualControl(p, 'fader1', null), 'cc:3@*');
  assert.equal(sourceForVirtualControl(p, 'pad1', null), 'note:36@*');

  assert.equal(formatSourceKey('cc:89@1'), 'CC 89 · ch 1');
  assert.equal(formatSourceKey('note:36@*'), 'Note 36 · any channel');
  assert.equal(formatSourceKey('bend@*'), 'Pitch Bend · any channel');
  assert.equal(formatSourceKey('program:5@10'), 'Program 5 · ch 10');
  assert.equal(formatSourceKey('pressure@2'), 'Channel Pressure · ch 2');
  assert.equal(formatSourceKey('garbage'), 'Not mapped');
  assert.deepEqual(parseSourceKey('cc:74@*'), { type: 'cc', number: 74, channel: '*' });
  assert.equal(messageToSource({ type: 'noteon', channel: 1, note: 60, velocity: 0 }).type, 'noteoff');
  assert.equal(messageToSource({ type: 'cc', channel: 1, cc: 200, value: 1 }), null);
  // Normalized value01 is used by continuous MIDI actions and sampler velocity.
  const ccSrc = messageToSource({ type: 'cc', channel: 1, cc: 74, value: 64 });
  assert.equal(ccSrc.value01, 64 / 127);
  assert.equal(messageToSource({ type: 'cc', channel: 1, cc: 74, value: 127 }).value01, 1);
  assert.equal(messageToSource({ type: 'cc', channel: 1, cc: 74, value: -5 }).value01, 0);
  const noteSrc = messageToSource({ type: 'noteon', channel: 1, note: 60, velocity: 64 });
  assert.equal(noteSrc.value01, 64 / 127);
  assert.equal(noteSrc.value, 64 / 127);
});

test('StuckNoteGuard expires, steals the oldest note and panics cleanly', () => {  const guard = new StuckNoteGuard({ timeoutMs: 1000, maxActive: 2 });
  let stolen = guard.noteOn(60, 1, 0, { action: 'synth.play' });
  assert.equal(stolen.length, 0);
  assert.equal(guard.size, 1);
  guard.noteOn(61, 1, 10);
  assert.equal(guard.size, 2);
  stolen = guard.noteOn(62, 1, 20);
  assert.equal(stolen.length, 1);
  assert.equal(stolen[0].note, 60);
  assert.equal(guard.size, 2);
  assert.equal(guard.noteOff(61, 1), true);
  assert.equal(guard.noteOff(61, 1), false);
  assert.equal(guard.size, 1);
  assert.equal(guard.expired(500).length, 0);
  const expired = guard.expired(2000);
  assert.equal(expired.length, 1);
  assert.equal(expired[0].note, 62);
  assert.equal(guard.size, 0);
  guard.noteOn(64, 1, 2100);
  guard.noteOn(65, 2, 2200);
  const all = guard.panic();
  assert.equal(all.length, 2);
  assert.equal(guard.size, 0);
  assert.equal(guard.expired(9999).length, 0);
});



test('relative encoder modes decode signed deltas unambiguously', () => {
  assert.equal(decodeRelativeDelta('absolute', 65), null);
  assert.equal(decodeRelativeDelta('unknown', 65), null);
  assert.equal(isRelativeEncoderMode('absolute'), false);
  for (const mode of ['relative-offset', 'relative-twos', 'relative-sign']) {
    assert.equal(isRelativeEncoderMode(mode), true);
  }

  // Centre-64 offset (0x40 = 0, 0x41 = +1, 0x3F = -1).
  assert.equal(decodeRelativeDelta('relative-offset', 64), 0);
  assert.equal(decodeRelativeDelta('relative-offset', 65), 1);
  assert.equal(decodeRelativeDelta('relative-offset', 63), -1);
  assert.equal(decodeRelativeDelta('relative-offset', 127), 63);
  assert.equal(decodeRelativeDelta('relative-offset', 0), -64);
  assert.equal(decodeRelativeDelta('relative-offset', 999), 63);
  assert.equal(decodeRelativeDelta('relative-offset', -5), -64);

  // Two's complement for 1..63 positive, 65..127 negative, 64/0 = 0.
  assert.equal(decodeRelativeDelta('relative-twos', 1), 1);
  assert.equal(decodeRelativeDelta('relative-twos', 63), 63);
  assert.equal(decodeRelativeDelta('relative-twos', 64), 0);
  assert.equal(decodeRelativeDelta('relative-twos', 0), 0);
  assert.equal(decodeRelativeDelta('relative-twos', 65), -63);
  assert.equal(decodeRelativeDelta('relative-twos', 127), -1);

  // Sign bit: 65 = -1 and 127 = -63; positive half matches 1..63.
  assert.equal(decodeRelativeDelta('relative-sign', 1), 1);
  assert.equal(decodeRelativeDelta('relative-sign', 63), 63);
  assert.equal(decodeRelativeDelta('relative-sign', 64), 0);
  assert.equal(decodeRelativeDelta('relative-sign', 0), 0);
  assert.equal(decodeRelativeDelta('relative-sign', 65), -1);
  assert.equal(decodeRelativeDelta('relative-sign', 127), -63);
});

test('ContinuousCcProcessor: relative accumulation seeds from the current action value without jumping', () => {
  const values = new Map([['stem.volume:vocals', 0.5]]);
  const proc = new ContinuousCcProcessor({ getCurrentValue: (action) => values.get(action) ?? null });
  const step = (rawValue, extra = {}) => proc.process({
    profileId: 'p1', logical: 'knob1', action: 'stem.volume:vocals',
    rawValue, encoderMode: 'relative-offset', relative: true, ...extra
  });

  let r = step(65);
  assert.equal(r.relative, true);
  assert.equal(r.seeded, true);
  assert.equal(r.delta, 1);
  assert.equal(r.dispatch, true);
  assert.equal(r.phase, 'up');
  assert.equal(r.value01, 65 / 127, 'seed was round(0.5 * 127) = 64, then +1');

  r = step(63);
  assert.equal(r.delta, -1);
  assert.equal(r.dispatch, true);
  assert.equal(r.phase, 'down');
  assert.equal(r.value01, 64 / 127);

  r = step(64);
  assert.equal(r.delta, 0);
  assert.equal(r.dispatch, false);
  assert.equal(r.phase, 'idle');
  assert.equal(r.value01, 64 / 127);

  // Unknown current value falls back to the centre seed (64).
  const proc2 = new ContinuousCcProcessor();
  r = proc2.process({
    profileId: 'p', logical: 'knob2', action: 'mystery', rawValue: 1,
    encoderMode: 'relative-twos', relative: true
  });
  assert.equal(r.seeded, true);
  assert.equal(r.delta, 1);
  assert.equal(r.value01, 65 / 127);

  // Clamping at the top returns no dispatch/limit until the encoder turns back.
  const proc3 = new ContinuousCcProcessor({ getCurrentValue: () => 1 });
  r = proc3.process({
    profileId: 'p', logical: 'knob1', action: 'stem.volume:vocals', rawValue: 65,
    encoderMode: 'relative-offset', relative: true
  });
  assert.equal(r.delta, 1);
  assert.equal(r.value01, 1);
  assert.equal(r.dispatch, false);
  assert.equal(r.phase, 'limit');
  r = proc3.process({
    profileId: 'p', logical: 'knob1', action: 'stem.volume:vocals', rawValue: 63,
    encoderMode: 'relative-offset', relative: true
  });
  assert.equal(r.value01, 126 / 127);
  assert.equal(r.dispatch, true);
  assert.equal(r.phase, 'down');

  // Different profiles keep independent accumulators and seeds.
  const proc4 = new ContinuousCcProcessor({ getCurrentValue: () => 0.5 });
  proc4.process({
    profileId: 'a', logical: 'knob1', action: 'act', rawValue: 65,
    encoderMode: 'relative-offset', relative: true
  });
  r = proc4.process({
    profileId: 'b', logical: 'knob1', action: 'act', rawValue: 65,
    encoderMode: 'relative-offset', relative: true
  });
  assert.equal(r.seeded, true);
  assert.equal(r.value01, 65 / 127);
  proc4.forgetLogical('knob1');
  r = proc4.process({
    profileId: 'a', logical: 'knob1', action: 'act', rawValue: 65,
    encoderMode: 'relative-offset', relative: true
  });
  assert.equal(r.seeded, true);
  proc4.clearProfile('a');
  r = proc4.process({
    profileId: 'a', logical: 'knob1', action: 'act', rawValue: 65,
    encoderMode: 'relative-offset', relative: true
  });
  assert.equal(r.seeded, true);

  // A new action on the same logical control seeds from that action's value.
  let current = 0.5;
  const proc5 = new ContinuousCcProcessor({ getCurrentValue: () => current });
  proc5.process({
    profileId: 'p', logical: 'knob1', action: 'stem.volume:vocals', rawValue: 65,
    encoderMode: 'relative-offset', relative: true
  });
  current = 0.25;
  r = proc5.process({
    profileId: 'p', logical: 'knob1', action: 'stem.volume:drums', rawValue: 65,
    encoderMode: 'relative-offset', relative: true
  });
  assert.equal(r.seeded, true);
  assert.equal(r.value01, 33 / 127, '0.25 * 127 = 31.75 -> 32, then +1');

  // Callback failures fall back to the centre seed instead of throwing.
  const proc6 = new ContinuousCcProcessor({ getCurrentValue: () => { throw new Error('boom'); } });
  r = proc6.process({
    profileId: 'p', logical: 'knob1', action: 'x', rawValue: 65,
    encoderMode: 'relative-offset', relative: true
  });
  assert.equal(r.value01, 65 / 127);
});

test('ContinuousCcProcessor: soft takeover waits for pickup, applies no jump, then moves normally', () => {
  const target = { value: 0.82 }; // round(0.82 * 127) = 104
  const proc = new ContinuousCcProcessor({ getCurrentValue: (action) => (action === 'stem.volume:vocals' ? target.value : null) });
  const opts = {
    profileId: 'p', logical: 'knob1', action: 'stem.volume:vocals',
    encoderMode: 'absolute', relative: false, softTakeover: true
  };

  let r = proc.process({ ...opts, rawValue: 100 });
  assert.equal(r.dispatch, false);
  assert.equal(r.phase, 'waiting');
  assert.equal(r.engaged, false);
  assert.equal(r.targetRaw, 104);
  assert.equal(r.value01, 0.82);

  r = proc.process({ ...opts, rawValue: 103 });
  assert.equal(r.phase, 'waiting');
  assert.equal(r.dispatch, false);

  r = proc.process({ ...opts, rawValue: 110 });
  assert.equal(r.phase, 'pickup');
  assert.equal(r.pickup, true);
  assert.equal(r.engaged, true);
  assert.equal(r.dispatch, false, 'crossing the target picks up without applying a jump');
  assert.equal(r.value01, 0.82);

  r = proc.process({ ...opts, rawValue: 111 });
  assert.equal(r.phase, 'move');
  assert.equal(r.dispatch, true);
  assert.equal(r.takenOver, true);
  assert.equal(r.value01, 111 / 127);

  // Starting exactly on the target value engages immediately with no dispatch.
  const proc2 = new ContinuousCcProcessor({ getCurrentValue: () => 0.5 }); // 63.5 -> targetRaw 64
  r = proc2.process({ ...opts, rawValue: 64 });
  assert.equal(r.phase, 'pickup');
  assert.equal(r.dispatch, false);
  assert.equal(r.engaged, true);
  assert.equal(r.value01, 0.5);
  r = proc2.process({ ...opts, rawValue: 65 });
  assert.equal(r.dispatch, true);
  assert.equal(r.value01, 65 / 127);

  // Downward crossing from above the target.
  const proc3 = new ContinuousCcProcessor({ getCurrentValue: () => 0.25 }); // 31.75 -> targetRaw 32
  r = proc3.process({ ...opts, rawValue: 50 });
  assert.equal(r.phase, 'waiting');
  r = proc3.process({ ...opts, rawValue: 31 });
  assert.equal(r.phase, 'pickup');
  assert.equal(r.dispatch, false);
  assert.equal(r.value01, 0.25);
  r = proc3.process({ ...opts, rawValue: 30 });
  assert.equal(r.dispatch, true);
  assert.equal(r.value01, 30 / 127);

  // Target at the bottom edge: pickup only when the control reaches 0.
  const proc4 = new ContinuousCcProcessor({ getCurrentValue: () => 0 });
  r = proc4.process({ ...opts, rawValue: 10 });
  assert.equal(r.phase, 'waiting');
  r = proc4.process({ ...opts, rawValue: 0 });
  assert.equal(r.phase, 'pickup');
  assert.equal(r.dispatch, false);
  r = proc4.process({ ...opts, rawValue: 1 });
  assert.equal(r.dispatch, true);
  assert.equal(r.value01, 1 / 127);

  // Faders share the same gate when addressed through the fader logical control.
  const faderProc = new ContinuousCcProcessor({ getCurrentValue: (action) => (action === 'master.volume' ? 0.85 : null) });
  const faderOpts = { ...opts, logical: 'fader1', action: 'master.volume' };
  r = faderProc.process({ ...faderOpts, rawValue: 20 });
  assert.equal(r.phase, 'waiting');
  assert.equal(r.targetRaw, Math.round(0.85 * 127));
  r = faderProc.process({ ...faderOpts, rawValue: 110 });
  assert.equal(r.phase, 'pickup');
  assert.equal(r.dispatch, false);
  r = faderProc.process({ ...faderOpts, rawValue: 112 });
  assert.equal(r.dispatch, true);
  assert.equal(r.value01, 112 / 127);

  // Unknown target values bypass the gate rather than blocking the control.
  const proc5 = new ContinuousCcProcessor();
  r = proc5.process({ ...opts, action: 'unknown.action', rawValue: 77 });
  assert.equal(r.dispatch, true);
  assert.equal(r.phase, 'move');
  assert.equal(r.value01, 77 / 127);
  assert.equal(r.targetValue, null);

  // Without soft takeover or relative mode the processor passes values straight through.
  const proc6 = new ContinuousCcProcessor({ getCurrentValue: () => 0.82 });
  r = proc6.process({ ...opts, softTakeover: false, rawValue: 10 });
  assert.equal(r.dispatch, true);
  assert.equal(r.value01, 10 / 127);
  assert.equal(r.targetRaw, null);

  // Toggling the mode resets pickup state.
  const proc7 = new ContinuousCcProcessor({ getCurrentValue: () => 0.5 });
  proc7.process({ ...opts, rawValue: 10 });
  r = proc7.process({ ...opts, rawValue: 64 });
  assert.equal(r.phase, 'pickup');
  proc7.clearAll();
  r = proc7.process({ ...opts, rawValue: 10 });
  assert.equal(r.phase, 'waiting');
});
