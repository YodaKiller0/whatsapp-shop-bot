// Voice messages: turns the recording into text, so the AI can read it like any other message.
// Claude can't listen, so a second company (ElevenLabs) does this part. No key = the bot asks people to type.
import { config } from './config.js';

export const canHear = () => Boolean(config.voiceKey);

/**
 * @param {{mime: string, data: Buffer}} audio
 * @returns {Promise<{text: string, seconds: number}>}
 */
export async function writeDown(audio, model = config.voiceModel) {
  const form = new FormData();
  form.set('model_id', model);
  form.set('tag_audio_events', 'false'); // no "(laughs)" or "(music)" in the text
  form.set('file', new Blob([audio.data], { type: audio.mime.split(';')[0] }), 'voice.ogg');
  const res = await fetch(`${config.voiceUrl}/v1/speech-to-text`, {
    method: 'POST', headers: { 'xi-api-key': config.voiceKey }, body: form, signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Voice service said no (${res.status}): ${data?.detail?.message || data?.detail?.status || 'unknown reason'}`);
  return { text: String(data.text || '').trim().slice(0, 4000), seconds: Number(data.words?.at(-1)?.end) || 0 };
}
