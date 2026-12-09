// SharedTtsState: sesli okuma karar mantığı (saf birim testleri).
const assert = require('assert');
const test = require('node:test');
const S = require('../src/shared/tts-state.js');

test('tts-state: planToggle tüm durumları kapsar', () => {
    assert.strictEqual(S.planToggle({ supported: false }), 'unsupported');
    assert.strictEqual(S.planToggle({ status: 'playing', supported: false }), 'unsupported', 'destek kontrolü önce gelir');
    assert.strictEqual(S.planToggle({ status: 'playing' }), 'pause');
    assert.strictEqual(S.planToggle({ status: 'paused' }), 'resume');
    assert.strictEqual(S.planToggle({ status: 'idle', hasVoices: true }), 'start');
    assert.strictEqual(S.planToggle({ status: 'idle', hasVoices: false }), 'wait-voices');
    assert.strictEqual(S.planToggle({}), 'start', 'varsayılanlar idle+destekli+sesli');
    assert.strictEqual(S.planToggle(), 'start');
});

test('tts-state: classifyUtteranceError kesintileri yoksayar, ses yok durumunu ayırır', () => {
    assert.strictEqual(S.classifyUtteranceError('interrupted'), 'ignore');
    assert.strictEqual(S.classifyUtteranceError('canceled'), 'ignore');
    assert.strictEqual(S.classifyUtteranceError('no-speech'), 'no-voice');
    assert.strictEqual(S.classifyUtteranceError('voice-unavailable'), 'no-voice');
    assert.strictEqual(S.classifyUtteranceError('audio-busy'), 'error');
    assert.strictEqual(S.classifyUtteranceError(undefined), 'error');
    assert.strictEqual(S.classifyUtteranceError(null), 'error');
});

test('tts-state: planContinue sürekli/PDF/sayfa koşullarını uygular', () => {
    const base = { status: 'playing', continuous: true, format: 'pdf', page: 2, totalPages: 10 };
    assert.strictEqual(S.planContinue(base), 'next-page');
    assert.strictEqual(S.planContinue({ ...base, continuous: false }), 'finish');
    assert.strictEqual(S.planContinue({ ...base, format: 'epub' }), 'finish');
    assert.strictEqual(S.planContinue({ ...base, page: 10 }), 'finish', 'son sayfada devam yok');
    assert.strictEqual(S.planContinue({ ...base, status: 'paused' }), 'none');
    assert.strictEqual(S.planContinue({ ...base, status: 'idle' }), 'none');
    assert.strictEqual(S.planContinue({}), 'none');
});

test('tts-state: bekleyen ses isteği kararları', () => {
    assert.strictEqual(S.pendingVoiceAction({ pending: true, hasVoices: true }), 'retry');
    assert.strictEqual(S.pendingVoiceAction({ pending: true, hasVoices: false }), 'wait');
    assert.strictEqual(S.pendingVoiceAction({ pending: false, hasVoices: true }), 'none');
    assert.strictEqual(S.pendingVoiceAction({}), 'none');
    assert.strictEqual(S.pendingVoiceTimeout({ pending: true }), 'fail-no-voice');
    assert.strictEqual(S.pendingVoiceTimeout({ pending: false }), 'none');
    assert.strictEqual(S.pendingVoiceTimeout({}), 'none');
});

test('tts-state: toggleButtonState durumdan düğme görünümü türetir', () => {
    assert.deepStrictEqual(S.toggleButtonState('idle'), { pressed: false, icon: 'play_arrow', stopDisabled: true });
    assert.deepStrictEqual(S.toggleButtonState('playing'), { pressed: true, icon: 'pause', stopDisabled: false });
    assert.deepStrictEqual(S.toggleButtonState('paused'), { pressed: true, icon: 'play_arrow', stopDisabled: false });
    assert.deepStrictEqual(S.STATUSES, ['idle', 'playing', 'paused']);
});
