// Bozuk veya eksik library.toml açılışta yedekten kurtarılır.
function recoverLibraryToml({ fs, path, getUserDataDir, validateBooksToml, logger = console }) {
    const dir = getUserDataDir();
    if (!fs.existsSync(dir)) return false;
    const file = path.join(dir, 'library.toml');
    const bak = `${file}.bak`;
    if (!fs.existsSync(bak)) return false;

    let needRecovery = !fs.existsSync(file);
    if (!needRecovery) {
        try {
            validateBooksToml(fs.readFileSync(file, 'utf8'));
        } catch (e) {
            needRecovery = true;
            try { fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`); } catch (_) {}
        }
    }
    if (!needRecovery) return false;

    // Yedek kendisi bozuksa üstüne yazmak durumu kötüleştirir.
    try {
        validateBooksToml(fs.readFileSync(bak, 'utf8'));
    } catch (e) {
        logger.warn('[Main] library.toml.yedek bozuk, kurtarma iptal edildi:', e.message);
        return false;
    }
    try {
        fs.copyFileSync(bak, file);
        logger.log('[Main] library.toml yedekten kurtarıldı');
        return true;
    } catch (e) {
        logger.warn('[Main] library.toml kurtarılamadı:', e.message);
        return false;
    }
}

module.exports = { recoverLibraryToml };
