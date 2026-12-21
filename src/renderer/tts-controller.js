// Sesli okuma (Web Speech API): durum, düğme ve sayfa devamı denetimi.
// app.js'teki BookReaderApp TTS metotları buraya taşındı (davranış aynı).
(function () {
    let state = 'idle';
    let rate = 1;
    let pending = false;
    let voicesBound = false;
    let continuous = false;
    let utterances = [];
    let facade = null;

    const getFormat = () => facade?.getFormat?.() || null;
    const getViewer = () => facade?.getPdfViewer?.() || null;
    const tr = (key) => window.I18n?.t?.(key) || key;

    function setStatus(text) {
        const el = document.querySelector('.tts-status');
        if (el) el.textContent = text;
    }

    function updateButtons() {
        const play = document.getElementById('tts-play');
        const stop = document.getElementById('tts-stop');
        const btnState = window.SharedTtsState?.toggleButtonState?.(state)
            || { pressed: state !== 'idle', icon: state === 'playing' ? 'pause' : 'play_arrow', stopDisabled: state === 'idle' };
        if (play) {
            play.setAttribute('aria-pressed', btnState.pressed ? 'true' : 'false');
            play.setAttribute('aria-label', state === 'playing'
                ? tr('tts.pause')
                : tr('tts.resume'));
            play.querySelector('i').textContent = btnState.icon;
        }
        if (stop) stop.disabled = btnState.stopDisabled;
    }

    async function currentTtsText() {
        const selected = window.getSelection()?.toString()?.trim();
        if (selected) return selected;
        if (getFormat() === 'pdf') {
            return await getViewer()?.getCurrentPageText?.() || '';
        }
        const iframe = document.querySelector('#epub-container iframe');
        const body = iframe?.contentDocument?.body;
        return body?.innerText || body?.textContent || '';
    }

    async function toggleTts() {
        const synth = window.speechSynthesis;
        const supported = !!synth && typeof window.SpeechSynthesisUtterance === 'function';
        const voices = supported && typeof synth.getVoices === 'function' ? synth.getVoices() : [];
        // Karar mantığı SharedTtsState'te (saf); burada yalnızca synth yürütülür.
        const plan = window.SharedTtsState?.planToggle?.({
            status: state, supported, hasVoices: Array.isArray(voices) && voices.length > 0,
        }) || (supported
            ? (state === 'playing' ? 'pause' : state === 'paused' ? 'resume' : (voices.length ? 'start' : 'wait-voices'))
            : 'unsupported');
        if (plan === 'unsupported') {
            setStatus(tr('tts.unsupported'));
            return;
        }
        if (plan === 'pause') {
            synth.pause();
            state = 'paused';
            updateButtons();
            setStatus(tr('tts.paused'));
            return;
        }
        if (plan === 'resume') {
            synth.resume();
            state = 'playing';
            updateButtons();
            setStatus(tr('tts.reading'));
            return;
        }
        if (plan === 'wait-voices') {
            // Chrome sesleri asenkron yükleyebilir: voiceschanged ile tekrar dene,
            // gelmezse kullanıcıya açık mesaj ver.
            pending = true;
            setStatus(tr('tts.loadingVoices'));
            bindVoiceLoad();
            setTimeout(() => {
                if (window.SharedTtsState?.pendingVoiceTimeout?.({ pending }) === 'fail-no-voice') {
                    pending = false;
                    setStatus(tr('tts.noVoice'));
                }
            }, 1500);
            return;
        }

        const text = SharedTts.sanitizeText(await currentTtsText());
        if (!text) {
            setStatus(tr('tts.noText'));
            return;
        }
        speakText(text);
    }

    // Sesler asenkron yüklendiğinde bekleyen okuma isteğini yeniden dener.
    function bindVoiceLoad() {
        if (voicesBound || !window.speechSynthesis) return;
        voicesBound = true;
        window.speechSynthesis.addEventListener('voiceschanged', () => {
            const voices = window.speechSynthesis.getVoices?.() || [];
            const action = window.SharedTtsState?.pendingVoiceAction?.({ pending, hasVoices: voices.length > 0 });
            if (action !== 'retry') return;
            pending = false;
            toggleTts();
        });
    }

    function speakText(text) {
        const synth = window.speechSynthesis;
        try {
            synth.cancel();
        } catch (err) {}
        const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
        const voice = SharedTts.pickVoice(voices, 'tr-TR');
        const chunks = SharedTts.speechChunks(text);
        let completed = 0;
        utterances = [];
        for (const chunk of chunks) {
            const utterance = new window.SpeechSynthesisUtterance(chunk);
            if (voice) utterance.voice = voice;
            utterance.lang = voice?.lang || 'tr-TR';
            utterance.rate = rate;
            utterance.onstart = () => {
                if (getFormat() === 'pdf') getViewer()?.highlightSpokenText?.(chunk);
                else highlightEpubSpoken(chunk); // EPUB: okunan chunk'ı iframe içinde vurgula
            };
            utterance.onend = () => {
                completed += 1;
                if (completed === chunks.length) continueTtsIfNeeded();
            };
            utterance.onerror = (event) => {
                const kind = window.SharedTtsState?.classifyUtteranceError?.(event?.error) || 'error';
                if (kind === 'ignore') return;
                state = 'idle';
                utterances = [];
                updateButtons();
                setStatus(kind === 'no-voice' ? tr('tts.noVoice') : tr('tts.error'));
            };
            try {
                synth.speak(utterance);
                utterances.push(utterance);
            } catch (err) {
                state = 'idle';
                setStatus(tr('tts.startFailed'));
                return;
            }
        }
        if (!chunks.length) {
            setStatus(tr('tts.noText'));
            return;
        }
        state = 'playing';
        updateButtons();
        setStatus(tr('tts.reading'));
    }

    // Sürekli okuma açıksa sayfa bitince sonraki sayfaya geçer.
    async function continueTtsIfNeeded() {
        const viewer = getViewer();
        const plan = window.SharedTtsState?.planContinue?.({
            status: state,
            continuous,
            format: getFormat(),
            page: viewer?.getCurrentPage(),
            totalPages: viewer?.getTotalPages(),
        }) || (state === 'playing'
            ? (continuous && getFormat() === 'pdf'
                && Number(viewer?.getCurrentPage()) < Number(viewer?.getTotalPages()) ? 'next-page' : 'finish')
            : 'none');
        if (plan === 'none') return;
        if (plan === 'next-page') {
            viewer.nextPage();
            const text = SharedTts.sanitizeText(await currentTtsText());
            if (text) {
                speakText(text);
                return;
            }
        }
        state = 'idle';
        utterances = [];
        updateButtons();
        setStatus(tr('tts.done'));
    }

    function stopTts(quiet = false) {
        pending = false;
        if (window.speechSynthesis) {
            try {
                window.speechSynthesis.cancel();
            } catch (err) {}
        }
        utterances = [];
        state = 'idle';
        updateButtons();
        getViewer()?.clearSearchHighlights?.();
        clearEpubSpoken(); // EPUB TTS vurgularını temizle
        if (!quiet) setStatus(tr('tts.stopped'));
    }

    // EPUB iframe dokümanı (mevcut sayfa)
    function epubDoc() {
        return document.querySelector('#epub-container iframe')?.contentDocument || null;
    }

    // TTS: okunan chunk'ı EPUB iframe içinde senkron vurgular (Media Overlays benzeri)
    function highlightEpubSpoken(chunk) {
        const doc = epubDoc();
        if (!doc || !window.SharedTtsSync) return;
        SharedTtsSync.ensureStyle(doc);
        const ok = SharedTtsSync.highlightInDocument(doc, chunk);
        if (ok) diagAction('tts-sync-highlight', { format: 'epub', len: String(chunk || '').length });
    }

    // EPUB TTS vurgularını temizle
    function clearEpubSpoken() {
        const doc = epubDoc();
        if (doc && window.SharedTtsSync) SharedTtsSync.clearHighlights(doc);
    }

    window.BookTts = {
        init(nextFacade) {
            facade = nextFacade || null;
            const rateSelect = document.getElementById('tts-rate-select');
            if (rateSelect) {
                rateSelect.value = String(SharedTts.normalizeRate(Storage.get('tts-rate', '1')));
                rate = SharedTts.normalizeRate(rateSelect.value);
                rateSelect.addEventListener('change', () => {
                    rate = SharedTts.normalizeRate(rateSelect.value);
                    Storage.set('tts-rate', String(rate));
                });
            }
            const continuousBox = document.getElementById('tts-continuous');
            if (continuousBox) {
                continuousBox.checked = Storage.get('tts-continuous', '0') === '1';
                continuous = continuousBox.checked;
                continuousBox.addEventListener('change', () => {
                    continuous = continuousBox.checked;
                    Storage.set('tts-continuous', continuousBox.checked ? '1' : '0');
                });
            }
            document.getElementById('tts-play')?.addEventListener('click', () => toggleTts());
            document.getElementById('tts-stop')?.addEventListener('click', () => stopTts());
        },
        toggle: toggleTts,
        stop: stopTts,
    };
})();
