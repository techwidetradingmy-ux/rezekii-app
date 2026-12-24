import assert from "node:assert/strict";
import { instruction } from "./android.mjs";
import wrtc from "@roamhq/wrtc";
for (const type of ["shell", "text", "home", "open", "install", "adb"])
  assert.equal(instruction({ type, x: 0, y: 0 }, 900, 1600), null);
for (const x of [-1, 1, NaN, "0.5", Infinity])
  assert.equal(instruction({ type: "tap", x, y: 0 }, 900, 1600), null);
assert.deepEqual(instruction({ type: "tap", x: 0.5, y: 0.5 }, 900, 1600), [
  "input",
  "tap",
  "450",
  "800",
]);
assert.deepEqual(
  instruction({ type: "swipe", x: 0.5, y: 0.5, u: 0.5, v: 0.25 }, 900, 1600),
  ["input", "swipe", "450", "800", "450", "400", "350"],
);
assert.deepEqual(instruction({ type: "back" }, 900, 1600), [
  "input",
  "keyevent",
  "4",
]);
console.log("Input allowlist passed");
if (!process.argv.includes("--local-preview")) process.exit(0);
const pc = new wrtc.RTCPeerConnection();
const channel = pc.createDataChannel("device");
const deadline = setTimeout(() => {
  console.log("No frame", pc.connectionState, channel.readyState);
  process.exit(1);
}, 16000);
let n = 0;
channel.onmessage = (e) => {
  if (typeof e.data !== "string") {
    n += e.data.byteLength;
    return;
  }
  const data = JSON.parse(e.data);
  if (data.error) {
    console.error(data.error);
    process.exit(1);
  }
  if (data.frame) {
    assert.ok(n > 3000);
    console.log("Local WebRTC frame OK", n);
    clearTimeout(deadline);
    channel.close();
    pc.close();
    process.exit(0);
  }
};
await pc.setLocalDescription(await pc.createOffer());
await new Promise((r) => setTimeout(r, 500));
global.fetch = async (url, init) => {
  const b = JSON.parse(init.body);
  if (b.action === "poll")
    return Response.json({
      id: "mock",
      slot: Number(process.argv.at(-1)),
      expires: Date.now() + 30000,
      sdp: pc.localDescription.sdp,
    });
  await pc.setRemoteDescription({ type: "answer", sdp: b.sdp });
  return Response.json({ ok: true });
};
process.env.REZEKII_DEVICE_KEY = "local-test";
await import("./office.mjs");
