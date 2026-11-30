import { config } from './config.js';
import * as db from './db.js';
import { sendText } from './evolution.js';

/** Ids dos avisos enviados, para o eco deles não parecer uma pessoa respondendo. */
export const noticeIds = new Set<string>();

let running: Promise<number> = Promise.resolve(0);

async function run(): Promise<number> {
  const to = config.notifyNumber;
  if (!to) return 0;
  let sent = 0;
  for (const { id, pendingNotice } of await db.pendingNotices()) {
    noticeIds.add(await sendText(to, pendingNotice!));
    await db.noticeSent(id, pendingNotice!);
    sent++;
  }
  return sent;
}

/** Envia os avisos pendentes, uma rodada por vez. O que falhar fica para a próxima. */
export function flushNotices(): Promise<number> {
  running = running.catch(() => 0).then(run);
  return running;
}
