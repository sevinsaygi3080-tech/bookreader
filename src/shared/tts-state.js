// Sesli okuma durum kararları (saf): toggle planı, utterance hata sınıflandırması,
// sayfa sonu devam kararı ve düğme durumu. Synth/DOM yürütmesi renderer'da kalır.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedTtsState = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const STATUSES = ['idle', 'playing', 'paused'];

    // #toggleTts kararları: destek yok / duraklat / sürdür / sesleri bekle / başlat.
    function planToggle({ status = 'idle', supported = true, hasVoices = true } = {}) {
        if (!supported) return 'unsupported';
        if (status === 'playing') return 'pause';
        if (status === 'paused') return 'resume';
        return hasVoices ? 'start' : 'wait-voices';
    }

    // utterance.onerror sınıflandırması: kesintiler sessiz yoksayılır.
    function classifyUtteranceError(error) {
        if (error === 'interrupted' || error === 'canceled') return 'ignore';
        if (error === 'no-speech' || error === 'voice-unavailable') return 'no-voice';
        return 'error';
    }

    // Sayfa bitimi kararı: sürekli okuma + PDF + sonraki sayfa varsa 'next-page'.
    function planContinue({ status = 'idle', continuous = false, format = '', page = 1, totalPages = 0 } = {}) {
        if (status !== 'playing') return 'none';
        return continuous && format === 'pdf' && Number(page) < Number(totalPages) ? 'next-page' : 'finish';
    }

    // voiceschanged geldiğinde bekleyen isteği yinele (sesler yoksa beklemeye devam).
    function pendingVoiceAction({ pending = false, hasVoices = false } = {}) {
        if (!pending) return 'none';
        return hasVoices ? 'retry' : 'wait';
    }

    // Ses yükleme zaman aşımı: hâlâ bekleniyorsa vazgeçip bildir.
    function pendingVoiceTimeout({ pending = false } = {}) {
        return pending ? 'fail-no-voice' : 'none';
    }

    // Oynat/durdur düğmelerinin durumdan türetilen görünümü.
    function toggleButtonState(status) {
        const active = status !== 'idle';
        return {
            pressed: active,
            icon: status === 'playing' ? 'pause' : 'play_arrow',
            stopDisabled: !active,
        };
    }

    return { STATUSES, planToggle, classifyUtteranceError, planContinue, pendingVoiceAction, pendingVoiceTimeout, toggleButtonState };
});
