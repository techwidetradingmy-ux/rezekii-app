import wrtc from "@roamhq/wrtc";
import { connect, wait } from "./android.mjs";
import { readFileSync } from "node:fs";
const key = process.env.REZEKII_DEVICE_KEY;
delete process.env.REZEKII_DEVICE_KEY;
if (!key) throw Error("Office key missing");
const slots = JSON.parse(
  readFileSync(new URL(".env.devices", import.meta.url), "utf8"),
);
const api = async (body) => {
  const r = await fetch("https://rezekii.com/api/v2/admin/affiliate/device", {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw Error("Office link HTTP " + r.status);
  return r.json();
};
let last = "",
  current;
async function accept(job) {
  const conf = slots[job.slot];
  if (!conf || job.expires < Date.now()) return;
  const pc = new wrtc.RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
  });
  let seen = Date.now(),
    opened = false;
  const end = () => {
    clearInterval(timer);
    pc.close();
    if (current === end) current = null;
  };
  const timer = setInterval(() => {
    if (Date.now() - seen > 18000 || (!opened && Date.now() > job.expires))
      end();
  }, 2000);
  pc.ondatachannel = (e) => {
    const ch = e.channel;
    if (ch.label !== "device" || opened) {
      ch.close();
      return;
    }
    const active = () => ch.readyState === "open" && current === end;
    const send = (o) => {
      if (active()) ch.send(JSON.stringify(o));
    };
    const fail = (err) => {
      send({
        error:
          err.message?.length < 110 && !err.message.includes("Command failed")
            ? err.message
            : "Device unavailable. Check the office PC.",
      });
      setTimeout(end, 500);
    };
    let phone;
    ch.onclose = end;
    ch.onmessage = async (e) => {
      if (!active() || typeof e.data !== "string" || e.data.length > 256)
        return;
      try {
        const data = JSON.parse(e.data);
        if (data.type === "ping") {
          seen = Date.now();
          send({ pong: true });
        } else if (data.type === "close") end();
        else await phone?.input(data);
      } catch {
        fail(Error("Could not control WhatsApp Business."));
      }
    };
    ch.onopen = async () => {
      if (opened || Date.now() > job.expires) return end();
      current?.();
      current = end;
      opened = true;
      seen = Date.now();
      setTimeout(end, 600000).unref();
      try {
        if (job.phone && job.phone !== conf.phone)
          throw Error("WhatsApp number does not match the assigned emulator.");
        phone = await connect(
          job.slot,
          conf,
          (step, message) => send({ step, message }),
          active,
        );
        while (active()) {
          if (ch.bufferedAmount < 120000) {
            const jpeg = await phone.frame();
            if (!active()) return;
            for (let i = 0; i < jpeg.length; i += 16000)
              ch.send(jpeg.subarray(i, i + 16000));
            send({ frame: true });
          }
          await wait(160);
        }
      } catch (e) {
        fail(e);
      }
    };
  };
  try {
    await pc.setRemoteDescription({ type: "offer", sdp: job.sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await Promise.race([
      wait(2400),
      new Promise((resolve) => {
        pc.onicecandidate = (e) => {
          if (!e.candidate) resolve();
        };
      }),
    ]);
    if (
      !(
        await api({
          action: "answer",
          id: job.id,
          sdp: pc.localDescription.sdp,
        })
      ).ok
    )
      end();
  } catch {
    end();
  }
}
for (;;) {
  try {
    const job = await api({ action: "poll" });
    if (job.id && job.id !== last) {
      last = job.id;
      await accept(job);
    }
  } catch {
    /* Keep existing sessions alive during a network interruption. */
  }
  await wait(10000);
}
