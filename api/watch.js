/** Сторож (Vercel Cron каждые 10 минут): проверки сайта, базы и ботов; тревога админам в Telegram. Только с CRON_SECRET. */
import { getStore } from "../lib/store.js";
import { runWatch } from "../lib/watch.js";
import { toAdmins } from "../lib/access.js";
import { tg, publicUrl } from "./bot.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const auth = req.headers.authorization || "";
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) { res.statusCode = 401; return res.end("unauthorized"); }
  const r = await runWatch(getStore(), { base: publicUrl(req), tg, toAdmins });
  // напоминания по заявкам пульта и утренняя сводка — команде (17.12)
  try { let appLink = ""; try { const me = await tg("getMe", {}); if (me?.username) appLink = `https://t.me/${me.username}?startapp=`; } catch {}
    const { runReminders } = await import("../lib/pult.js"); const { adminChats } = await import("../lib/access.js"); r.reminders = await runReminders(getStore(), { toAdmins, adminChats, send: tg, appLink }); } catch (e) { r.reminders = { err: String(e.message || e).slice(0, 120) }; }
  console.log("[watch]", JSON.stringify({ ok: r.ok, alerted: r.alerted, fixed: r.fixed }));
  res.setHeader("Content-Type", "application/json"); res.statusCode = 200; res.end(JSON.stringify(r));
}
