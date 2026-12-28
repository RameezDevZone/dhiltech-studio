// 📱 Phone studio: an Android phone on a USB cable. See it, tap it from here, record it, turn the
// recording into a reel. iPhone: upload a screen recording.
import { $, $$, api, app, esc, follow, lib, page, pictureUrl, press, sendFile, toast } from "./core.js";

/** A small picker of phone recordings and screens from the Library. */
export async function screenPicker(box, { value, onPick, stills = false, videos = true }) {
  const [phone, web] = await Promise.all([api("/assets?source=phone"), api("/assets?source=app")]);
  const list = [...phone, ...web].filter((a) => (a.kind === "video" && videos) || (a.kind === "image" && (stills || videos)));
  box.innerHTML = `<select><option value="">None</option>${list.slice(0, 120).map((a) => `<option value="${esc(a.id)}" ${a.id === value ? "selected" : ""}>${a.kind === "video" ? "🎞" : "🖼"} ${esc(a.title)}</option>`).join("")}</select>`;
  if (value && !list.some((a) => a.id === value)) $("select", box).insertAdjacentHTML("beforeend", `<option selected value="${esc(value)}">${esc(value.split("/").pop())}</option>`);
  $("select", box).onchange = (e) => onPick(e.target.value || null);
}

let st = null;
let serial = null;
let live = false;
let flow = null; // {steps, last} while taps are being remembered
let clip = null;

const dev = () => st?.devices.find((d) => d.serial === serial && d.state === "device");

