// How well does the voice service understand your customers? Try real recordings BEFORE you promise it to a shop.
//
//   npm run voice -- recording.ogg another.opus
//
// In WhatsApp on your computer: open a voice message's menu -> Save as. Ask people before you use their recordings.
import fs from 'node:fs';
const { config } = await import('../src/config.js');
const { canHear, writeDown } = await import('../src/voice.js');

const files = process.argv.slice(2);
if (!canHear() || !files.length) {
  console.log(canHear() ? '\nGive it a recording:  npm run voice -- recording.ogg\n' : '\nPut ELEVENLABS_API_KEY in .env first (README, step 7).\n');
  process.exit(1);
}
for (const file of files) {
  console.log(`\n${file}`);
  for (const model of new Set([config.voiceModel, 'scribe_v2', 'scribe_v3'])) {
    try {
      const { text, seconds } = await writeDown({ mime: 'audio/ogg', data: fs.readFileSync(file) }, model);
      console.log(`  ${model}: ${text || '(no words)'}   [${seconds.toFixed(0)} s]`);
    } catch (e) { console.log(`  ${model}: ${e.message}`); }
  }
}
console.log('\nCount the wrong words that change the meaning: products, sizes, numbers, "no".\n');
