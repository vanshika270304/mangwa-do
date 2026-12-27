import { randomBytes } from 'node:crypto';
import { load, save } from './store.js';

const token = () => process.env.TELEGRAM_BOT_TOKEN?.trim();
export const hasBot = () => Boolean(token());
export const childChat = () => load('child', {}).chatId ?? null;

async function api(method, body) {
  let json;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token()}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(15_000),
    });
    json = await res.json();
  } catch {
    // The original error can contain the address, and the address contains the token.
    throw new Error('Telegram did not answer.');
  }
  if (!json.ok) throw new Error(`Telegram: ${json.description}`);
  return json.result;
}

let code = null;

// A one-time code makes sure only the child's chat gets linked.
export async function pairingLink() {
  const me = await api('getMe');
  code = randomBytes(12).toString('hex');
  return `https://t.me/${me.username}?start=${code}`;
}

export async function checkPairing() {
  if (!code) return false;
  const updates = await api('getUpdates', { allowed_updates: ['message'] });
  const hit = updates.find((u) => u.message?.text === `/start ${code}` && u.message.chat.type === 'private');
  if (!hit) return false;
  save('child', { chatId: hit.message.chat.id });
  code = null;
  await api('sendMessage', { chat_id: hit.message.chat.id, text: "Connected. You'll get Mummy's list here." });
  return true;
}

export async function sendToChild(text, link) {
  const button = link?.startsWith('https://');
  return api('sendMessage', {
    chat_id: childChat(),
    text: link && !button ? `${text}\n\n${link}` : text,
    ...(button && { reply_markup: { inline_keyboard: [[{ text: 'Check and pay', url: link }]] } }),
  });
}