export async function renderPhone() {
  st = await api("/phone");
  if (!dev()) serial = st.devices.find((d) => d.state === "device")?.serial || null;
  const d = dev();
  const clips = (await api("/assets?source=phone")).filter((a) => a.kind === "video");
  clip = clips.some((c) => c.id === clip) ? clip : clips[0]?.id || null;
  $("#phoneBody").innerHTML = `
    <div class="bar"><h2>Phone studio</h2><span class="grow"></span>${st.devices.length > 1 ? `<select id="phDev">${st.devices.map((x) => `<option value="${esc(x.serial)}" ${x.serial === serial ? "selected" : ""}>${esc(x.model || x.serial)}</option>`).join("")}</select>` : ""}<button class="ghost" id="phAgain">↻ Look again</button></div>
    ${st.help || st.devices.some((x) => x.help) ? `<div class="checks">${[st.help, ...st.devices.map((x) => x.help)].filter(Boolean).map((h) => `<div class="w">${esc(h)}</div>`).join("")}</div>` : ""}
    <div class="phone-duo"><div><div class="phone-live" id="phLive"><div class="none">${d ? "Connecting to the screen…" : "Plug in an Android phone with a USB cable."}</div></div>
        <div class="inline" style="margin-top:10px;justify-content:center">${[["back", "◁"], ["home", "○"], ["recents", "▢"]].map(([k, l]) => `<button class="ghost sm" data-key="${k}" title="${k}" ${d ? "" : "disabled"}>${l}</button>`).join("")}</div>
        <div class="inline" style="margin-top:8px"><input id="phText" class="grow" placeholder="Type on the phone" maxlength="200" ${d ? "" : "disabled"}><button class="ghost sm" id="phType" ${d ? "" : "disabled"}>Type</button></div></div>
      <div>
        ${d ? `<p><b>${esc(d.model || d.serial)}</b> <span class="hint">Android ${esc(d.android)} · ${d.width}×${d.height} · ${st.appId ? (d.appInstalled ? `${esc(app.name)} is installed` : `${esc(app.name)} isn't installed on it`) : "add the Android package in All apps → Edit"}</span></p>` : ""}
        <div class="panel"><h3>● Record</h3>
          <div class="inline"><label>For <select id="phSec">${[10, 15, 20, 30, 60, 120, 300].map((s) => `<option value="${s}" ${s === 20 ? "selected" : ""}>${s < 60 ? `${s} s` : `${s / 60} min`}</option>`).join("")}</select></label><input id="phTitle" class="grow" placeholder="Name, e.g. First game" maxlength="80"></div>
          <label class="check"><input type="checkbox" id="phOpen" ${d?.appInstalled ? "checked" : "disabled"}> Open ${esc(app.name)} first</label>
          <label class="check"><input type="checkbox" id="phBar" checked> Clean status bar while recording (full battery, no notifications)</label>
          <label class="field"><span>Play a saved flow while recording</span><select id="phFlow"><option value="">No: I'll tap myself</option>${st.flows.map((f) => `<option value="${esc(f.id)}">${esc(f.name)} (${f.steps.length} steps)</option>`).join("")}</select></label>
          <div class="bar"><button id="phRec" ${d ? "" : "disabled"}>● Record</button><button id="phStop" class="danger" ${st.recording ? "" : "disabled"}>■ Stop</button><button class="ghost" id="phShot" ${d ? "" : "disabled"}>📸 Screenshot</button></div>
          <div class="log" id="phLog" hidden></div>
          <p class="hint">Use a test account: whatever is on the screen ends up in the video. No sound is recorded; the reel gets the Studio's own music.</p></div>
        <details class="panel" ${flow ? "open" : ""}><summary><b>Flows: tap once, film as often as you like</b></summary>
          <p class="hint">Remember my taps, then tap through the app on the picture. Later the Studio repeats them at the same pace while it records.</p>
          <div class="inline">${flow ? `<b>${flow.steps.length} steps remembered</b><input id="phFlowName" placeholder="Name, e.g. Start a game"><button class="sm" id="phFlowSave">💾 Save</button><button class="ghost sm" id="phFlowDrop">Forget</button>` : `<button class="ghost sm" id="phFlowGo" ${d ? "" : "disabled"}>⏺ Remember my taps</button>`}</div>
          ${st.flows.map((f) => `<div class="inline" style="margin-top:6px"><span>${esc(f.name)}</span><button class="ghost sm" data-delflow="${esc(f.id)}">Delete</button></div>`).join("")}</details>
        <details class="panel"><summary><b>Files: from the phone, or an iPhone recording</b></summary>
          <p class="hint">iPhone: record the screen from Control Centre, then upload the file here. Location and other hidden data are removed.</p>
          <div class="inline"><label class="btn-link">⬆ Upload a screen recording <input type="file" accept="video/*" id="phUp" hidden></label><button class="ghost sm" id="phRoll" ${d ? "" : "disabled"}>Show the phone's camera roll</button></div><div id="phFiles"></div></details>
      </div></div>
    <h3>Make a reel from a recording</h3>
    ${clips.length ? `<div class="panel"><div class="phone-duo"><div><video id="prClip" src="${lib(clip)}#t=0.5" controls preload="metadata" style="width:100%;border-radius:16px"></video></div><div>
      <label class="field"><span>Recording</span><select id="prPick">${clips.map((c) => `<option value="${esc(c.id)}" ${c.id === clip ? "selected" : ""}>${esc(c.title)}</option>`).join("")}</select></label>
      <label class="field"><span>First line people see</span><input id="prHook" maxlength="70" placeholder="e.g. No internet? Still playing."></label>
      <label class="field"><span>Words over the recording, one per line (up to 5)</span><textarea id="prPoints" rows="4" style="min-height:0"></textarea></label>
      <label class="field"><span>Caption</span><textarea id="prCap" rows="3" style="min-height:0"></textarea></label>
      <div class="inline"><label>Shape <select id="prShape"><option value="9:16">Tall (Reels, Shorts)</option><option value="1:1">Square</option><option value="16:9">Wide</option></select></label><label>Music <select id="prMusic"><option value="">None</option><option value="bright">Bright</option><option value="warm">Warm</option><option value="curious">Curious</option><option value="playful">Playful</option></select></label><span class="grow"></span><button id="prGo">🎬 Make the reel</button></div>
      <div class="log" id="prLog" hidden></div></div></div></div>` : `<p class="hint">Record something first, or upload a recording.</p>`}`;
  wire();
  if (d && !live) loop();
}

