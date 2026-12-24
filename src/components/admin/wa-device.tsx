"use client";
import { useState, useEffect, useRef } from "react";
import "./wa-device.css";

async function api(body: object, signal: AbortSignal) {
  const res = await fetch("/api/v2/admin/affiliate/device", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Device access denied.");
  return data;
}
export function Device({
  bd,
  sync,
}: {
  bd: { id: string; name: string };
  sync: string;
}) {
  const [show, setShow] = useState(false),
    [run, retry] = useState(0),
    [step, setStep] = useState(0),
    [status, setStatus] = useState(""),
    [error, fail] = useState(""),
    [frame, setFrame] = useState("");
  const channel = useRef<RTCDataChannel | null>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const slot = ["AI agent", "Claude agent"].indexOf(bd.name);
  const label = ["Lisa", "Mika"][slot] || bd.name;
  const send = (v: object) => {
    if (channel.current?.readyState === "open")
      channel.current.send(JSON.stringify(v));
  };
  useEffect(() => {
    if (!show) return;
    const el = dialog.current!;
    el.showModal();
    const abort = new AbortController(),
      signal = abort.signal;
    let pc: RTCPeerConnection | undefined,
      clock: ReturnType<typeof setInterval> | undefined,
      url = "",
      last = Date.now(),
      finished = false;
    function stop(reason = "") {
      if (finished) return;
      finished = true;
      send({ type: "close" });
      channel.current = null;
      abort.abort();
      clearInterval(clock);
      pc?.close();
      if (url) URL.revokeObjectURL(url);
      setFrame("");
      if (reason) fail(reason);
    }
    setStep(0);
    setStatus("");
    fail("");
    setFrame("");
    const open = async () => {
      if (slot < 0) throw Error("No emulator assigned to this BD.");
      if (!window.RTCPeerConnection)
        throw Error("Open in a browser with WebRTC support.");
      const peer = (pc = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      }));
      const ch = (channel.current = peer.createDataChannel("device"));
      ch.binaryType = "arraybuffer";
      let parts: ArrayBuffer[] = [];
      ch.onmessage = (e) => {
        if (finished) return;
        last = Date.now();
        if (typeof e.data !== "string") {
          parts.push(e.data);
          return;
        }
        const data = JSON.parse(e.data);
        if (data.error) return stop(data.error);
        if (data.step) {
          setStep(data.step);
          setStatus(data.message);
        }
        if (data.frame) {
          const old = url;
          url = URL.createObjectURL(new Blob(parts, { type: "image/jpeg" }));
          parts = [];
          setFrame(url);
          if (old) URL.revokeObjectURL(old);
        }
      };
      ch.onclose = () =>
        stop("Device session ended. Open it again to reconnect.");
      ch.onopen = () => {
        last = Date.now();
        setStep(1);
        setStatus("Office PC online");
      };
      clock = setInterval(() => {
        if (ch.readyState === "open") {
          send({ type: "ping" });
          if (Date.now() - last > 16000) stop("Office PC stopped responding.");
        } else if (Date.now() - last > 42000)
          stop(
            "Office PC or device service unreachable. Check the computer and network.",
          );
      }, 4000);
      await peer.setLocalDescription(await peer.createOffer());
      await new Promise<void>((done) => {
        peer.onicecandidate = (e) => {
          if (!e.candidate) done();
        };
        setTimeout(done, 2500);
      });
      const { id } = await api(
        { action: "open", bd: bd.id, sdp: peer.localDescription?.sdp },
        signal,
      );
      while (!signal.aborted) {
        await new Promise((r) => setTimeout(r, 1700));
        const answer = await api({ action: "receive", id }, signal);
        if (answer.sdp) {
          setStatus("Connecting to office PC…");
          await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp });
          return;
        }
      }
    };
    open().catch((e) => stop(e.message || "Device unavailable."));
    return () => {
      stop();
      el.close();
    };
  }, [bd.id, slot, show, run]);
  function point(e: React.PointerEvent<HTMLImageElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) / r.width,
      y: (e.clientY - r.top) / r.height,
    };
  }
  return (
    <>
      <button
        type="button"
        className="rz-device-btn"
        onClick={() => setShow(true)}
      >
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          stroke="currentColor"
          fill="none"
          strokeWidth="2"
          aria-hidden
        >
          <rect x="5" y="2" width="14" height="20" rx="3" />
          <path d="M10 18h4" />
        </svg>
        Open Device
      </button>
      {show && (
        <dialog
          className="rz-device"
          ref={dialog}
          aria-label={label + " device"}
          onCancel={() => setShow(false)}
        >
          <div className="rz-head">
            <strong>{label} · Device</strong>
            <button
              type="button"
              aria-label="Close"
              onClick={() => setShow(false)}
            >
              ×
            </button>
          </div>
          <div className="rz-device-grid">
            <div className="rz-detail">
              <b>Device status</b>
              {[
                "Office PC",
                "LDPlayer",
                "Android",
                "WhatsApp Business",
                "Rezekii Sync",
              ].map((s, i) => (
                <div key={s} className="rz-line">
                  <span>{s}</span>
                  <strong>
                    {i === 4
                      ? sync
                      : error
                        ? "—"
                        : step > i
                          ? ["Online", "Installed", "Running", status][i]
                          : step === i
                            ? "Checking…"
                            : "—"}
                  </strong>
                </div>
              ))}
              <p aria-live="polite">
                {error ||
                  (!frame
                    ? status || "Contacting office PC…"
                    : "Tap or swipe the screen to control WhatsApp Business. Closing this view leaves the emulator running.")}
              </p>
              {error && slot >= 0 && (
                <button
                  type="button"
                  className="rz-device-btn"
                  onClick={() => retry((x) => x + 1)}
                >
                  Try again
                </button>
              )}
              <button
                type="button"
                className="rz-device-btn"
                onClick={() => setShow(false)}
              >
                Back to Chat
              </button>
            </div>
            <div className="rz-screen">
              {frame ? (
                <>
                  <img
                    alt={label + " WhatsApp Business"}
                    src={frame}
                    draggable={false}
                    onPointerDown={(e) => {
                      if (e.isPrimary && e.button === 0) {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        start.current = { ...point(e), id: e.pointerId };
                      }
                    }}
                    onPointerCancel={() => (start.current = null)}
                    onPointerUp={(e) => {
                      const p = start.current;
                      if (!p || e.pointerId !== p.id) return;
                      start.current = null;
                      const q = point(e);
                      send({
                        ...p,
                        type:
                          Math.hypot(p.x - q.x, p.y - q.y) > 0.025
                            ? "swipe"
                            : "tap",
                        u: q.x,
                        v: q.y,
                      });
                    }}
                  />
                  <button type="button" onClick={() => send({ type: "back" })}>
                    ‹ Android Back
                  </button>
                </>
              ) : (
                <span>
                  {error ? "Device unavailable" : "Waiting for device…"}
                </span>
              )}
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
