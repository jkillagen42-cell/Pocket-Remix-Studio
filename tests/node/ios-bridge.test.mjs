import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isIosNative, iosGetInfo, iosOnRemoteCommand, iosSetNowPlaying, iosBeginDownload,
  iosCanShare, iosShareBlob, hasNativeMidi, parseMidiPacket, createNativeMidiAccess
} from '../../js/ios-bridge.js';
import { MidiController } from '../../js/midi-engine.js';

test('iOS bridge degrades cleanly without a shell and splits MIDI packets', async () => {
  assert.equal(isIosNative(), false);
  assert.equal(hasNativeMidi(), false);
  assert.equal(iosCanShare(), false);
  assert.equal(iosGetInfo().native, false);
  iosSetNowPlaying({ active: true });
  iosBeginDownload('export.wav');
  assert.equal(await iosShareBlob(new Blob([new Uint8Array([1, 2, 3])]), 'take.wav'), false);
  const stop = iosOnRemoteCommand(() => {});
  stop();

  assert.deepEqual(
    parseMidiPacket([0x90, 60, 100, 0x80, 60, 0], { buf: [], running: 0 }),
    [[0x90, 60, 100], [0x80, 60, 0]]
  );
  const state = { buf: [], running: 0 };
  assert.deepEqual(parseMidiPacket([0x90, 60], state), [], 'waits for a split message');
  assert.deepEqual(
    parseMidiPacket([100, 61, 110], state),
    [[0x90, 60, 100], [0x90, 61, 110]],
    'finishes the buffered message and honors running status'
  );
  assert.deepEqual(
    parseMidiPacket([0xc0, 5, 0xd0, 42], { buf: [], running: 0 }),
    [[0xc0, 5], [0xd0, 42]],
    'two-byte program change and channel pressure'
  );
  assert.deepEqual(parseMidiPacket([0xf8], { buf: [], running: 0 }), [[0xf8]], 'real-time byte');
  assert.deepEqual(parseMidiPacket([0xf0, 1, 2, 0xf7], { buf: [], running: 0 }), [[0xf0, 1, 2, 0xf7]], 'SysEx passthrough');
});

