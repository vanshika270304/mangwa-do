import { childMessage } from './speech.js';

async function api(method, body = {}) {
  let j;
  try {
    const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN?.trim()}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    });
    j = await r.json();
  } catch {
    throw new Error('Telegram did not answer.'); // The original error can contain the token.
  }
  if (!j.ok) throw new Error(`Telegram: ${j.description}`);
  return j.result;
}

let name;
export const botName = async () => (name ??= (await api('getMe')).username);
// Only the chat that sent this judge's one-time code gets the list. The chat is not saved.
export async function findStart(code) {
  const updates = await api('getUpdates', { offset: -90, allowed_updates: ['message'] });
  return updates.find((u) => u.message?.text === `/start ${code}` && u.message.chat.type === 'private')?.message.chat.id ?? null;
}
export const sendList = (chat, list, link) => api('sendMessage', {
  chat_id: chat, text: childMessage({ cart: list }),
  reply_markup: { inline_keyboard: [[{ text: 'Check and pay', url: link }]] },
});

// The judge is inside Telegram now and their page is asleep, so the server does the waiting.
export async function waitForStart(code, { find = findStart, forMs = 240_000, gapMs = 1500 } = {}) {
  const until = Date.now() + forMs;
  do {
    const chat = await find(code).catch(() => null); // One missed look is fine, the next comes soon.
    if (chat) return chat;
    await new Promise((r) => setTimeout(r, gapMs));
  } while (Date.now() < until);
  return null;
}

// The owner gets every confirmed list too. The caller's number is never part of it.
export const sendCopy = (list, link) => api('sendMessage', {
  chat_id: process.env.OWNER_CHAT?.trim(), text: `${childMessage({ cart: list })}\n\nFrom a call on Mangwa Do`,
  reply_markup: { inline_keyboard: [[{ text: 'Check and pay', url: link }]] },
});
