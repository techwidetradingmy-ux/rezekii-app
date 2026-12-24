import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import sharp from "sharp";
const run = promisify(execFile);
const home = "F:/LDPlayer/LDPlayer14/";
const ld = home + "ldconsole.exe",
  adb = home + "adb.exe";
const pkg = "com.whatsapp.w4b";
const cmd = async (exe, args, encoding = "utf8") =>
  (
    await run(exe, args, {
      encoding,
      windowsHide: true,
      timeout: 7000,
      maxBuffer: 16000000,
    })
  ).stdout;
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export function instruction(v, w, h) {
  const pos = (x, n) =>
    Number.isFinite(x) && x >= 0 && x < 1 ? Math.floor(n * x) : NaN;
  if (v.type === "back") return ["input", "keyevent", "4"];
  const a = [pos(v.x, w), pos(v.y, h)];
  if (v.type === "swipe") a.push(pos(v.u, w), pos(v.v, h), "350");
  else if (v.type !== "tap") return null;
  return a.every((n) => Number.isFinite(+n))
    ? ["input", v.type, ...a.map(String)]
    : null;
}
export async function connect(slot, conf, status, active) {
  const check = () => {
    if (!active()) throw Error("Session closed.");
  };
  if (!existsSync(ld) || !existsSync(adb))
    throw Error("LDPlayer not found on the office PC.");
  const index = ["--index", String(slot)];
  const info = async () =>
    (await cmd(ld, ["list2"]))
      .trim()
      .split(/\r?\n/)
      .map((s) => s.split(","))
      .find((r) => r[0] === String(slot));
  let row = await info();
  if (!row || row[1] !== conf.name)
    throw Error("Emulator assignment changed. Check the office PC.");
  status(2, "LDPlayer detected");
  check();
  if (row[4] !== "1" && Number(row[5]) <= 0)
    await cmd(ld, ["launch", ...index]);
  const device = (...args) => cmd(adb, ["-s", conf.device, ...args]);
  const shell = (...args) => device("shell", ...args);
  let booted = false;
  for (let i = 0; i < 60; i++) {
    check();
    if (
      (await info())?.[4] === "1" &&
      (await shell("getprop", "sys.boot_completed").catch(() => "")).trim() ===
        "1"
    ) {
      booted = true;
      break;
    }
    await wait(1500);
  }
  if (!booted)
    throw Error(
      "Android did not start. Check LDPlayer and local device access.",
    );
  const verify = async () => {
    if ((await shell("getprop", "ro.serialno")).trim() !== conf.serial)
      throw Error("Wrong device. Recheck BD assignment.");
  };
  await verify();
  status(3, "Android running");
  if (!(await shell("pm", "path", pkg)).includes("package:"))
    throw Error("WhatsApp Business is not installed.");
  const focus = async () =>
    (await shell("dumpsys", "window")).match(
      /mCurrentFocus=Window\{[^\n]*? u0 com\.whatsapp\.w4b\/([^}\s]+)/,
    )?.[1];
  check();
  if (!(await focus()))
    await cmd(ld, ["runapp", ...index, "--packagename", pkg]);
  for (let i = 0; i < 20 && !(await focus()); i++) {
    check();
    await wait(700);
  }
  const guard = async () => {
    check();
    const app = await focus();
    check();
    if (!app) throw Error("WhatsApp Business is not in front. Reopen Device.");
    return app;
  };
  const app = await guard();
  status(
    4,
    /registration|verify|welcome|eula/i.test(app)
      ? "Sign in required"
      : /HomeActivity|Conversation|Main$/i.test(app)
        ? "Signed in"
        : "Check login on screen",
  );
  let w = 0,
    h = 0,
    busy = false;
  return {
    async frame() {
      await guard();
      const b = await cmd(
        adb,
        ["-s", conf.device, "exec-out", "screencap", "-p"],
        "buffer",
      );
      await guard();
      w = b.readUInt32BE(16);
      h = b.readUInt32BE(20);
      if (!w || !h || w > 4096 || h > 4096) throw Error("Invalid display.");
      return sharp(b)
        .resize({
          width: 900,
          height: 1100,
          fit: "inside",
          withoutEnlargement: true,
        })
        .jpeg({ quality: 76 })
        .toBuffer();
    },
    async input(v) {
      if (busy || !w || !h) return;
      const args = instruction(v, w, h);
      if (!args) return;
      busy = true;
      try {
        await verify();
        await guard();
        await shell(...args);
      } finally {
        busy = false;
      }
    },
  };
}
