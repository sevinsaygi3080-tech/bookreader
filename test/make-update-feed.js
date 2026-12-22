// Windows/macOS için OTA feed üretici: latest.yml / latest-mac.yml + (isteğe bağlı) SHA512SUMS.
// CLI: node test/make-update-feed.js <artifact> [surum] [hedefDizin] --platform win|mac [--channel latest|beta]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { sha512File } = require('./make-ota-feed.js');
const OtaFeed = require('../src/shared/ota-feed.js');

function parseArgs(argv) {
    const positional = [];
    let platform = 'win';
    let channel = 'latest';
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--platform') { platform = argv[++i] || platform; continue; }
        if (argv[i] === '--channel') { channel = argv[++i] || channel; continue; }
        positional.push(argv[i]);
    }
    return { positional, platform, channel };
}

function outputName(platform, channel) {
    const c = channel === 'beta' ? 'beta' : 'latest';
    if (platform === 'mac') return `${c}-mac.yml`;
    return `${c}.yml`;
}

function makeUpdateFeed({ artifactPath, version, tag, outDir, platform = 'win', channel = 'latest', releaseDate }) {
    if (channel !== 'latest' && channel !== 'beta') throw new Error(`geçersiz kanal: ${channel}`);
    if (platform !== 'win' && platform !== 'mac') throw new Error(`geçersiz platform: ${platform}`);
    if (!artifactPath || !fs.existsSync(artifactPath)) throw new Error('artefakt bulunamadı: ' + artifactPath);
    const ver = version || OtaFeed.parseVersionFromTag(tag || '');
    if (!ver) throw new Error('sürüm çözülemedi (version veya vX.Y.Z tag verin)');
    const fileName = path.basename(artifactPath);
    const out = outDir || path.dirname(artifactPath);
    fs.mkdirSync(out, { recursive: true });
    const { size, base64 } = sha512File(artifactPath);
    const yml = OtaFeed.buildLatestYml({ version: ver, fileName, size, sha512Base64: base64, releaseDate });
    const name = outputName(platform, channel);
    const ymlPath = path.join(out, name);
    fs.writeFileSync(ymlPath, yml, 'utf8');
    return { version: ver, fileName, ymlPath, size, sha512Base64: base64, channel, platform };
}

if (require.main === module) {
    const { positional, platform, channel } = parseArgs(process.argv.slice(2));
    const [artifact, versionArg, outDirArg] = positional;
    try {
        const tag = process.env.GITHUB_REF_NAME || '';
        const r = makeUpdateFeed({ artifactPath: artifact, version: versionArg, tag, outDir: outDirArg, platform, channel });
        console.log(`ok  update feed: ${r.ymlPath}`);
    } catch (err) {
        console.error('update feed üretilemedi:', err.message);
        process.exit(1);
    }
}

module.exports = { makeUpdateFeed, outputName };