/** The live picture: one screenshot after another, only while this tab is open and visible. */
async function loop() {
  live = true;
  let misses = 0;
  while ($("#phone").classList.contains("on") && dev()) {
    if (document.visibilityState === "visible") {
      try {
        const url = await pictureUrl(`/phone/frame?serial=${encodeURIComponent(serial)}`);
        const box = $("#phLive");
        let img = $("img", box);
        if (!img) {
          box.innerHTML = `<img alt="The phone's screen" draggable="false">`;
          img = $("img", box);
          touch(img);
        }
        const old = img.src;
        img.src = url;
        if (old) setTimeout(() => URL.revokeObjectURL(old), 500);
        misses = 0;
      } catch (e) {
        misses += 1;
        if (misses > 3) {
          $("#phLive").innerHTML = `<div class="none">${esc(e.message)}</div>`;
          break;
        }
      }
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  live = false;
}

async function act(step) {
  if (flow) {
    const now = Date.now();
    flow.steps.push({ ...step, after: Math.min(30000, flow.last ? now - flow.last : 500) });
    flow.last = now;
  }
  await api("/phone/act", { method: "POST", body: { serial, step } }).catch((e) => toast(e.message, 6000));
}
function touch(img) {
  const at = (e) => {
    const r = img.getBoundingClientRect();
    return { x: Math.round(((e.clientX - r.left) / r.width) * img.naturalWidth), y: Math.round(((e.clientY - r.top) / r.height) * img.naturalHeight) };
  };
  let from = null;
  img.onpointerdown = (e) => {
    e.preventDefault();
    img.setPointerCapture(e.pointerId);
    from = { ...at(e), t: Date.now() };
  };
  img.onpointerup = (e) => {
    if (!from) return;
    const to = at(e);
    const ms = Date.now() - from.t;
    const far = Math.hypot(to.x - from.x, to.y - from.y) > img.naturalWidth * 0.03;
    act(far || ms > 500 ? { type: "swipe", x: from.x, y: from.y, x2: to.x, y2: to.y, ms: Math.max(120, Math.min(2000, ms)) } : { type: "tap", x: from.x, y: from.y });
    from = null;
  };
}

function wire() {
  const on = (sel, fn) => $(sel) && ($(sel).onclick = fn);
  if ($("#phDev")) $("#phDev").onchange = () => ((serial = $("#phDev").value), renderPhone());
  on("#phAgain", renderPhone);
  $$("[data-key]").forEach((b) => (b.onclick = () => act({ type: "key", key: b.dataset.key })));
  on("#phType", async () => ($("#phText").value && (await act({ type: "text", text: $("#phText").value })), ($("#phText").value = "")));
  on("#phShot", (e) => press(e.target, async () => toast(`Saved: ${(await api("/phone/screenshot", { method: "POST", body: { serial, title: $("#phTitle").value } })).title}. It's in the Library.`)));
  on("#phRec", (e) => press(e.target, async () => {
    const job = await api("/phone/record", { method: "POST", body: { serial, seconds: Number($("#phSec").value), title: $("#phTitle").value, flow: $("#phFlow").value || undefined, statusBar: $("#phBar").checked, open: $("#phOpen").checked } });
    $("#phStop").disabled = false;
    const r = await follow(job, $("#phLog"));
    clip = r.id;
    toast(`Recorded ${r.seconds.toFixed(0)} s ✓`);
    renderPhone();
  }, "● Recording…"));
  on("#phStop", (e) => press(e.target, () => api("/phone/stop", { method: "POST", body: {} }), "Stopping…"));
  on("#phFlowGo", () => ((flow = { steps: [], last: 0 }), renderPhone()));
  on("#phFlowDrop", () => ((flow = null), renderPhone()));
  on("#phFlowSave", (e) => press(e.target, async () => {
    const d = dev();
    await api("/phone/flows", { method: "PUT", body: { name: $("#phFlowName").value, steps: flow.steps, width: d?.width, height: d?.height } });
    flow = null;
    toast("Flow saved ✓");
    renderPhone();
  }));
  $$("[data-delflow]").forEach((b) => (b.onclick = async () => confirm("Delete this flow?") && (await api(`/phone/flows/${b.dataset.delflow}`, { method: "DELETE" }), renderPhone())));
  $("#phUp").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    toast("Uploading and cleaning the clip…", 60000);
    try {
      const r = await sendFile(`/phone/upload?kind=screen&title=${encodeURIComponent(f.name.replace(/\.[^.]+$/, ""))}`, f);
      clip = r.id;
      toast("Added ✓");
      renderPhone();
    } catch (err) {
      toast(err.message, 8000);
    }
  };
  on("#phRoll", (e) => press(e.target, async () => {
    const { files } = await api(`/phone/camera?serial=${encodeURIComponent(serial)}`);
    $("#phFiles").innerHTML = files.length ? files.map((f) => `<div class="inline" style="margin-top:6px"><code>${esc(f.name || f)}</code><button class="ghost sm" data-get="${esc(f.name || f)}">Bring it in</button></div>`).join("") : `<p class="hint">Nothing in the camera roll.</p>`;
    $$("[data-get]").forEach((b) => (b.onclick = () => press(b, async () => {
      await follow(await api("/phone/import", { method: "POST", body: { serial, name: b.dataset.get } }));
      toast("In the Library ✓");
    })));
  }));
  if (!$("#prGo")) return;
  $("#prPick").onchange = () => ((clip = $("#prPick").value), ($("#prClip").src = `${lib(clip)}#t=0.5`));
  $("#prGo").onclick = (e) => press(e.target, async () => {
    const r = await follow(await api("/phone/promo", { method: "POST", body: { clip, hook: $("#prHook").value, points: $("#prPoints").value.split("\n"), caption: $("#prCap").value, format: $("#prShape").value, music: $("#prMusic").value || undefined } }), $("#prLog"));
    toast("Draft saved ✓");
    page.openPost(r.postId);
  }, "⏳ Rendering…");
}