test('native Core MIDI shim backs MidiController when Web MIDI is unavailable', async () => {
  const sent = [];
  const remoteEvents = [];
  const nowPlaying = [];
  const downloads = [];
  const shares = [];
  let remoteHandler = null;
  let ports = {
    inputs: [{ id: 'coremidi:in:1', name: 'Impact LX25+', manufacturer: 'Nektar', state: 'connected', connection: 'open' }],
    outputs: [{ id: 'coremidi:out:2', name: 'Impact LX25+ Out', manufacturer: 'Nektar', state: 'connected', connection: 'open' }]
  };
  const host = {
    isNative: true,
    bridgeVersion: 1,
    appVersion: '2.7.0',
    onRemoteCommand(handler) { remoteHandler = handler; return () => { remoteHandler = null; }; },
    setNowPlaying(info) { nowPlaying.push(info); },
    beginDownload(name) { downloads.push(name); },
    shareFile(payload) { shares.push(payload); return true; }
  };
  const midiHost = {
    available: true,
    onMessage: null,
    onStateChanged: null,
    list: async () => ports,
    send(outputId, bytes) { sent.push({ outputId, bytes }); }
  };
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const previousLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const fakeStorage = {
    data: {},
    getItem(key) { return Object.prototype.hasOwnProperty.call(this.data, key) ? this.data[key] : null; },
    setItem(key, value) { this.data[key] = String(value); },
    removeItem(key) { delete this.data[key]; }
  };
  globalThis.window = { prsNative: host, prsNativeMidi: midiHost, addEventListener() {} };
  globalThis.document = { addEventListener() {} };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: fakeStorage });
  let controller = null;

  try {
    assert.equal(isIosNative(), true);
    assert.equal(iosGetInfo().appVersion, '2.7.0');
    assert.equal(hasNativeMidi(), true);
    assert.equal(iosCanShare(), true);

    const stopRemote = iosOnRemoteCommand((command, value) => remoteEvents.push({ command, value }));
    remoteHandler('seek', 5);
    stopRemote();
    assert.deepEqual(remoteEvents, [{ command: 'seek', value: 5 }]);
    iosSetNowPlaying({ active: true, playing: true, title: 'Demo' });
    iosBeginDownload('take.wav');
    assert.equal(downloads[0], 'take.wav');
    assert.equal(nowPlaying[0].title, 'Demo');

    const access = await createNativeMidiAccess();
    assert.equal(access.backend, 'coremidi');
    assert.equal(access.inputs.size, 1);
    assert.equal(access.inputs.get('coremidi:in:1').name, 'Impact LX25+');
    assert.equal(access.outputs.get('coremidi:out:2').name, 'Impact LX25+ Out');

    access.outputs.get('coremidi:out:2').send(new Uint8Array([0x90, 36, 127]));
    assert.deepEqual(sent, [{ outputId: 'coremidi:out:2', bytes: [0x90, 36, 127] }]);

    const received = [];
    access.inputs.get('coremidi:in:1').onmidimessage = (event) => received.push(Array.from(event.data));
    midiHost.onMessage('coremidi:in:1', [0x90, 36, 100, 0x80, 36, 0]);
    assert.deepEqual(received, [[0x90, 36, 100], [0x80, 36, 0]], 'incoming Core MIDI packet split into messages');

    let stateChanged = 0;
    access.onstatechange = () => { stateChanged += 1; };
    ports = {
      inputs: [
        { id: 'coremidi:in:1', name: 'Impact LX25+', manufacturer: 'Nektar' },
        { id: 'coremidi:in:3', name: 'Second Controller', manufacturer: 'Test' }
      ],
      outputs: []
    };
    midiHost.onStateChanged();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(stateChanged, 1, 'native hot-plug triggers access.onstatechange');
    assert.equal(access.inputs.size, 2);
    assert.equal(access.outputs.size, 0);

    ports = {
      inputs: [{ id: 'coremidi:in:1', name: 'Impact LX25+', manufacturer: 'Nektar' }],
      outputs: [{ id: 'coremidi:out:2', name: 'Impact LX25+ Out', manufacturer: 'Nektar' }]
    };
    const actions = [];
    controller = new MidiController({
      onAction: (action, value, payload) => actions.push({ action, phase: payload.phase }),
      onChange: () => {},
      getActionActive: (action) => action === 'stem.toggleMute:vocals'
    });
    const snapshot = await controller.init();
    assert.equal(snapshot.supported, true);
    assert.equal(snapshot.initialized, true);
    assert.equal(snapshot.backend, 'coremidi');
    assert.equal(snapshot.nativeBackend, true);
    assert.equal(snapshot.connected, true);
    assert.equal(snapshot.selectedInputId, 'coremidi:in:1');
    assert.equal(snapshot.lx25Detected, true);
    assert.equal(snapshot.outputs.length, 1);

    midiHost.onMessage('coremidi:in:1', [0x90, 36, 100]);
    midiHost.onMessage('coremidi:in:1', [0x80, 36, 0]);
    assert.ok(actions.some((entry) => entry.action === 'stem.toggleMute:vocals' && entry.phase === 'on'),
      'native pad 1 press dispatches the mapped action');

    controller.setOutput('coremidi:out:2');
    controller.setHardwarePreset('4');
    controller.setOutputChannel(3);
    controller.setLedFeedback(true);
    controller.refreshFeedback(true);
    assert.ok(sent.some((entry) => entry.outputId === 'coremidi:out:2' && entry.bytes[0] === 0x92 && entry.bytes[1] === 36 && entry.bytes[2] === 127),
      'MIDI Out feedback is forwarded to the native Core MIDI output');

    const wavBytes = Uint8Array.from({ length: 7000 }, (_, i) => (i * 37) % 256);
    const wavBlob = new Blob([wavBytes], { type: 'audio/wav' });
    assert.equal(await iosShareBlob(wavBlob, 'pocket-remix-take.wav', { mime: 'audio/wav' }), true);
    assert.equal(shares.length, 1);
    assert.equal(shares[0].filename, 'pocket-remix-take.wav');
    assert.equal(shares[0].mime, 'audio/wav');
    assert.equal(shares[0].data, Buffer.from(wavBytes).toString('base64'));
    assert.deepEqual(Array.from(Buffer.from(shares[0].data, 'base64')), Array.from(wavBytes));

    host.shareFile = () => false;
    assert.equal(await iosShareBlob(wavBlob, 'x.wav'), false);
    delete host.shareFile;
    assert.equal(iosCanShare(), false);
    assert.equal(await iosShareBlob(wavBlob, 'x.wav'), false);
  } finally {
    if (controller) controller.dispose();
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousNavigator) Object.defineProperty(globalThis, 'navigator', previousNavigator); else delete globalThis.navigator;
    if (previousLocalStorage) Object.defineProperty(globalThis, 'localStorage', previousLocalStorage); else delete globalThis.localStorage;
  }
});
