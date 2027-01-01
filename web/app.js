// Dhil Tech Studio review page: the calendar, posts, library, plan, search, results, comments,
// reviews and settings of the app chosen on top. The new tabs are in studio.js. Plain JS, no build step.
import { $, api, app, esc, has, ICON, lib, localStorageGet, localStorageSet, net, page, pageFor, PLATFORMS, sendFile, toast } from "./core.js";
import { renderApps, renderPhone, renderPosters, renderSeo, renderStore, renderUgc } from "./studio.js";
import { renderAds } from "./ads.js";
import { renderFinance } from "./finance.js";

$("#logout").onclick = async () => {
  await fetch("/api/logout", { method: "POST" });
  location.href = "/login.html";
};

// ── Tabs ──────────────────────────────────────────────────────────────────
let tab = localStorageGet("studio:tab") || "calendar";
const VIEWS = { apps: renderApps, finance: renderFinance, ads: renderAds, calendar: renderWeek, queue: renderQueue, content: renderContent, challenges: renderChallenges, plan: renderPlan, posters: renderPosters, ugc: renderUgc, phone: renderPhone, library: renderLibrary, photos: renderPeople, store: renderStore, seo: renderSeo, search: renderSearch, results: renderResults, comments: renderComments, reviews: renderReviews, connections: renderConnections, settings: renderSettings };
const tabButton = (name) => $(`#tabs button[data-tab="${name}"]`);
function showTab(name) {
  // A tab the app doesn't have (or no app chosen yet) falls back to one it does.
  if (!VIEWS[name] || !tabButton(name) || tabButton(name).hidden) name = app.id ? "calendar" : "apps";
  const left = tab !== name;
  tab = name;
  localStorageSet("studio:tab", name);
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("on", v.id === name));
  if (left) document.dispatchEvent(new CustomEvent("studio:tab", { detail: name }));
  Promise.resolve(VIEWS[name]()).catch((e) => toast(e.message, 8000));
}
document.querySelectorAll("#tabs button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

// ── Shared bits ───────────────────────────────────────────────────────────
function thumb(post) {
  const a = (post.assets || []).find((x) => /\.(png|jpe?g)$/i.test(x.id) && x.role !== "story") || (post.assets || []).find((x) => x.cover) || (post.assets || [])[0];
  if (!a) return `<div class="ph">💡 Idea<br>${esc((post.brief || "").slice(0, 70))}${post.brief?.length > 70 ? "…" : ""}</div>`;
  if (/\.mp4$/i.test(a.id)) return a.cover ? `<img src="${lib(a.cover)}" alt="">` : `<video src="${lib(a.id)}" muted preload="metadata"></video>`;
  return `<img src="${lib(a.id)}" alt="" loading="lazy">`;
}
// ── 💬 Share to WhatsApp ──
// WhatsApp has no API for Status or Channels, so this hands the phone's share sheet the
// file(s) + caption: pick WhatsApp there, then My status, the Channel or a chat. The
// caption is copied as well, for when WhatsApp leaves it out (it often does for videos).
// Same gate as publishing: the server only shares approved posts.
const shareable = (p) => !!p.approvedAt && !["idea", "draft", "rejected"].includes(p.status) && !!p.assets?.length;
const shareFiles = new Map();
const TYPE = { mp4: "video/mp4", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

async function shareToWhatsApp(btn, key, load, onShared) {
  btn.dataset.label ||= btn.textContent;
  let item = shareFiles.get(key);
  let again = false;
  btn.disabled = true;
  try {
    if (!item) {
      btn.textContent = "⏳";
      const { files, caption } = await load();
      const list = await Promise.all(
        files.map(async (id) => {
          const res = await fetch(lib(id));
          if (!res.ok) throw new Error(`Couldn't load ${id.split("/").pop()}`);
          const name = id.split("/").pop();
          return new File([await res.blob()], name, { type: TYPE[name.split(".").pop().toLowerCase()] || "application/octet-stream" });
        }),
      );
      item = { files: list, caption };
      shareFiles.set(key, item);
    }
    if (item.caption) await navigator.clipboard?.writeText(item.caption).catch(() => {});
    if (!navigator.canShare?.({ files: item.files })) {
      for (const f of item.files) {
        const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(f), download: f.name });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
      toast(`This browser can't open the share sheet: files downloaded${item.caption ? " and caption copied" : ""}. Open Studio on your phone for one-tap sharing.`, 8000);
      return;
    }
    await navigator.share({ files: item.files, ...(item.caption ? { text: item.caption } : {}) });
    shareFiles.delete(key);
    toast(item.caption ? "Shared. The caption is copied too: paste it if WhatsApp left it out." : "Shared (no caption: this file isn't part of an approved post).", 6000);
    if (onShared) await onShared();
  } catch (e) {
    if (e.name === "AbortError") return; // closed the share sheet
    // A big reel can take longer to load than the tap allows the share sheet to open.
    if (e.name === "NotAllowedError" && item) again = true;
    else toast(e.message, 6000);
  } finally {
    btn.textContent = again ? "📤 Tap again" : btn.dataset.label;
    btn.disabled = false;
  }
}
const sharePost = (btn, id) =>
  shareToWhatsApp(btn, `post:${id}`, () => api(`/posts/${id}/share`), async () => {
    await api(`/posts/${id}/shared`, { method: "POST" }).catch(() => {});
    refresh();
  });
const shareAsset = (btn, id) => shareToWhatsApp(btn, `asset:${id}`, () => api(`/assets/share?id=${encodeURIComponent(id)}`));

const statusChip = (s) => `<span class="st ${s}">${s.replace("_", " ")}</span>`;
// Everything is meant to be public: YouTube keeps API uploads private until Google's audit passes.
const ytPrivate = (p) => p.results?.youtube?.status === "posted" && p.results.youtube.privacy && p.results.youtube.privacy !== "public";
const flags = (p) => `${ytPrivate(p) ? `<span class="st failed" title="YouTube kept this video ${esc(p.results.youtube.privacy)}: open the post → Make public">⚠️ Private on YouTube</span>` : ""}${p.held ? `<span class="st draft" title="${esc(p.held.reason)}">⏸ waits for its page</span>` : ""}`;
const plats = (p) => p.platforms.map((x) => `<span title="${x}">${ICON[x]}</span>`).join("");
const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "no time");

// ── Calendar ──────────────────────────────────────────────────────────────
let weekStart = mondayOf(new Date());
function mondayOf(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

async function renderWeek() {
  const seq = (renderWeek.seq = (renderWeek.seq || 0) + 1);
  const end = new Date(weekStart);
  end.setDate(end.getDate() + 7);
  $("#weekLabel").textContent = `${weekStart.toLocaleDateString([], { day: "numeric", month: "short" })} – ${new Date(end - 86400000).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}`;
  const [posts, daysInfo] = await Promise.all([api(`/posts?from=${new Date(weekStart - 86400000).toISOString()}&to=${new Date(end.getTime() + 86400000).toISOString()}`), api("/days").catch(() => null)]);
  if (seq !== renderWeek.seq) return; // moved to another week meanwhile
  const today = ymd(new Date());
  const special = (key) => (daysInfo?.upcoming?.days || []).filter((x) => x.date === key);
  let html = "";
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    const key = ymd(d);
    const items = posts.filter((p) => p.date && ymd(new Date(p.date)) === key);
    html += `<div class="day ${key === today ? "today" : ""}"><h4>${d.toLocaleDateString([], { weekday: "short", day: "numeric" })} ${key >= today ? `<button class="ghost sm planday" data-planday="${key}" title="✨ Plan this day: type what you want that day and the Studio replans it (approved posts stay)">✨</button>` : ""}</h4>
      ${special(key).map((x) => `<div class="hint daychip" title="${esc(x.note)}">🎉 ${esc(x.name)}${x.tier === "major" && has("content") ? (x.plan ? (x.plan.skipped ? " · no banner" : ` · banner ${esc(x.plan.status)}`) : " · <b>plan its banner</b>") : ""}</div>`).join("")}
      ${items.map((p) => `<div class="card" data-id="${p.id}">${thumb(p)}<div class="t">${esc(p.title)}</div><div class="meta">${statusChip(p.status)} ${flags(p)} <span>${timeOf(p.date)}</span> ${plats(p)}${shareable(p) ? `<button class="ghost share" data-share="${p.id}" title="Share to WhatsApp (Status, Channel or a chat)">💬${p.results?.whatsapp?.status === "posted" ? " ✓" : ""}</button>` : ""}${p.status === "idea" && !p.assets?.length ? `<button class="ghost makeone" data-make="${p.id}" title="✨ Make this post: the Studio makes it from its brief, with nothing more to answer">✨</button>` : ""}</div></div>`).join("") || `<div class="hint">Nothing planned</div>`}
    </div>`;
  }
  $("#week").innerHTML = html;
  $("#week").querySelectorAll(".card").forEach((c) => c.addEventListener("click", () => openFromCalendar(c.dataset.id)));
  $("#week").querySelectorAll("[data-planday]").forEach((b) => b.addEventListener("click", () => openPlanDay(b.dataset.planday)));
  $("#week").querySelectorAll("[data-share]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      sharePost(b, b.dataset.share);
    }),
  );
  $("#week").querySelectorAll("[data-make]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      makeOnePost(b.dataset.make, b);
    }),
  );
}
$("#prevWeek").onclick = () => (weekStart.setDate(weekStart.getDate() - 7), renderWeek());
$("#nextWeek").onclick = () => (weekStart.setDate(weekStart.getDate() + 7), renderWeek());
$("#planIdeas").onclick = async () => {
  try {
    const r = await api("/plan-week", { method: "POST", body: { start: ymd(weekStart) } });
    toast(r.created.length ? `Planned ${r.created.length} idea slots. Ask Claude to fill them.` : "Every day this week already has something.");
    renderWeek();
  } catch (e) {
    toast(e.message);
  }
};
$("#planWeek").onclick = async () => {
  try {
    const job = await api("/make-week", { method: "POST", body: { start: ymd(weekStart) } });
    watchMakeWeek(job.id);
  } catch (e) {
    if (e.data?.code === "make_week_running") return watchMakeWeek(e.data.job);
    toast(e.message, 8000);
  }
};

// Shows the make-week job's progress, refreshing the calendar as each draft lands.
async function watchMakeWeek(id) {
  if (watchMakeWeek.id === id) return;
  watchMakeWeek.id = id;
  const btn = $("#planWeek");
  btn.disabled = true;
  btn.textContent = "⏳ Making posts…";
  $("#weekLog").hidden = false;
  let shown = 0;
  try {
    for (;;) {
      const j = await api(`/jobs/${id}`);
      $("#weekLog").textContent = j.log.join("\n") + (j.status === "failed" ? `\n✗ ${j.error}` : "");
      $("#weekLog").scrollTop = $("#weekLog").scrollHeight;
      const drafts = j.log.filter((l) => /draft saved/.test(l)).length;
      if (drafts !== shown) (shown = drafts), renderWeek();
      if (j.status !== "running") {
        const r = j.result;
        toast(j.status === "done" ? `✨ ${r.made.length} post(s) made${r.failed.length ? `, ${r.failed.length} not made (see the log)` : ""}. Review and approve them.` : `Making posts failed: ${j.error}`, 8000);
        renderWeek();
        break;
      }
      await new Promise((r) => setTimeout(r, 2500));
    }
  } catch (e) {
    toast(e.message, 6000);
  } finally {
    watchMakeWeek.id = null;
    btn.disabled = false;
    btn.textContent = "✨ Make this week's posts";
  }
}
// ✨ Make this post: one idea the week's run didn't get through. Same brief, nothing asked;
// the week's log panel shows it being made, and the Calendar refreshes when the draft lands.
async function makeOnePost(id, btn) {
  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳";
  }
  try {
    let job;
    try {
      job = await api(`/posts/${id}/make`, { method: "POST", body: {} });
    } catch (e) {
      if (e.data?.code !== "make_running") throw e;
      if (e.data.job?.startsWith("make-week")) return watchMakeWeek(e.data.job);
      job = { id: e.data.job };
    }
    $("#weekLog").hidden = false;
    for (;;) {
      const j = await api(`/jobs/${job.id}`);
      $("#weekLog").textContent = j.log.join("\n") + (j.status === "failed" ? `\n✗ ${j.error}` : "");
      $("#weekLog").scrollTop = $("#weekLog").scrollHeight;
      if (j.status !== "running") {
        toast(j.status === "done" ? `✨ "${j.result.title}" made${j.result.ok ? "" : " — but the copy check found problems"}. Review it before approving.` : `Not made: ${j.error}`, 8000);
        break;
      }
      await new Promise((r) => setTimeout(r, 2500));
    }
  } catch (e) {
    toast(e.message, 8000);
  } finally {
    renderWeek();
  }
}

// Reopened the page while a week was being made: pick its progress up again.
const resumeWeek = () => api("/jobs")
  .then((list) => list.find((j) => j.kind === "make-week" && j.status === "running"))
  .then((j) => j && watchMakeWeek(j.id))
  .catch(() => {});

// ── Queue ─────────────────────────────────────────────────────────────────
async function renderQueue() {
  const f = $("#statusFilter").value;
  const groups = { needs: ["idea", "draft"], approved: ["approved", "publishing"], posted: ["posted"], problem: ["failed", "partly_posted"], rejected: ["rejected"] };
  const posts = (await api("/posts")).filter((p) => !f || groups[f].includes(p.status));
  $("#queueList").innerHTML =
    posts
      .map(
        (p) => `<div class="row" data-id="${p.id}">${thumb(p).replace('class="ph"', 'class="ph" style="width:64px;height:80px;font-size:9px"')}
      <div class="grow"><b>${esc(p.title)}</b><div class="hint">${p.date ? new Date(p.date).toLocaleString() : "no date"} · ${plats(p)} · ${esc(p.kind)} · ${esc(p.captionLang)}</div></div>
      ${p.checks && !p.checks.ok ? `<span class="st failed">${p.checks.errors.length} problem(s)</span>` : ""}${statusChip(p.status)}</div>`,
      )
      .join("") || `<p class="hint">Nothing here.</p>`;
  $("#queueList").querySelectorAll(".row").forEach((r) => r.addEventListener("click", () => openWithNav(r.dataset.id, posts)));
}
$("#statusFilter").onchange = renderQueue;

// ── Post drawer ───────────────────────────────────────────────────────────
function localInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${ymd(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// ‹ › in the drawer: the posts around the open one, as they were when it was opened (so approving
// one in a filtered Queue doesn't lose your place). Calendar: every dated post in time order,
// across weeks; Queue: the list on screen; opened from anywhere else: no arrows.
let drawerNav = [];
let drawerId = null;
let drawerDate = null;
let drawerSeq = 0;
let drawerDirty = () => false;

function closeDrawer() {
  drawerSeq += 1; // a post still loading must not reopen it
  $("#drawer").hidden = true;
}
function renderDrawerNav() {
  const i = drawerNav.findIndex((p) => p.id === drawerId);
  for (const [sel, p, word] of [["#prevPost", drawerNav[i - 1], "Previous"], ["#nextPost", i < 0 ? null : drawerNav[i + 1], "Next"]]) {
    $(sel).hidden = i < 0;
    $(sel).disabled = !p;
    $(sel).title = p ? `${word}: ${p.title}` : "";
  }
  $("#drawerWhen").textContent = drawerDate ? `${new Date(drawerDate).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} · ${timeOf(drawerDate)}` : "No date";
}
async function openWithNav(id, list) {
  drawerNav = list;
  try {
    await openPost(id);
  } catch (e) {
    toast(e.message, 6000);
  }
}
async function openFromCalendar(id) {
  const all = api("/posts").catch(() => []);
  await openWithNav(id, []);
  const list = (await all).filter((p) => p.date);
  if (drawerId !== id || $("#drawer").hidden) return;
  drawerNav = list;
  renderDrawerNav();
}
async function stepPost(delta) {
  const i = drawerNav.findIndex((p) => p.id === drawerId);
  const to = i < 0 ? null : drawerNav[i + delta];
  if (!to) return;
  if (drawerDirty() && !confirm("You have changes here that aren't saved. Leave them and move on?")) return;
  try {
    if (!(await openPost(to.id))) return;
  } catch (e) {
    return toast(e.message, 6000);
  }
  $(".drawer-inner").scrollTop = 0;
  // The Calendar behind follows, so closing leaves you on this post's week.
  const week = drawerDate && mondayOf(new Date(drawerDate));
  if (tab === "calendar" && week && ymd(week) !== ymd(weekStart)) {
    weekStart = week;
    renderWeek();
  }
}
// After an action: redraw the post, unless you closed it or moved to another one meanwhile.
const reopenPost = async (id) => {
  if (!$("#drawer").hidden && drawerId === id) await openPost(id);
};

/** Opens (or redraws) a post in the drawer; false when another one was asked for meanwhile. */
async function openPost(id) {
  const seq = (drawerSeq += 1);
  const [{ post, captions, autoCaptions = captions, assetInfo = {} }, partnerInfo] = await Promise.all([api(`/posts/${id}`), api("/partners").catch(() => ({ collab: [] }))]);
  if (seq !== drawerSeq) return false;
  drawerId = id;
  drawerDate = post.date;
  const c = post.captions?.default || {};
  const editable = !["publishing", "posted"].includes(post.status);
  const checks = post.checks;
  const ROLE_LABEL = { main: "Main picture", slide: "Carousel slide", story: "Story (9:16)", thumb: "Thumbnail", poll: "📊 Story poll (by hand)" };
  const pollAsset = (post.assets || []).find((a) => a.role === "poll");
  const ACTION_LABEL = { answer: "Comment an answer", save: "Save it", follow: "Follow the series", try: `Try ${app.name}`, read: "Read the article", share: "Share with your child" };
  const assets = (post.assets || [])
    .map((a, i) => {
      const info = assetInfo[a.id] || {};
      const video = /\.(mp4|webm|mov)$/i.test(a.id);
      const badges = [info.external ? `<span class="st">your file</span>` : "", info.aiEdited ? `<span class="st draft">AI-edited</span>` : "", a.corrected ? `<span class="st approved" title="${esc(a.corrected)}">✨ corrected</span>` : ""].join("");
      const roleCtl = editable && !video && a.role !== "poll"
        ? `<select data-role="${i}" title="How this file is used">${["main", "slide", "story"].map((r) => `<option value="${r}" ${a.role === r ? "selected" : ""}>${ROLE_LABEL[r]}</option>`).join("")}</select>`
        : `<span>${esc(ROLE_LABEL[a.role] || a.role || "")}</span>`;
      return `<figure class="pa">
        <div class="pa-media" data-view="${i}" title="Click to view full size">${video ? `<video src="${lib(a.id)}#t=0.8" muted preload="metadata"></video><span class="play">▶</span>` : `<img src="${lib(a.id)}" alt="">`}</div>
        <figcaption><span>${i + 1}. ${esc(a.format || "")} ${esc(a.lang || "")}</span>${roleCtl}${badges}</figcaption>
        ${editable ? `<div class="pa-tools">
          <button class="ghost" data-move="${i}" data-d="-1" title="Move left" ${i === 0 ? "disabled" : ""}>◀</button>
          <button class="ghost" data-move="${i}" data-d="1" title="Move right" ${i === post.assets.length - 1 ? "disabled" : ""}>▶</button>
          <button class="ghost" data-fix="${i}" title="Ask the AI to correct it">✨ Correct</button>
          ${info.canUndo ? `<button class="ghost" data-undo="${i}" title="Back to the previous version">↩︎</button>` : ""}
          <button class="danger" data-remove="${i}" title="Remove from this post (the file stays in the library)">🗑</button>
        </div>` : ""}
      </figure>`;
    })
    .join("") +
    (editable ? `<label class="pa pa-add" title="Add your own picture or video"><input type="file" id="aUpload" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" multiple hidden><span>➕</span><b>Add your own<br>picture or video</b><small>JPEG, PNG, WebP, MP4, MOV</small></label>` : "");
  const results = Object.entries(post.results || {})
    .map(([p, r]) => `<div>${ICON[p] || ""} <b>${p}</b>: ${statusChip(r.status)} ${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">open ↗</a>` : ""} ${r.error ? `<span class="hint">${esc(r.error)}</span>` : ""} ${r.note ? `<span class="hint">${esc(r.note)}</span>` : ""}</div>`)
    .join("");
  // 📲 Delivery to the owner's own phones (Settings → WhatsApp), newest message per person.
  const PHONE_ST = { sent: "⏳ sent", delivered: "✓ delivered", read: "✓✓ read", failed: "✗ not delivered" };
  const phones = (post.phoneDelivery || [])
    .map((d) => `<div>📲 <b>${esc(d.name)}</b>: ${PHONE_ST[d.status] || esc(d.status)}${d.kind === "template" ? " (fallback template: reply to get the caption)" : ""} ${d.error ? `<span class="hint">${esc(d.error)}</span>` : ""}</div>`)
    .join("");

  const xByHand = post.results?.x?.status === "by_hand";
  $("#drawerBody").innerHTML = `
    <div class="bar"><h2>${esc(post.title)}</h2>${statusChip(post.status)}</div>
    ${post.action || post.series ? `<div class="chips" style="margin:4px 0">${post.action ? `<span class="chip" title="This post's one ask">🎯 ${esc(ACTION_LABEL[post.action] || post.action)}</span>` : ""}${post.series ? `<span class="chip" title="A numbered series gives people a reason to follow">🔁 ${esc(post.series.name)} #${esc(post.series.number)}</span>` : ""}</div>` : ""}
    ${post.brief ? `<p class="hint">${esc(post.brief)}</p>` : ""}
    ${post.held ? `<div class="checks"><div class="w">⏸ ${esc(post.held.reason)}</div></div>` : ""}
    ${ytPrivate(post) ? `<div class="checks"><div class="w">⚠️ YouTube kept this video <b>${esc(post.results.youtube.privacy)}</b>. Google keeps API uploads private until the Studio's project passes the YouTube API audit. <button class="sm" id="aYtPublic">🌍 Make public</button></div></div>` : ""}
    <div class="assets">${post.assets?.length || editable ? assets : `<div class="ph" style="width:240px">No poster or video yet — ✨ Make this post below, or ask Claude:<br><code>/promo ${esc(post.id)}</code></div>`}</div>
    ${!post.assets?.length && editable ? `<p class="hint">No poster or video yet: ✨ Make this post (the Studio makes it from the brief), ask Claude (<code>/promo ${esc(post.id)}</code>), or add your own.</p>` : ""}
    <div class="two">
      <div>
        <label class="field"><span>When</span><input type="datetime-local" id="fDate" value="${localInput(post.date)}" ${editable ? "" : "disabled"}></label>
        <div class="field"><span>Platforms</span><div class="platforms">${PLATFORMS.map((p) => `<label><input type="checkbox" value="${p}" ${post.platforms.includes(p) ? "checked" : ""} ${editable ? "" : "disabled"}> ${ICON[p]} ${p}</label>`).join("")}</div></div>
        <label class="field"><span>Caption language</span><select id="fLang" ${editable ? "" : "disabled"}>${["both", "en", "ml"].map((l) => `<option value="${l}" ${post.captionLang === l ? "selected" : ""}>${{ both: "Malayalam + English", en: "English", ml: "Malayalam" }[l]}</option>`).join("")}</select></label>
        <label class="field"><span>Caption (English)</span><textarea id="fEn" ${editable ? "" : "disabled"}>${esc(c.en || "")}</textarea></label>
        <label class="field"><span>Caption (Malayalam)</span><textarea id="fMl" ${editable ? "" : "disabled"}>${esc(c.ml || "")}</textarea></label>
        <label class="field"><span>Hashtags <span class="hint">(most specific first; the Studio adds #${esc(app.hashtag)} and fills each platform with tags from the post: see the previews)</span></span><input id="fTags" value="${esc((post.hashtags || []).join(" "))}" ${editable ? "" : "disabled"}></label>
        <label class="field"><span><input type="checkbox" id="fAi" ${post.aiPresenter ? "checked" : ""} ${editable ? "" : "disabled"}> Uses an AI presenter (adds the disclosure)</span></label>
        <label class="field"><span><input type="checkbox" id="fAiVoice" ${post.aiVoice ? "checked" : ""} ${editable ? "" : "disabled"}> Uses an AI-generated voice (adds the disclosure)</span></label>
        <label class="field"><span>Was anyone paid or given something for this?</span><select id="fDisclosure" ${editable ? "" : "disabled"}>${[["", "No"], ["team", "Our own team is in it (says so)"], ["paid", "Paid creator (adds #ad)"], ["gifted", "Gifted: free coins, product or access (adds #ad)"]].map(([v, l]) => `<option value="${v}" ${(post.disclosure || "") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="field"><span>🤝 Instagram collab (up to 3 partners who agreed)</span><input id="fCollab" list="collabList" placeholder="${partnerInfo.collab?.length ? "e.g. " + esc(partnerInfo.collab[0].handle) : "Add partners in Plan → Partners"}" value="${esc((post.collaborators || []).join(" "))}" ${editable ? "" : "disabled"}>
          <datalist id="collabList">${(partnerInfo.collab || []).map((x) => `<option value="${esc(x.handle)}">${esc(x.name)}</option>`).join("")}</datalist>
          <span class="hint">Instagram sends them an invite; the post shows on their profile too once they accept.</span></label>
        ${post.kind === "video" ? `<label class="field"><span>🧪 Instagram trial reel</span><select id="fTrial" ${editable ? "" : "disabled"}>
          <option value="" ${!post.trialReel ? "selected" : ""}>Off: a normal reel</option>
          <option value="MANUAL" ${post.trialReel === "MANUAL" ? "selected" : ""}>Trial: non-followers first, I share it if it does well</option>
          <option value="SS_PERFORMANCE" ${post.trialReel === "SS_PERFORMANCE" ? "selected" : ""}>Trial: non-followers first, Instagram shares it if it does well</option></select>
          <span class="hint">Test a new opening without your followers seeing it first. No guarantee of reach.</span></label>` : ""}
        ${editable ? `<button id="aWrite" class="ghost" type="button">✍️ Write captions with AI</button>` : ""}
      </div>
      <div>
        <div class="field"><span>Copy check</span><div class="checks">${
          checks
            ? (checks.errors.map((e) => `<div class="e">⛔ ${e.platform ? `<b>${esc(e.platform)}</b>: ` : ""}${esc(e.message)}${e.match ? ` <code>${esc(e.match)}</code>` : ""}</div>`).join("") +
                checks.warnings.map((w) => `<div class="w">⚠️ ${w.platform ? `<b>${esc(w.platform)}</b>: ` : ""}${esc(w.message)}${w.match ? ` <code>${esc(w.match)}</code>` : ""}</div>`).join("") ||
              `<div class="g">✅ All rules pass</div>`)
            : `<div class="w">Not checked yet</div>`
        }</div></div>
        <div class="field"><span>What each platform gets${editable ? ` <span class="hint">(edit any box for a small change to that platform only; it's posted exactly as written and still checked)</span>` : ""}</span>${Object.entries(captions)
          .map(([p, v]) => {
            const edited = !!post.captionOverrides?.[p];
            const head = `<div class="bar"><b>${ICON[p] || ""} ${esc(p)}</b>${edited ? `<span class="st draft" title="Changes to the caption or hashtags on the left don't reach this text">✏️ edited by hand</span><span class="grow"></span>${editable ? `<button class="ghost sm" type="button" data-capauto="${esc(p)}" title="Back to the text made from the caption and hashtags">↩︎ Automatic</button>` : ""}` : ""}</div>`;
            if (!editable || !post.platforms.includes(p) || (typeof v !== "string" && !(p === "youtube" && v?.description != null))) {
              return `<div>${head}<div class="preview">${esc(typeof v === "string" ? v : v.title ? `${v.title}\n\n${v.description}` : JSON.stringify(v))}</div></div>`;
            }
            if (p === "youtube") {
              return `<div>${head}<input class="cap-edit" data-cap="youtube" data-part="title" maxlength="100" value="${esc(v.title || "")}" title="Video title"><textarea class="preview cap-edit" data-cap="youtube" data-part="description" rows="10">${esc(v.description || "")}</textarea></div>`;
            }
            return `<div>${head}<textarea class="preview cap-edit" data-cap="${esc(p)}" rows="10">${esc(v)}</textarea></div>`;
          })
          .join("")}</div>
        ${post.poll ? `<div class="field"><span>📊 Story poll (post it by hand)</span><div class="conn" style="background:var(--bg)">
          <p class="hint" style="margin-top:0">Instagram's API can't add stickers. On your phone: share the poll picture to your Instagram Story, add the Poll sticker over the empty box, then paste the question and the two answers.</p>
          <div class="bar"><b>${esc(post.poll.question)}</b><span class="grow"></span><button class="ghost sm" type="button" data-copy="${esc(post.poll.question)}">📋</button></div>
          ${post.poll.options.map((o) => `<div class="bar"><span>• ${esc(o)}</span><span class="grow"></span><button class="ghost sm" type="button" data-copy="${esc(o)}">📋</button></div>`).join("")}
          ${pollAsset ? `<button class="ghost sm" type="button" id="aPollShare" title="Opens your phone's share sheet: pick Instagram → Story">📲 Share the poll picture</button>` : ""}
        </div></div>` : ""}
        ${xByHand ? `<div class="field"><span>𝕏 Post it on X by hand</span><div class="conn" style="background:var(--bg)"><p class="hint" style="margin-top:0">The Studio doesn't post to X (its API is paid). Download the picture, open X with the words filled in, post, then paste the link here.</p>
          <div class="bar"><a href="https://x.com/intent/post?text=${encodeURIComponent(String(captions.x || ""))}" target="_blank" rel="noopener"><button type="button" class="ghost sm">↗ Open X with the words</button></a><button type="button" class="ghost sm" data-copy="${esc(captions.x || "")}">📋 Words</button></div>
          <div class="bar"><input id="xLink" class="grow" placeholder="https://x.com/…/status/…"><button type="button" class="sm" id="aXDone">✓ Posted</button></div></div></div>` : ""}
        ${results ? `<div class="field results"><span>Results</span>${results}</div>` : ""}
        ${phones ? `<div class="field results"><span>On your phones</span>${phones}</div>` : ""}
        <details><summary class="hint">History</summary>${(post.history || []).map((h) => `<div class="hint">${new Date(h.at).toLocaleString()} · ${esc(h.by)} · ${esc(h.event)}</div>`).join("")}</details>
      </div>
    </div>
    <div class="actions">
      ${editable ? `<button id="aSave" class="ghost">💾 Save</button>` : ""}
      ${post.status === "idea" && !post.assets?.length ? `<button id="aMake">✨ Make this post</button>` : ""}
      ${["draft", "idea", "failed", "rejected"].includes(post.status) ? `<button id="aApprove" ${!post.assets?.length || (checks && !checks.ok) ? "disabled" : ""}>✅ Approve</button>` : ""}
      ${post.status === "approved" ? `<button id="aUnapprove" class="ghost">↩︎ Back to draft</button><button id="aPublish">🚀 Publish now</button>` : ""}
      ${["partly_posted", "failed"].includes(post.status) && post.approvedAt ? `<button id="aPublish">🔁 Retry failed platforms</button>` : ""}
      ${shareable(post) ? `<button id="aShare" class="ghost" title="Opens your phone's share sheet: pick WhatsApp, then Status, the Channel or a chat">💬 Share to WhatsApp</button>` : ""}
      ${shareable(post) ? `<button id="aPhones" class="ghost" title="Sends the 9:16 poster/reel + caption to the numbers in Settings → WhatsApp, to forward to your Status">📲 Send to our phones</button>` : ""}
      ${editable && post.status !== "rejected" ? `<button id="aReject" class="ghost">🙅 Reject</button>` : ""}
      ${post.status !== "posted" ? `<button id="aDelete" class="danger">Delete</button>` : ""}
      <span class="grow"></span><span class="hint">${esc(post.id)}</span>
    </div>`;
  renderDrawerNav();
  $("#drawer").hidden = false;

  // A platform box counts as a hand edit only when it differs from the automatic text; an edit
  // that already exists stays until ↩︎ Automatic (or until it's typed back to the automatic text).
  const captionOverrides = () => {
    const out = {};
    document.querySelectorAll("#drawerBody [data-cap]").forEach((el) => {
      const p = el.dataset.cap;
      const auto = autoCaptions?.[p];
      if (p === "youtube") {
        const v = el.value.trim();
        if (v && v !== String(auto?.[el.dataset.part] || "").trim()) (out.youtube ||= {})[el.dataset.part] = el.value;
      } else if (el.value.trim() && el.value.trim() !== String(auto || "").trim()) out[p] = el.value;
    });
    return out;
  };
  const collect = () => ({
    captionOverrides: captionOverrides(),
    date: $("#fDate").value ? new Date($("#fDate").value).toISOString() : null,
    platforms: [...document.querySelectorAll(".platforms input:checked")].map((i) => i.value),
    captionLang: $("#fLang").value,
    captions: { ...post.captions, default: { en: $("#fEn").value, ml: $("#fMl").value } },
    hashtags: $("#fTags").value.split(/[\s,]+/).filter(Boolean),
    aiPresenter: $("#fAi").checked,
    aiVoice: $("#fAiVoice").checked,
    disclosure: $("#fDisclosure").value || null,
    collaborators: $("#fCollab").value.split(/[\s,]+/).map((u) => u.replace(/^@/, "").trim().toLowerCase()).filter(Boolean),
    ...($("#fTrial") ? { trialReel: $("#fTrial").value || null } : {}),
  });
  const opened = JSON.stringify(collect());
  drawerDirty = () => JSON.stringify(collect()) !== opened;
  document.querySelectorAll("#drawerBody [data-copy]").forEach((b) => (b.onclick = async () => {
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
      toast("Copied");
    } catch {
      toast("Couldn't copy: select the text and copy it.");
    }
  }));
  document.querySelectorAll("#drawerBody [data-capauto]").forEach((b) => (b.onclick = async () => {
    const p = b.dataset.capauto;
    document.querySelectorAll(`#drawerBody [data-cap="${p}"]`).forEach((el) => (el.value = p === "youtube" ? autoCaptions?.youtube?.[el.dataset.part] || "" : autoCaptions?.[p] || ""));
    try {
      await api(`/posts/${id}`, { method: "PATCH", body: collect() });
      toast(`${p}: back to the automatic text`);
      await reopenPost(id);
      refresh();
    } catch (e) {
      toast(e.message, 6000);
    }
  }));
  if ($("#aPollShare")) $("#aPollShare").onclick = () => shareAsset($("#aPollShare"), pollAsset.id);
  const act = (sel, fn) => $(sel) && ($(sel).onclick = async () => {
    try {
      await fn();
      await reopenPost(id);
      refresh();
    } catch (e) {
      toast(e.message, 6000);
    }
  });
  act("#aSave", async () => (await api(`/posts/${id}`, { method: "PATCH", body: collect() }), toast("Saved and re-checked")));
  act("#aApprove", async () => {
    if (editable) await api(`/posts/${id}`, { method: "PATCH", body: collect() });
    await api(`/posts/${id}/approve`, { method: "POST" });
    toast(post.date ? `Approved. It goes out ${new Date(post.date).toLocaleString()}.` : "Approved. Set a time, or Publish now.");
  });
  act("#aWrite", async () => {
    toast("Writing captions…", 60000);
    await api(`/posts/${id}`, { method: "PATCH", body: collect() });
    await api(`/posts/${id}/write-captions`, { method: "POST", body: {} });
    toast("Draft captions added and checked. Read them before approving.");
  });
  if ($("#aShare")) $("#aShare").onclick = () => sharePost($("#aShare"), id);
  act("#aPhones", async () => {
    $("#aPhones").disabled = true;
    const job = await api(`/posts/${id}/phones`, { method: "POST", body: {} });
    toast("Sending to your phones…", 60000);
    const j = await waitJob(job.id);
    if (j?.status === "done") toast(`📲 Sent to ${j.result.phones.filter((p) => p.status === "sent").map((p) => p.name).join(" and ")}. Forward it to your Status.`, 6000);
  });
  act("#aXDone", async () => {
    await api(`/posts/${id}/by-hand`, { method: "POST", body: { platform: "x", link: $("#xLink").value.trim() } });
    toast("Marked as posted on X ✓");
  });
  act("#aYtPublic", async () => {
    await api(`/youtube/make-public/${id}`, { method: "POST", body: {} });
    toast("It's public on YouTube now ✓");
  });
  if ($("#aMake"))
    $("#aMake").onclick = async () => {
      $("#aMake").disabled = true;
      $("#aMake").textContent = "⏳ Making it…";
      // The log lives in the Calendar: close the drawer and show it there while it works.
      closeDrawer();
      if (tab !== "calendar") showTab("calendar");
      await makeOnePost(id);
      if ($("#drawer").hidden) await openWithNav(id, drawerNav); // not over another post you opened meanwhile
      refresh();
    };
  act("#aUnapprove", async () => api(`/posts/${id}/unapprove`, { method: "POST" }));
  act("#aReject", async () => api(`/posts/${id}/reject`, { method: "POST" }));
  act("#aPublish", async () => {
    if (!confirm(`Publish "${post.title}" now to ${post.platforms.join(", ")}?`)) return;
    const job = await api(`/posts/${id}/publish`, { method: "POST", body: {} });
    toast("Publishing… (see Connections → Jobs)");
    await waitJob(job.id);
  });
  // ── Files: view, move, role, remove, undo, upload, correct ──
  const viewItems = (post.assets || []).map((a) => ({ id: a.id, kind: /\.(mp4|webm|mov)$/i.test(a.id) ? "video" : "image", title: `${post.title} · ${a.format || ""} ${a.lang || ""}`.trim(), source: a.role || "", device: a.format || "" }));
  const fileAct = async (fn, msg) => {
    try {
      await fn();
      if (msg) toast(msg);
      await reopenPost(id);
      refresh();
    } catch (e) {
      toast(e.message, 6000);
    }
  };
  const drawer = $("#drawerBody");
  drawer.querySelectorAll("[data-view]").forEach((el) => el.addEventListener("click", () => openViewer(viewItems, Number(el.dataset.view))));
  drawer.querySelectorAll("[data-move]").forEach((b) => (b.onclick = () => fileAct(() => api(`/posts/${id}/assets/move`, { method: "POST", body: { asset: post.assets[b.dataset.move].id, delta: Number(b.dataset.d) } }))));
  drawer.querySelectorAll("[data-role]").forEach((sel) => (sel.onchange = () => fileAct(() => api(`/posts/${id}/assets/role`, { method: "POST", body: { asset: post.assets[sel.dataset.role].id, role: sel.value } }), "Role changed")));
  drawer.querySelectorAll("[data-undo]").forEach((b) => (b.onclick = () => fileAct(() => api(`/posts/${id}/assets/undo`, { method: "POST", body: { asset: post.assets[b.dataset.undo].id } }), "Back to the previous version")));
  drawer.querySelectorAll("[data-remove]").forEach(
    (b) =>
      (b.onclick = () => {
        if (!confirm("Remove this file from the post? (It stays in the library.)")) return;
        fileAct(() => api(`/posts/${id}/assets?asset=${encodeURIComponent(post.assets[b.dataset.remove].id)}`, { method: "DELETE" }), "Removed");
      }),
  );
  drawer.querySelectorAll("[data-fix]").forEach((b) => (b.onclick = () => openFixer(post, post.assets[b.dataset.fix], assetInfo[post.assets[b.dataset.fix].id] || {})));
  if ($("#aUpload"))
    $("#aUpload").onchange = async (e) => {
      const files = [...e.target.files];
      for (const f of files) {
        toast(`Adding ${f.name}… (videos take a little while to clean up)`, 120000);
        try {
          await sendFile(`/posts/${id}/assets?role=auto`, f);
        } catch (err) {
          toast(`${f.name}: ${err.message}`, 7000);
          await reopenPost(id);
          return;
        }
      }
      toast(files.length > 1 ? `Added ${files.length} files` : "Added. Check its words yourself: own files aren't checked automatically.", 5000);
      await reopenPost(id);
      refresh();
    };

  act("#aDelete", async () => {
    if (!confirm("Delete this post from the queue? (Files stay in the library.)")) return;
    await api(`/posts/${id}`, { method: "DELETE" });
    closeDrawer();
  });
  return true;
}
$("#closeDrawer").onclick = closeDrawer;
$("#prevPost").onclick = () => stepPost(-1);
$("#nextPost").onclick = () => stepPost(1);
$("#drawer").addEventListener("click", (e) => e.target.id === "drawer" && closeDrawer());
// Esc closes the viewer / correct dialog first, the drawer only when nothing is on top.
// ← → move between posts, except while typing or on a control that uses them itself.
document.addEventListener("keydown", (e) => {
  if ($("#drawer").hidden || !$("#viewer").hidden || $("#fixer").open) return;
  if (e.key === "Escape") closeDrawer();
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest?.("input, textarea, select, video")) return;
  if (e.key === "ArrowLeft") stepPost(-1);
  if (e.key === "ArrowRight") stepPost(1);
});

// ── ✨ Correct dialog ─────────────────────────────────────────────────────
let fixState = null;
async function openFixer(post, asset, info) {
  const video = /\.(mp4|webm|mov)$/i.test(asset.id);
  const s = await api("/state").catch(() => ({ settings: {} }));
  const agent = s.settings.editAgent && s.settings.editAgent !== "none" ? s.settings.editAgent : null;
  const painter = s.settings.pictureEditor && s.settings.pictureEditor !== "none" ? s.settings.pictureEditor : null;
  fixState = { postId: post.id, asset: asset.id, job: null };
  $("#fxPreview").innerHTML = video ? `<video src="${lib(asset.id)}" controls muted></video>` : `<img src="${lib(asset.id)}" alt="">`;
  $("#fxText").value = "";
  $("#fxLog").hidden = true;
  $("#fxLog").textContent = "";
  const canRender = info.hasSpec;
  const canPaint = !video;
  $("#fxModeRender").disabled = !canRender;
  $("#fxModePicture").disabled = !canPaint;
  const mode = canRender ? "rerender" : canPaint ? "picture" : null;
  document.querySelectorAll("[name=fxMode]").forEach((r) => (r.checked = r.value === mode));
  const why = [];
  if (!canRender) why.push(info.external ? "This is your own file, so it can't be re-rendered from a template." : "This file wasn't made by a Studio template (or was made before templates were remembered), so it can't be re-rendered.");
  if (video) why.push("Videos can only be corrected by re-rendering.");
  why.push(agent ? `Correction agent: <b>${esc(agent)}</b>.` : `No correction agent set: <a href="#" data-goto="settings">Settings → AI: editing</a>.`);
  why.push(painter ? `Picture editor: <b>${esc(painter)}</b>.` : `No picture editor set (optional): <a href="#" data-goto="settings">Settings → AI: editing</a>.`);
  $("#fxWho").innerHTML = why.join(" ");
  $("#fxWho").querySelectorAll("[data-goto]").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      $("#fixer").close();
      closeDrawer();
      showTab("settings");
    }),
  );
  const ready = () => {
    const m = document.querySelector("[name=fxMode]:checked")?.value;
    $("#fxGo").disabled = !m || (m === "rerender" && !agent) || (m === "picture" && !painter) || !!fixState?.job;
  };
  document.querySelectorAll("[name=fxMode]").forEach((r) => (r.onchange = ready));
  ready();
  $("#fixer").showModal();
  $("#fxText").focus();
}
$("#fxCancel").onclick = () => $("#fixer").close();
$("#fxGo").onclick = async () => {
  const instruction = $("#fxText").value.trim();
  if (!instruction) return toast("Say what should change.");
  const mode = document.querySelector("[name=fxMode]:checked")?.value || "auto";
  const st = fixState;
  $("#fxGo").disabled = true;
  $("#fxGo").textContent = "⏳ Working…";
  $("#fxLog").hidden = false;
  $("#fxLog").textContent = "Starting…";
  try {
    const job = await api(`/posts/${st.postId}/assets/correct`, { method: "POST", body: { asset: st.asset, instruction, mode } });
    st.job = job.id;
    for (;;) {
      await new Promise((r) => setTimeout(r, 1500));
      const j = await api(`/jobs/${job.id}`);
      if (fixState === st) $("#fxLog").textContent = j.log.join("\n") + (j.status === "failed" ? `\n✗ ${j.error}` : "");
      if (j.status === "running") continue;
      st.job = null;
      if (j.status === "done") {
        toast(`✨ ${j.result.summary || "Corrected"}${j.result.checks?.ok === false ? " — the copy check found problems" : ""}`, 6000);
        if (fixState === st) $("#fixer").close();
        await reopenPost(st.postId);
        refresh();
      } else toast(`Correct failed: ${j.error}`, 7000);
      break;
    }
  } catch (e) {
    st.job = null;
    $("#fxLog").textContent += `\n✗ ${e.message}`;
    toast(e.message, 6000);
  } finally {
    $("#fxGo").textContent = "✨ Correct";
    $("#fxGo").disabled = false;
  }
};

async function waitJob(id) {
  for (let i = 0; i < 600; i += 1) {
    const j = await api(`/jobs/${id}`);
    if (j.status !== "running") {
      toast(j.status === "done" ? "Done ✓" : `Failed: ${j.error}`, 6000);
      return j;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

// ── Library ───────────────────────────────────────────────────────────────
let libAssets = [];
async function renderLibrary() {
  const q = new URLSearchParams({ source: $("#libSource").value, device: $("#libDevice").value });
  libAssets = await api(`/assets?${q}`);
  $("#libGrid").innerHTML =
    libAssets
      .map(
        (a, i) => `<div class="tile ${a.device === "desktop" ? "desktop" : ""}" data-i="${i}" title="Click to view">
        ${a.kind === "video" ? `<video src="${lib(a.id)}#t=0.5" muted preload="metadata"></video><span class="play">▶</span>` : a.kind === "audio" ? `<div class="ph" style="aspect-ratio:3/4">🎵</div>` : a.kind === "image" ? `<img src="${lib(a.id)}" loading="lazy" alt="">` : `<div class="ph" style="aspect-ratio:3/4">📄</div>`}
        <button class="ghost copy" data-copy="${esc(a.id)}" title="Copy the id">📋</button>
        ${a.kind === "image" || a.kind === "video" ? `<button class="ghost share" data-share="${esc(a.id)}" title="Share to WhatsApp">💬</button>` : ""}
        <div class="t">${esc(a.title)}</div><div class="s">${esc(a.source)} · ${esc(a.device)}</div></div>`,
      )
      .join("") || `<p class="hint">No assets yet. Capture some screens, record your phone, or make a poster.</p>`;
  $("#libGrid").querySelectorAll(".tile").forEach((t) => t.addEventListener("click", () => openViewer(libAssets, Number(t.dataset.i))));
  $("#libGrid").querySelectorAll("[data-copy]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      copyId(b.dataset.copy);
    }),
  );
  $("#libGrid").querySelectorAll("[data-share]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      shareAsset(b, b.dataset.share);
    }),
  );
  syncCaptureButtons();
}

async function copyId(id) {
  try {
    await navigator.clipboard.writeText(id);
    toast(`Copied: ${id}`);
  } catch {
    prompt("Asset id:", id);
  }
}

// ── Viewer: full-size image / video / audio, ← → to move, Esc to close ─────
let viewIndex = -1;
let viewList = [];
function openViewer(list, i) {
  viewList = list;
  viewIndex = i;
  const a = viewList[i];
  if (!a) return;
  const url = lib(a.id);
  const stage = $("#vStage");
  stage.innerHTML =
    a.kind === "video"
      ? `<video src="${url}" controls autoplay playsinline></video>`
      : a.kind === "audio"
        ? `<audio src="${url}" controls autoplay></audio>`
        : a.kind === "image"
          ? `<img src="${url}" alt="">`
          : `<p>Preview not available. <a href="${url}" target="_blank" rel="noopener">Open the file ↗</a></p>`;
  $("#vTitle").textContent = a.title;
  const kb = a.bytes ? ` · ${(a.bytes / 1024 / 1024).toFixed(a.bytes > 1048576 ? 1 : 2)} MB` : "";
  $("#vMeta").textContent = `${a.source} · ${a.device}${kb} · ${a.id}`;
  const media = stage.querySelector("img, video");
  if (media) {
    const show = () => {
      const w = media.naturalWidth || media.videoWidth;
      const h = media.naturalHeight || media.videoHeight;
      if (w) $("#vMeta").textContent = `${a.source} · ${a.device} · ${w}×${h}${kb} · ${a.id}`;
    };
    media.addEventListener(a.kind === "video" ? "loadedmetadata" : "load", show, { once: true });
  }
  const img = stage.querySelector("img");
  if (img) img.addEventListener("click", () => img.classList.toggle("zoomed"));
  $("#vOpen").href = url;
  $("#vDownload").href = url;
  $("#vDownload").setAttribute("download", a.id.split("/").pop());
  $("#vCopy").onclick = () => copyId(a.id);
  $("#vShare").hidden = !["image", "video"].includes(a.kind);
  $("#vShare").textContent = $("#vShare").dataset.label || $("#vShare").textContent;
  $("#vShare").onclick = () => shareAsset($("#vShare"), a.id);
  $("#vPrev").disabled = i <= 0;
  $("#vNext").disabled = i >= viewList.length - 1;
  $("#vCount").textContent = `${i + 1} of ${viewList.length} · ← → to move · Esc to close · click a picture to zoom`;
  $("#viewer").hidden = false;
}
function closeViewer() {
  $("#viewer").hidden = true;
  $("#vStage").innerHTML = ""; // stops video/audio
  viewIndex = -1;
}
$("#vClose").onclick = closeViewer;
$("#vPrev").onclick = () => viewIndex > 0 && openViewer(viewList, viewIndex - 1);
$("#vNext").onclick = () => viewIndex < viewList.length - 1 && openViewer(viewList, viewIndex + 1);
$("#viewer").addEventListener("click", (e) => (e.target.id === "viewer" || e.target.id === "vStage") && closeViewer());
document.addEventListener("keydown", (e) => {
  if ($("#viewer").hidden) return;
  if (e.key === "Escape") closeViewer();
  if (e.key === "ArrowLeft") $("#vPrev").click();
  if (e.key === "ArrowRight") $("#vNext").click();
});

$("#libSource").onchange = renderLibrary;
$("#libDevice").onchange = renderLibrary;

// ── Capture buttons: disabled while a capture of that kind runs anywhere
// (this page, another tab, or Claude via MCP), re-enabled when it finishes ──
const CAPTURE = {
  web: { btn: "#captureWeb", idle: "📸 Capture web screens", busy: "⏳ Capturing web…", start: "Capturing web screens (3-5 minutes)…" },
  app: { btn: "#captureApp", idle: "📱 Capture app screens", busy: "⏳ Capturing app…", start: "Capturing the app on your phone… don't touch it." },
};
let capturePoll = null;
function setCaptureBusy(kind, busy) {
  const c = CAPTURE[kind];
  const b = $(c.btn);
  b.disabled = busy;
  b.classList.toggle("busy", busy);
  b.textContent = busy ? c.busy : c.idle;
}
async function syncCaptureButtons() {
  const s = await api("/state").catch(() => null);
  if (!s?.captures) return;
  let anyBusy = false;
  for (const kind of Object.keys(CAPTURE)) {
    const busy = !!s.captures[kind];
    const wasBusy = $(CAPTURE[kind].btn).disabled;
    setCaptureBusy(kind, busy);
    anyBusy ||= busy;
    if (wasBusy && !busy && tab === "library") {
      toast(`${kind === "web" ? "Web" : "App"} capture finished`);
      renderLibrary();
      return;
    }
  }
  clearInterval(capturePoll);
  capturePoll = anyBusy ? setInterval(syncCaptureButtons, 5000) : null;
}
async function startCapture(kind) {
  setCaptureBusy(kind, true);
  try {
    const job = await api(`/capture/${kind}`, { method: "POST", body: {} });
    toast(CAPTURE[kind].start, 6000);
    const done = await waitJob(job.id);
    if (done?.status === "done") renderLibrary();
  } catch (e) {
    toast(e.data?.code === "capture_running" ? `${e.message} The button unlocks when it's done.` : e.message, 6000);
  } finally {
    syncCaptureButtons();
  }
}
$("#captureWeb").onclick = () => startCapture("web");
$("#captureApp").onclick = () => startCapture("app");

// ── Connections ───────────────────────────────────────────────────────────
// ── Plan tab: the social media plan (src/socialPlan.mjs) + setup checklist ──
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ul = (items) => `<ul class="plan-list">${items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
const table = (head, rows) => `<div class="plan-scroll"><table class="plan-table"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

// 📣 SkillStar community: open/upcoming challenges (read from SkillStar's public API) and links
// into SkillStar's admin panel. SkillStar drafts go through the Content / Challenges tabs (owner clicks publish); newsletters and challenges
// are run there, and newsletters are sent by SkillStar's backend.
const utcDay = (s) => (s ? new Date(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`).toLocaleDateString([], { day: "numeric", month: "short" }) : "");
const PHASE_LABEL = { upcoming: "Upcoming", open: "Open", judging: "Judging" };
const TALENT_PHASE = { coming_soon: "Announced", registration_open: "Registration open", registration_closed: "Registration closed", live: "Running" };
function talentRows(c) {
  return (c.talentExams || []).map(
    (x) => `<div class="conn"><h3 style="margin:0">🏆 ${esc(x.title)} <span class="pill">${esc(TALENT_PHASE[x.phase] || x.phase)}</span></h3>
      <p class="hint">Registration ${esc(utcDay(x.registrationOpensAt))} – ${esc(utcDay(x.registrationClosesAt))} · ${x.examDays ? `${x.examDays.slots} ${x.examDays.slots === 1 ? "slot" : "slots"}, ${esc(x.examDays.first)} – ${esc(x.examDays.last)}` : "no slots yet"} · ${x.registrationFeeCredits} credits · ${esc(x.classes.join(", "))}</p>
      <a class="btn-link" href="${esc(c.site + x.linkPath)}" target="_blank" rel="noopener">Exam page ↗</a>
      ${["coming_soon", "registration_open"].includes(x.phase) ? `<button class="ghost" type="button" data-talent-idea="${esc(x.slug)}" title="Adds an idea on the next free day before registration closes, linking the exam page (made into a draft when an AI agent is set). Never approved automatically.">✨ Make a post</button>` : ""}</div>`,
  );
}
function communityCard(c) {
  if (!c) return `<details class="plan-sec" open><summary>📣 SkillStar community</summary><p class="hint">Couldn't read SkillStar's challenges just now.</p></details>`;
  const rows = c.challenges.map(
    (x) => `<div class="conn"><h3 style="margin:0">${x.kind === "creative" ? "🎨" : "🧩"} ${esc(x.title)} <span class="pill">${esc(PHASE_LABEL[x.phase] || x.phase)}</span></h3>
      <p class="hint">${esc(utcDay(x.startsAt))} – ${esc(utcDay(x.endsAt))}${x.prizeCredits ? ` · ${x.prizeCredits} credits for up to ${x.maxWinners || 1} ${x.maxWinners === 1 ? "winner" : "winners"}` : ""}</p>
      <p>${esc(x.summary || "")}</p>
      <a class="btn-link" href="${esc(c.site + x.linkPath)}" target="_blank" rel="noopener">Rules page ↗</a>
      ${x.phase === "judging" ? `<p class="hint">Entries closed: pick winners in SkillStar's admin.</p>` : `<button class="ghost" type="button" data-challenge-idea="${esc(x.slug)}" title="Adds an idea on the next free day before it closes, linking the rules page (made into a draft when an AI agent is set). Never approved automatically.">✨ Make a post</button>`}</div>`,
  );
  return `<details class="plan-sec" open><summary>📣 SkillStar community <span class="hint">read from skillstar.in; run in SkillStar's admin</span></summary>
    <p><a class="btn-link" href="${esc(c.admin.newNewsletter)}" target="_blank" rel="noopener" title="Newsletters are written and approved in SkillStar's admin and sent by SkillStar to families who opted in (Claude can draft one: create_newsletter_draft)">✉️ Write a newsletter</a>
    · <a class="btn-link" href="${esc(c.admin.challenges)}" target="_blank" rel="noopener" title="Create a challenge, log entries and pick winners (code + DM text) in SkillStar's admin">🏆 Run a challenge</a>
    · <a class="btn-link" href="${esc(c.admin.talentExams)}" target="_blank" rel="noopener" title="Talent Exam editions, papers and results are run in SkillStar's admin (Claude can draft them through SkillStar's MCP)">🎓 Talent Exam admin</a></p>
    ${liveRows(c)}
    ${talentRows(c).length ? `<div class="cards">${talentRows(c).join("")}</div>` : ""}
    ${rows.length ? `<div class="cards">${rows.join("")}</div>` : `<p class="hint">No open or upcoming challenges.</p>`}
    ${c.newsletters.length ? `<p class="hint">Latest newsletter: <a href="${esc(c.site + c.newsletters[0].linkPath)}" target="_blank" rel="noopener">${esc(c.newsletters[0].subject)}</a> (${esc(utcDay(c.newsletters[0].sentAt))})</p>` : ""}
  </details>`;
}

// 🤝 Partners (owner's request 2026-11-23): who to co-post with. Public details only.
const PARTNER_STATUS = { idea: "💡 idea", contacted: "✉️ contacted", agreed: "🤝 agreed", posted: "✅ posted", declined: "✗ declined" };
function partnersCard(list, pitch) {
  const rows = list.map((x) => `<tr data-partner="${esc(x.id)}"><td><b>${esc(x.name)}</b><div class="hint">${esc(x.kind)}</div></td><td>${ICON[x.platform] || "🌐"} ${x.handle ? `@${esc(x.handle)}` : ""}</td>
    <td><select data-pstatus>${Object.entries(PARTNER_STATUS).map(([k, v]) => `<option value="${k}" ${x.status === k ? "selected" : ""}>${v}</option>`).join("")}</select></td>
    <td class="hint">${esc(x.notes || "")}</td><td><button class="danger sm" data-premove title="Remove">🗑</button></td></tr>`);
  return `<details class="plan-sec" open><summary>🤝 Partners <span class="hint">teachers, tuition centres, schools and parenting pages to co-post with</span></summary>
    <p class="hint">A puzzle or worksheet posted as an Instagram collab shows to both accounts' followers. Partners marked agreed appear in a post's Collab field. Only public details here (name, handle); you write to them yourself.</p>
    ${list.length ? `<div class="plan-scroll"><table class="plan-table"><thead><tr><th>Who</th><th>Account</th><th>Status</th><th>Notes</th><th></th></tr></thead><tbody>${rows.join("")}</tbody></table></div>` : `<p class="hint">No partners yet.</p>`}
    <form id="partnerForm" class="bar" style="flex-wrap:wrap;gap:6px;margin-top:8px">
      <input name="name" placeholder="Name, e.g. Anu's Maths Tuition" required maxlength="80">
      <select name="platform"><option value="instagram">📸 Instagram</option><option value="facebook">📘 Facebook</option><option value="youtube">▶️ YouTube</option><option value="whatsapp">💬 WhatsApp</option><option value="other">Other</option></select>
      <input name="handle" placeholder="Public handle, e.g. maths.with.anu" maxlength="60">
      <select name="kind"><option value="tuition">Tuition centre</option><option value="teacher">Teacher</option><option value="school">School</option><option value="parenting">Parenting page</option><option value="other">Other</option></select>
      <input name="notes" placeholder="Notes (classes they teach, what you agreed)" maxlength="500" style="flex:1;min-width:200px">
      <button type="submit">➕ Add</button></form>
    <details style="margin-top:8px"><summary class="hint">A first message to send them (copy, edit, send it yourself)</summary><p class="preview" id="partnerPitch">${esc(pitch)}</p><button class="ghost sm" type="button" id="copyPitch">📋 Copy</button></details>
  </details>`;
}

function wirePartners() {
  const form = $("#partnerForm");
  if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("/partners", { method: "POST", body: Object.fromEntries(new FormData(form)) });
      toast("Partner added");
      renderPlan();
    } catch (err) {
      toast(err.message, 6000);
    }
  };
  document.querySelectorAll("[data-partner]").forEach((row) => {
    const id = row.dataset.partner;
    row.querySelector("[data-pstatus]").onchange = async (e) => {
      try {
        await api("/partners", { method: "POST", body: { id, status: e.target.value } });
        toast("Saved");
      } catch (err) {
        toast(err.message, 6000);
      }
    };
    row.querySelector("[data-premove]").onclick = async () => {
      if (!confirm("Remove this partner from the list?")) return;
      try {
        await api(`/partners/${encodeURIComponent(id)}`, { method: "DELETE" });
        renderPlan();
      } catch (err) {
        toast(err.message, 6000);
      }
    };
  });
  if ($("#copyPitch")) $("#copyPitch").onclick = async () => {
    try {
      await navigator.clipboard.writeText($("#partnerPitch").textContent);
      toast("Copied: put their name in and send it yourself.");
    } catch {
      toast("Couldn't copy: select the text and copy it.");
    }
  };
}

async function renderPlan() {
  const [{ plan: p, checklist, profileKit }, comm, days, partners] = await Promise.all([api("/plan"), has("content") ? api("/community").catch(() => null) : null, api("/days").catch(() => null), api("/partners").catch(() => ({ partners: [] }))]);
  $("#planProgress").textContent = `Setup ${checklist.done}/${checklist.total}`;
  const phases = [...new Set(checklist.items.map((i) => i.phase))];
  const kitById = Object.fromEntries(profileKit.map((f) => [f.kit, f]));
  $("#planBody").innerHTML = `
    <p class="plan-goal">🎯 ${esc(p.goal)}</p>
    ${daysCard(days)}
    ${has("content") ? communityCard(comm) : ""}
    ${p.growth?.length ? `<details class="plan-sec" open><summary>🚀 Growing the pages <span class="hint">no guaranteed cheat code, but these work</span></summary>
      <div class="cards">${(p.growth || []).map((g) => `<div class="conn"><h3 style="margin:0">${g.icon} ${esc(g.title)}</h3><p>${esc(g.text)}</p></div>`).join("")}</div>
      <h4>Reading the week (📈 Results does this for you)</h4>${table(["What you see", "What to test next"], (p.reviewGuide || []).map((r) => [esc(r.seen), esc(r.next)]))}
    </details>` : ""}
    ${partnersCard(partners.partners || [], p.partnerPitch || "")}
    <details class="plan-sec" open><summary>✅ Setup checklist <span class="hint">${checklist.done} of ${checklist.total} done</span></summary>
      ${phases
        .map(
          (ph) => `<h4>${esc(ph)}</h4>${checklist.items
            .filter((i) => i.phase === ph)
            .map(
              (i) => `<label class="plan-check${i.done ? " done" : ""}"><input type="checkbox" data-check="${esc(i.id)}" ${i.done ? "checked" : ""} ${i.doneBy === "studio" ? "disabled" : ""}>
              <span>${esc(i.text)}${i.doneBy === "studio" ? ` <em class="hint">(the Studio checked this)</em>` : i.auto && !i.done ? ` <em class="hint">(ticks itself when done)</em>` : ""}</span></label>`,
            )
            .join("")}`,
        )
        .join("")}
    </details>
    <details class="plan-sec" open><summary>🎨 Profile picture and covers</summary>
      <p class="hint">Same picture on every account (the app icon). Words on the covers stay inside each platform's safe area. Download and upload them where the table says.</p>
      <div class="cards">${p.profileKit
        .map((k) => {
          const f = kitById[k.id];
          return `<div class="conn"><b>${esc(k.label)}</b><div class="hint">${k.width} × ${k.height}${k.safe ? ` · words inside ${k.safe.width} × ${k.safe.height}` : ""}</div>
          ${f ? `<a href="${lib(f.id)}" target="_blank" rel="noopener"><img class="plan-kit" src="${lib(f.id)}" alt=""></a><a href="${lib(f.id)}" download><button class="ghost" type="button">⬇ Download</button></a>` : `<p class="hint">Not made yet: 🎨 Make profile kit.</p>`}
          <div class="hint">${esc(k.use)}</div></div>`;
        })
        .join("")}</div>
    </details>
    ${p.generic ? "" : `<details class="plan-sec" open><summary>👤 Accounts to open</summary>
      <p>One name and handle everywhere: <b>${esc(p.identity.name)}</b>, <b>@${esc(p.identity.handle)}</b> (if taken: ${p.identity.handleFallbacks.map((h) => `@${esc(h)}`).join(", ")}). Sign up with <b>${esc(p.identity.email)}</b>; link to ${esc(p.identity.website)}.</p>
      <p><b>Bio</b>: ${esc(p.identity.bio)}</p>
      <p><b>YouTube</b>: ${esc(p.identity.youtube.name)}, <b>@${esc(p.identity.youtube.handle)}</b> · <b>WhatsApp</b>: ${esc(p.identity.whatsapp.number)} (<a href="${esc(p.identity.whatsapp.chat)}" target="_blank" rel="noopener">${esc(p.identity.whatsapp.chat)}</a>) · <a href="${esc(p.identity.whatsapp.channel)}" target="_blank" rel="noopener">Channel</a></p>
      <div class="cards">${p.accounts
        .map(
          (a) => `<div class="conn"><h3 style="margin:0">${a.icon} ${esc(a.name)} <span class="pill">${a.priority === 1 ? "Start now" : "Soon"}</span></h3>
          <p><b>${esc(a.type)}</b></p><p class="hint">${esc(a.why)}</p><ol class="plan-list">${a.setup.map((s) => `<li>${esc(s)}</li>`).join("")}</ol><p class="hint">Studio: ${esc(a.studio)}</p></div>`,
        )
        .join("")}</div>
      <h4>Later, not now</h4>${ul(p.later.map((l) => `${l.platform}: ${l.note}`))}
    </details>`}
    <details class="plan-sec" open><summary>📅 Weekly rhythm <span class="hint">✨ Plan this week (Calendar) fills these</span></summary>
      ${table(["Day", "Time (IST)", "What", "Asks for", "Format", "Where"], p.week.map((s) => {
        const pillar = p.pillars.find((x) => x.id === s.pillar) || { icon: "•", label: s.pillar };
        return [DAY_NAMES[s.day], esc(s.time), `${pillar.icon} ${esc(s.series || (p.generic ? s.title : pillar.label))}${s.poll ? ' <span class="pill" title="Story poll: you add the sticker by hand">📊 poll</span>' : ""}`, esc(s.actionLabel || ""), esc(`${s.kind} · ${s.template}`), s.platforms.map((x) => `<span title="${x}">${ICON[x]}</span>`).join(" ")];
      }).concat(p.generic ? [] : [["+ Sunday", "Stories", esc(p.sunday), "", "", ""], ["1st Monday", "19:30 + 20:00", "🏆 Challenge launch: a poster (instead of the carousel) + a YouTube Short of the same puzzle; answer on the 3rd Monday", "Comment an answer", "poster + Short", "📸 📘 💬 ▶️"], ["Important days", "09:00 + 17:00", "🎉 Wishes poster + a reel / Short about the day", "", "image + reel", "📸 📘 ▶️ 💬"]]))}
      ${p.frequency.length ? `<h4>How often</h4>${table(["Platform", "Posts"], p.frequency.map((f) => [esc(f.platform), esc(f.posts)]))}
      <h4>When</h4>${table(["Slot", "Gulf time", "Why"], p.times.map((t) => [esc(t.slot), esc(t.local), esc(t.why)]))}` : ""}
    </details>
    <details class="plan-sec" open><summary>🧩 What to post (the mix)</summary>
      <div class="cards">${p.pillars.map((x) => `<div class="conn"><h3 style="margin:0">${x.icon} ${esc(x.label)} <span class="pill">${x.share}%</span></h3><p class="hint">${esc(x.goal)}</p><p>${esc(x.what)}</p><p class="hint">Templates: ${(x.templates || []).join(", ")}</p></div>`).join("")}</div>
      ${p.formats.length ? `<h4>Sizes and lengths</h4>${table(["Format", "Size", "Length", "Tip"], p.formats.map((f) => [esc(f.format), esc(f.size), esc(f.length), esc(f.note)]))}` : ""}
      <h4>Captions</h4>${ul(p.captions)}
    </details>
    ${p.generic ? "" : `<details class="plan-sec"><summary>📈 Turning followers into sign-ups</summary>${ul(p.leads)}</details>
    <details class="plan-sec"><summary>🗓️ Seasons</summary>${table(["When", "Focus"], p.seasons.map((s) => [esc(s.when), esc(s.what)]))}</details>
    <details class="plan-sec"><summary>💸 Paid boosts (month 2 onwards)</summary>${ul(p.paid)}</details>`}
    <details class="plan-sec"><summary>👨‍👩‍👧 Who we're talking to</summary>${p.audiences.map((a) => `<p><b>${esc(a.label)}</b>: ${esc(a.detail)}</p>`).join("")}</details>
    <details class="plan-sec"><summary>🛡️ Rules</summary>${ul(p.rules)}</details>
    <p class="hint">${p.generic ? `The plan comes from the app's profile (All apps → ${esc(p.identity.name)}).` : `Plan updated ${esc(p.updated)}. The full reasoning is in apps/skillstar/docs/social-media-plan.md.`}</p>`;
  wireDays(days);
  wireLive();
  wirePartners();
  remindersBadge();
  document.querySelectorAll("[data-talent-idea]").forEach((b) =>
    b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        const r = await api("/community/talent-exam-idea", { method: "POST", body: { slug: b.dataset.talentIdea, make: true } });
        toast(r.message, 6000);
        if (r.job) waitJob(r.job.id);
      } catch (e) {
        toast(e.message, 8000);
      } finally {
        b.disabled = false;
      }
    }),
  );
  document.querySelectorAll("[data-challenge-idea]").forEach((b) =>
    b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        const r = await api("/community/challenge-idea", { method: "POST", body: { slug: b.dataset.challengeIdea, make: true } });
        toast(r.message, 6000);
        if (r.job) waitJob(r.job.id);
      } catch (e) {
        toast(e.message, 8000);
      } finally {
        b.disabled = false;
      }
    }),
  );
  document.querySelectorAll("[data-check]").forEach((box) =>
    box.addEventListener("change", async () => {
      try {
        await api("/plan/checklist", { method: "PUT", body: { id: box.dataset.check, done: box.checked } });
      } catch (e) {
        toast(e.message);
      }
      renderPlan();
    }),
  );
}

$("#makeKit").onclick = async () => {
  const btn = $("#makeKit");
  btn.disabled = true;
  btn.textContent = "⏳ Rendering…";
  try {
    let job = await api("/profile-kit", { method: "POST" });
    while (job.status === "running") {
      await new Promise((r) => setTimeout(r, 1500));
      job = await api(`/jobs/${job.id}`);
    }
    toast(job.status === "done" ? "Profile kit ready: download the files below." : `Profile kit failed: ${job.error}`);
  } catch (e) {
    toast(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "🎨 Make profile kit";
    if (tab === "plan") renderPlan();
  }
};

async function renderConnections() {
  const s = await api("/state");
  const c = s.connections;
  const card = (title, st, detail, how) =>
    `<div class="conn"><h3 style="margin-top:0">${title}</h3><div class="${st ? "ok" : "no"}">${st ? "Connected" : "Not connected"}</div><p>${detail || ""}</p>${st ? "" : `<p class="hint">${how}</p>`}</div>`;
  $("#conn").innerHTML = [
    card("📸📘 Instagram + Facebook", c.instagram_facebook.connected, c.instagram_facebook.connected ? `Page: <b>${esc(c.instagram_facebook.page)}</b><br>Instagram: <b>${esc(c.instagram_facebook.instagram || "not linked")}</b>${c.instagram_facebook.reconnect ? `<br><b class="bad-t">${esc(c.instagram_facebook.reconnect)}</b>` : ""}` : "", "Settings → Instagram + Facebook"),
    card("▶️ YouTube", c.youtube.connected, c.youtube.connected ? `Uploads as <b>${esc(c.youtube.privacy)}</b>, not made for kids. Until Google audits the API project, YouTube keeps them private: the Calendar flags them ⚠️ and Make public fixes them once it passes (<a href="${esc(c.youtube.auditForm)}" target="_blank" rel="noopener">audit form ↗</a>).${c.youtube.reconnect ? `<br><b class="bad-t">${esc(c.youtube.reconnect)}</b>` : ""}<div id="ytPrivate"></div>` : "", "Settings → YouTube → Connect"),
    card("💼 LinkedIn", c.linkedin.connected, c.linkedin.connected ? `As <code>${esc(c.linkedin.author)}</code>, sign-in valid ${c.linkedin.expiresInDays} more days.` : "", "Settings → LinkedIn → Connect"),
    card("💬 WhatsApp", true, `No posting API for Status/Channels. Open Studio on your phone and tap 💬 on an approved post (Calendar, post, Library): the share sheet gets the poster/reel + caption; pick WhatsApp, then Status, the Channel or a chat.<br>📲 To your phones: ${c.whatsapp.phones?.connected ? `<b>${esc(c.whatsapp.phones.to.join(", "))}</b>, at each WhatsApp post's time (and 📲 on any approved post)${c.whatsapp.phones.webhook ? "" : ` · <span class="bad-t">webhook not set up: no delivery ticks or fallback</span>`}` : `off${c.whatsapp.phones?.problem ? ` (<span class="bad-t">${esc(c.whatsapp.phones.problem)}</span>)` : ""}: Settings → WhatsApp`}.`, ""),
    `<div class="conn"><h3 style="margin-top:0">📷 Capture</h3><p>Web from <code>${esc(s.settings.captureBaseUrl)}</code>.<br>App: Maestro ${s.app.maestro ? `<b>${esc(s.app.maestro)}</b>` : "<b>not installed</b>"}, phones: ${s.app.devices.length ? esc(s.app.devices.join(", ")) : "none plugged in"}.</p><p class="hint">Library: ${s.library.total} assets, latest capture ${esc(s.library.latestCaptureRun || "never")}.</p></div>`,
  ].join("");
  if ($("#ytPrivate")) {
    const priv = await api("/youtube/private").catch(() => []);
    if (priv.length) {
      $("#ytPrivate").innerHTML = `<p class="hint">⚠️ ${priv.length} video(s) private on YouTube.</p><button class="sm" id="ytAll">🌍 Make them all public</button>`;
      $("#ytAll").onclick = async () => {
        try {
          const r = await api("/youtube/make-public-all", { method: "POST", body: {} });
          toast(r.public === r.tried ? `All ${r.tried} public ✓` : `${r.public} of ${r.tried} made public. ${r.results.find((x) => x.error)?.error || ""}`, 10000);
          renderConnections();
        } catch (e) {
          toast(e.message, 9000);
        }
      };
    }
  }
  const jobs = await api("/jobs");
  $("#jobs").innerHTML = jobs.map((j) => `<details class="row" style="display:block"><summary><b>${esc(j.kind)}</b> ${statusChip(j.status)} <span class="hint">${new Date(j.startedAt).toLocaleString()}</span> ${j.error ? `<span class="hint">${esc(j.error)}</span>` : ""}</summary><div class="log">${esc(j.log.join("\n"))}</div></details>`).join("") || `<p class="hint">No jobs this session.</p>`;
}


// ── ✨ Plan this day (Calendar) ───────────────────────────────────────────
let planDayDate = null;
function openPlanDay(date) {
  planDayDate = date;
  $("#pdDay").textContent = new Date(`${date}T00:00:00`).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
  $("#pdText").value = "";
  $("#pdLog").hidden = true;
  $("#pdGo").disabled = false;
  $("#planDayDlg").showModal();
}
$("#pdCancel").onclick = () => $("#planDayDlg").close();
$("#pdGo").onclick = async () => {
  const btn = $("#pdGo");
  btn.disabled = true;
  try {
    const make = $("#pdMake").checked;
    const r = await api("/plan-day", { method: "POST", body: { date: planDayDate, prompt: $("#pdText").value.trim(), make } });
    if (!make) {
      toast(`Planned ${r.created.length} idea(s)${r.removed.length ? `, replaced ${r.removed.length}` : ""}.${r.notes ? ` ${r.notes}` : ""}`, 7000);
      $("#planDayDlg").close();
      return renderWeek();
    }
    $("#pdLog").hidden = false;
    for (;;) {
      const j = await api(`/jobs/${r.id}`);
      $("#pdLog").textContent = j.log.join("\n") + (j.status === "failed" ? `\n✗ ${j.error}` : "");
      $("#pdLog").scrollTop = $("#pdLog").scrollHeight;
      if (j.status !== "running") {
        toast(j.status === "done" ? `✨ ${j.result.made.length} draft(s) made. Review and approve them.` : `Failed: ${j.error}`, 7000);
        break;
      }
      await new Promise((ok) => setTimeout(ok, 2500));
    }
    renderWeek();
  } catch (e) {
    toast(e.message, 8000);
  } finally {
    btn.disabled = false;
  }
};

// ── 📰 Content (what the Studio writes into SkillStar) ────────────────────
const KIND_ICON = { blog: "📰", guide: "📘", newsletter: "✉️", challenge: "🏆" };
const atTime = (iso) => new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
let contentStart = mondayOf(new Date());
async function renderContent() {
  const to = new Date(contentStart);
  to.setDate(to.getDate() + 14);
  $("#contentLabel").textContent = `Content ${contentStart.toLocaleDateString([], { day: "numeric", month: "short" })} – ${new Date(to - 86400000).toLocaleDateString([], { day: "numeric", month: "short" })}`;
  const o = await api(`/content?from=${new Date(contentStart - 86400000).toISOString()}&to=${to.toISOString()}`);
  const head = o.connected ? "" : `<div class="checks"><div class="w">${esc(o.help)}</div></div>`;
  const row = (i) => {
    const busy = o.running.includes(i.id);
    const live = i.liveUrl || (i.linkPath && ["published", "sent"].includes(i.status) ? o.site + i.linkPath : null);
    const publishLabel = i.kind === "newsletter" ? "✉️ Send digest" : i.kind === "challenge" ? "🏆 Publish challenge" : `🚀 Publish ${i.kind}`;
    return `<div class="citem" data-item="${esc(i.id)}"><div>
      <b>${KIND_ICON[i.kind] || ""} ${esc(i.title || i.topic)}</b> ${statusChip(i.status)} ${i.checks?.errors?.length ? `<span class="st failed" title="${esc(i.checks.errors.join(" "))}">SkillStar checks: ${i.checks.errors.length}</span>` : ""}
      <div class="hint">${esc(new Date(i.plannedFor).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))} · ${esc(i.kind)}${i.guideKind ? ` (${i.guideKind === "exam" ? "exam guide" : "app how-to"})` : ""}${i.title ? ` · ${esc(i.topic)}` : ""}${i.kind === "challenge" ? ` · ${esc(new Date(i.startsAt).toLocaleDateString())} – ${esc(new Date(i.endsAt).toLocaleDateString())}, ${i.prizeCredits} credits × ${i.maxWinners}` : ""}</div>
      ${i.sources?.length ? `<div class="hint">Sources: ${i.sources.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(new URL(u).hostname)}</a>`).join(" · ")}</div>` : ""}
      ${i.status === "approved" ? `<div class="hint">✅ Approved: ${i.kind === "newsletter" ? "sends" : "publishes"} by itself ${Date.parse(i.plannedFor) <= Date.now() ? "within a minute (its time has passed)" : `at ${esc(atTime(i.plannedFor))}`}${o.scheduler ? "" : " once the Scheduler is on"}.</div>` : ""}
      ${i.lastError ? `<div class="hint bad-t">✗ ${esc(i.lastError)}</div>` : i.note ? `<div class="hint">${esc(i.note)}</div>` : ""}
    </div><div class="acts">
      ${["planned", "drafted"].includes(i.status) && o.connected ? `<button class="ghost" data-draft="${esc(i.id)}" ${busy || !o.writer ? "disabled" : ""} title="${o.writer ? "The AI writes it and saves a SkillStar draft" : "Set an AI in Settings → AI: editing"}">${busy ? "⏳ Writing…" : i.status === "drafted" ? "✨ Redraft" : "✨ Draft"}</button>` : ""}
      ${i.skillstarId ? `<button class="ghost" data-preview="${esc(i.id)}">👁 Read</button>` : ""}
      ${i.status === "drafted" ? `<button data-approve="${esc(i.id)}" ${busy ? "disabled" : ""} title="Goes out by itself at ${esc(atTime(i.plannedFor))} (Scheduler on)">✅ Approve</button><button class="ghost" data-publish="${esc(i.id)}" data-kind="${esc(i.kind)}" title="Skip the wait">${publishLabel} now</button>` : ""}
      ${i.status === "approved" ? `<button class="ghost" data-unapprove="${esc(i.id)}" title="Back to a draft: nothing goes out">↩︎ Unapprove</button><button class="ghost" data-publish="${esc(i.id)}" data-kind="${esc(i.kind)}" title="Skip the wait">${publishLabel} now</button>` : ""}
      ${live ? `<a href="${esc(live)}" target="_blank" rel="noopener"><button class="ghost" type="button">Open ↗</button></a>` : ""}
    </div></div>`;
  };
  $("#contentBody").innerHTML = head + (o.items.map(row).join("") || `<p class="hint">Nothing planned for these two weeks: 📅 Plan this week's content, or ✨ Make this week's posts in the Calendar.</p>`);
  $("#contentBody").querySelectorAll("[data-draft]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      const job = await api(`/content/${encodeURIComponent(b.dataset.draft)}/draft`, { method: "POST", body: { redraft: b.textContent.includes("Redraft") } });
      $("#contentLog").hidden = false;
      renderContent();
      for (;;) {
        const j = await api(`/jobs/${job.id}`);
        $("#contentLog").textContent = j.log.join("\n") + (j.status === "failed" ? `\n✗ ${j.error}` : "");
        if (j.status !== "running") break;
        await new Promise((ok) => setTimeout(ok, 2500));
      }
    } catch (e) {
      toast(e.message, 8000);
    }
    renderContent();
  }));
  $("#contentBody").querySelectorAll("[data-preview]").forEach((b) => (b.onclick = async () => {
    const box = b.closest(".citem");
    const old = box.querySelector(".preview");
    if (old) return old.remove();
    const r = await api(`/content/${encodeURIComponent(b.dataset.preview)}/preview`);
    const d = r.draft || {};
    const text = r.error ? r.error : r.item.kind === "newsletter" ? `Subject: ${d.subject}\nPreheader: ${d.preheader}\n\n${d.heading || ""}\n\n${d.body}\n\n[${d.ctaLabel}] ${d.ctaUrl}` : r.item.kind === "challenge" ? `${d.title}\n\nQuestion: ${d.summary}\nAnswer: ${d.answer || r.item.answer}\nWhy: ${d.answerExplanation || r.item.explanation}\n\nHow to enter: ${d.howToEnter}\n\nRules: ${d.rules || "(SkillStar's standard rules)"}` : `${d.title}\n${d.description}\n\n${d.body}\n\nFAQ\n${(d.faq || []).map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n")}${d.checks ? `\n\nSkillStar checks: ${d.checks.errors.length ? d.checks.errors.join(" ") : "ok"}${d.checks.warnings.length ? ` · ${d.checks.warnings.join(" ")}` : ""}` : ""}`;
    box.insertAdjacentHTML("beforeend", `<div class="preview">${esc(text)}</div>`);
  }));
  $("#contentBody").querySelectorAll("[data-approve]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      const r = await api(`/content/${encodeURIComponent(b.dataset.approve)}/approve`, { method: "POST", body: {} });
      toast(`Approved ✓ ${r.kind === "newsletter" ? "It sends" : "It publishes"} by itself at ${atTime(r.plannedFor)}.${o.scheduler ? "" : " Turn the Scheduler on (top right) for that."}`, 8000);
    } catch (e) {
      toast(e.message, 9000);
    }
    renderContent();
  }));
  $("#contentBody").querySelectorAll("[data-unapprove]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      await api(`/content/${encodeURIComponent(b.dataset.unapprove)}/unapprove`, { method: "POST", body: {} });
      toast("Back to a draft: nothing goes out until you approve it again.");
    } catch (e) {
      toast(e.message, 9000);
    }
    renderContent();
  }));
  $("#contentBody").querySelectorAll("[data-publish]").forEach((b) => (b.onclick = async () => {
    const send = b.dataset.kind === "newsletter";
    if (!confirm(send ? "Send this week's digest by email to every family who asked for it, with one push to phones that opted in? This can't be undone." : `Publish this ${b.dataset.kind} on skillstar.in now?`)) return;
    b.disabled = true;
    try {
      await api(`/content/${encodeURIComponent(b.dataset.publish)}/publish`, { method: "POST", body: {} });
      toast(send ? "Digest queued for sending ✓ Its web page appears a few minutes after the last email goes out." : "Published ✓ The website is rebuilding: the page opens by direct link in about 5 minutes (posts linking it wait for it).", 9000);
    } catch (e) {
      toast(e.message, 9000);
    }
    renderContent();
  }));
}
$("#prevContent").onclick = () => (contentStart.setDate(contentStart.getDate() - 7), renderContent());
$("#nextContent").onclick = () => (contentStart.setDate(contentStart.getDate() + 7), renderContent());
$("#planContent").onclick = async () => {
  try {
    const r = await api("/content/plan", { method: "POST", body: { start: ymd(contentStart) } });
    toast(r.planned.length ? `Planned ${r.planned.length} item(s).` : "This week's content was planned already.");
    renderContent();
  } catch (e) {
    toast(e.message, 7000);
  }
};

// ── 🏆 Challenges ─────────────────────────────────────────────────────────
const isoLocal = (s) => (s ? localInput(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`) : "");
const openEntries = new Set();
async function renderChallenges() {
  const o = await api("/challenges");
  if (!o.connected) {
    $("#challengesBody").innerHTML = `<div class="checks"><div class="w">${esc(o.help)}</div></div>`;
    return;
  }
  $("#challengesBody").innerHTML = `<div id="chForm"></div>` + (o.challenges.map((c) => `<div class="conn" style="margin:10px 0" data-ch="${esc(c.id)}">
    <div class="bar"><h3 style="margin:0">🏆 ${esc(c.title)}</h3> <span class="st ${esc(c.phase)}">${esc(c.phase)}</span><span class="grow"></span>
      ${c.status === "draft" ? `<button class="ghost" data-chedit="${esc(c.id)}">✏️ Edit</button><button data-chpub="${esc(c.id)}">🚀 Publish</button>` : `<a href="${esc(o.site)}/challenges/${esc(c.slug)}" target="_blank" rel="noopener"><button class="ghost" type="button">Rules page ↗</button></a>`}</div>
    <p>${esc(c.summary)}</p>
    <p class="hint">Answer: <b>${esc(c.answer || "?")}</b> · ${esc(utcDay(c.startsAt))} – ${esc(utcDay(c.endsAt))} · ${c.prizeCredits} credits × up to ${c.maxWinners} winner(s) · entries ${c.entryCount ?? c.entries ?? 0}, correct ${c.correctCount ?? "–"}, winners ${c.winnerCount ?? c.winners ?? 0}</p>
    <p class="hint">Comment sources: ${(c.postLinks || []).map((l) => `${ICON[l.platform] || ""} ${l.url ? `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.platform)}</a>` : esc(l.platform)}`).join(" · ") || "none yet"}</p>
    <div class="bar">${["judging", "ended", "closed"].includes(c.phase) ? "" : `<button class="sm" data-chlaunch="${esc(c.id)}" title="Adds the launch poster (Instagram, Facebook, WhatsApp) and a YouTube Short of the same puzzle to the Calendar, made into drafts for you to approve. They go out only once the challenge is published.">📣 Make launch posts</button>`}
      <button class="ghost sm" data-chauto="${esc(c.id)}" title="Link the Studio posts that went out for this challenge">🔗 Link our posts</button>
      <input placeholder="or paste a YouTube / Instagram / Facebook post link" data-churl="${esc(c.id)}" style="flex:1;min-width:200px"><button class="ghost sm" data-chlink="${esc(c.id)}">Add</button>
      <button class="sm" data-chfetch="${esc(c.id)}" ${o.fetching ? "disabled" : ""}>💬 Fetch comments</button>
      <button class="ghost sm" data-chentries="${esc(c.id)}">${openEntries.has(c.id) ? "Hide entries" : "Entries"}</button></div>
    <div class="chentries"></div></div>`).join("") || `<p class="hint">No challenges yet.</p>`);
  const body = $("#challengesBody");
  const run = (sel, fn) => body.querySelectorAll(sel).forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      await fn(b);
    } catch (e) {
      toast(e.message, 9000);
    } finally {
      b.disabled = false;
    }
  }));
  run("[data-chpub]", async (b) => {
    if (!confirm("Publish this challenge on skillstar.in? Its rules page goes live and the launch post can go out.")) return;
    await api(`/challenges/${b.dataset.chpub}/publish`, { method: "POST", body: {} });
    toast("Challenge published ✓ Its rules page opens by direct link in about 5 minutes, while the website rebuilds (launch posts wait for it).", 9000);
    renderChallenges();
  });
  run("[data-chedit]", async (b) => challengeForm(o, o.challenges.find((c) => c.id === b.dataset.chedit)));
  run("[data-chlaunch]", async (b) => {
    const r = await api(`/challenges/${b.dataset.chlaunch}/launch-posts`, { method: "POST", body: { make: true } });
    toast(r.message, 7000);
    if (r.job) waitJob(r.job.id);
  });
  run("[data-chauto]", async (b) => {
    const r = await api(`/challenges/${b.dataset.chauto}/links`, { method: "POST", body: { auto: true } });
    toast(r.linked ? `Linked ${r.linked} post(s).` : "No published Studio post links this challenge yet.");
    renderChallenges();
  });
  run("[data-chlink]", async (b) => {
    const v = body.querySelector(`[data-churl="${b.dataset.chlink}"]`).value.trim();
    await api(`/challenges/${b.dataset.chlink}/links`, { method: "POST", body: { url: v } });
    toast("Linked ✓");
    renderChallenges();
  });
  run("[data-chfetch]", async (b) => {
    const job = await api(`/challenges/${b.dataset.chfetch}/fetch`, { method: "POST", body: {} });
    $("#challengeLog").hidden = false;
    for (;;) {
      const j = await api(`/jobs/${job.id}`);
      $("#challengeLog").textContent = j.log.join("\n") + (j.status === "failed" ? `\n✗ ${j.error}` : "") + (j.result ? `\n${j.result.inWindow} comment(s) in the window, ${j.result.withId} with an ID (${j.result.validIds} valid), ${j.result.correct} correct, ${j.result.unsure} to check${j.result.late ? `, ${j.result.late} outside the dates` : ""}.` : "");
      if (j.status !== "running") break;
      await new Promise((ok) => setTimeout(ok, 2000));
    }
    openEntries.add(b.dataset.chfetch);
    renderChallenges();
  });
  run("[data-chentries]", async (b) => {
    openEntries.has(b.dataset.chentries) ? openEntries.delete(b.dataset.chentries) : openEntries.add(b.dataset.chentries);
    renderChallenges();
  });
  for (const id of openEntries) {
    const box = body.querySelector(`[data-ch="${id}"] .chentries`);
    if (box) renderEntries(id, box).catch((e) => (box.innerHTML = `<p class="hint">${esc(e.message)}</p>`));
  }
}

async function renderEntries(id, box) {
  const v = await api(`/challenges/${id}/entries`);
  const member = (m) => (!m ? "" : m.valid === false ? "❌ unknown ID" : m.eligible === false ? `⚠️ ${esc(m.reason || "not eligible")}` : m.valid ? "✅ valid" : "?");
  const right = (e) => (e.correct === true ? "✅" : e.correct === false ? "❌" : "❓");
  box.innerHTML = v.entries.length ? `<div class="plan-scroll"><table class="entries"><thead><tr><th>When</th><th></th><th>Who</th><th>Their answer</th><th>SkillStar ID</th><th>Right?</th><th></th></tr></thead><tbody>${v.entries.map((e) => `<tr class="${e.suggested ? "win" : ""}" data-entry="${esc(e.id)}">
    <td class="nowrap">${esc(e.commentedAt ? new Date(e.commentedAt).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "")}</td><td>${ICON[e.platform] || ""}</td>
    <td>${e.link ? `<a href="${esc(e.link)}" target="_blank" rel="noopener">${esc(e.handle || "comment")}</a>` : esc(e.handle)}</td>
    <td>${esc(e.answer)}${e.suggestion ? `<div class="hint">✨ AI: ${e.suggestion.correct ? "right" : "wrong"} (${esc(e.suggestion.why)})</div>` : ""}</td>
    <td>${esc(e.skillstarId || "–")} <span class="hint">${member(e.member)}</span></td>
    <td class="nowrap">${right(e)}${e.confirmed ? "" : " <span class=\"hint\">auto</span>"} <button class="ghost sm" data-ok="1">✓</button><button class="ghost sm" data-ok="0">✗</button>${e.correct === null ? `<button class="ghost sm" data-sug="1" title="Ask the AI (it sees only the comment's words)">✨</button>` : ""}</td>
    <td class="nowrap">${e.status === "winner" ? `🏅 ${e.credits ? `${e.credits} credits` : "winner"}${e.code ? ` · code <code>${esc(e.code)}</code>` : ""}` : e.suggested ? `<button class="sm" data-award="1">🏅 Award</button>` : `<button class="ghost sm" data-award="1">Award</button>`}</td></tr>`).join("")}</tbody></table></div>
    <p class="hint">Highlighted = the suggested winners: the earliest right answers with a valid SkillStar ID, one per family (up to ${v.challenge.maxWinners}). You decide: Award pays the prize (credits to the family, or a code + message to send when there's no ID).</p>` : `<p class="hint">No entries yet: 💬 Fetch comments.</p>`;
  box.querySelectorAll("tr[data-entry]").forEach((tr) => {
    const eid = tr.dataset.entry;
    tr.querySelectorAll("[data-ok]").forEach((b) => (b.onclick = async () => {
      try {
        await api(`/challenges/${id}/entries/${eid}`, { method: "PATCH", body: { correct: b.dataset.ok === "1" } });
        renderEntries(id, box);
      } catch (e) {
        toast(e.message, 7000);
      }
    }));
    const sug = tr.querySelector("[data-sug]");
    if (sug) sug.onclick = async () => {
      try {
        await api(`/challenges/${id}/entries/${eid}/suggest`, { method: "POST", body: {} });
        renderEntries(id, box);
      } catch (e) {
        toast(e.message, 7000);
      }
    };
    const aw = tr.querySelector("[data-award]");
    if (aw) aw.onclick = async () => {
      if (!confirm("Award the prize to this entry? Credits go to the family behind the SkillStar ID (or SkillStar makes a code for you to send).")) return;
      aw.disabled = true;
      try {
        const r = await api(`/challenges/${id}/entries/${eid}/award`, { method: "POST", body: {} });
        if (r.method === "code") {
          await navigator.clipboard?.writeText(r.message || r.code).catch(() => {});
          alert(`Code ${r.code}\n\nSend this to the winner (copied):\n\n${r.message || ""}`);
        } else toast(`🏅 ${r.paid} credits sent to the family ✓`, 6000);
      } catch (e) {
        toast(e.message, 9000);
      }
      renderEntries(id, box);
    };
  });
}

function challengeForm(o, c = null) {
  const now = new Date();
  const start = c ? isoLocal(c.startsAt) : localInput(new Date(now.getTime() + 86400000).toISOString());
  const end = c ? isoLocal(c.endsAt) : localInput(new Date(now.getTime() + 8 * 86400000).toISOString());
  const [answer, ...also] = String(c?.answer || "").split("|").map((x) => x.trim());
  $("#chForm").innerHTML = `<form class="conn" style="margin:10px 0"><h3 style="margin-top:0">${c ? "Edit the draft" : "New challenge (a draft in SkillStar)"}</h3>
    <div class="bar"><input id="chIdea" placeholder="Your idea for the AI (optional), e.g. a shapes puzzle for Class 4" style="flex:1"><button type="button" class="ghost" id="chSuggest" ${o.writer ? "" : "disabled"}>✨ Suggest</button></div>
    <div class="two">
      <label class="field"><span>Title</span><input id="chTitle" maxlength="100" value="${esc(c?.title || "")}"></label>
      <label class="field"><span>Answer (short)</span><input id="chAnswer" maxlength="40" value="${esc(answer || "")}"></label>
    </div>
    <label class="field"><span>Question</span><textarea id="chQuestion" maxlength="600">${esc(c?.summary || "")}</textarea></label>
    <div class="two">
      <label class="field"><span>Also accept (comma separated)</span><input id="chAlso" value="${esc(also.join(", "))}"></label>
      <label class="field"><span>Why (shown after it ends)</span><input id="chWhy" maxlength="600" value="${esc(c?.answerExplanation || "")}"></label>
      <label class="field"><span>Opens</span><input id="chStart" type="datetime-local" value="${esc(start)}"></label>
      <label class="field"><span>Closes</span><input id="chEnd" type="datetime-local" value="${esc(end)}"></label>
      <label class="field"><span>Prize (credits per winner)</span><input id="chPrize" type="number" min="0" max="1000" value="${c?.prizeCredits ?? o.defaults.prizeCredits}"></label>
      <label class="field"><span>Winners (most)</span><input id="chWinners" type="number" min="1" max="100" value="${c?.maxWinners ?? o.defaults.maxWinners}"></label>
    </div>
    <p class="hint">How to enter is written for you: comment the answer + the family's SkillStar ID, one entry per family, the first right answers with a valid ID win; never likes, follows or shares. Rules: SkillStar's standard rules.</p>
    <div class="bar"><span class="grow"></span><button type="button" class="ghost" id="chCancel">Cancel</button><button type="submit">💾 Save draft</button></div></form>`;
  $("#chCancel").onclick = () => ($("#chForm").innerHTML = "");
  $("#chSuggest").onclick = async () => {
    try {
      toast("Asking the AI…", 30000);
      const j = await api("/challenges/suggest", { method: "POST", body: { prompt: $("#chIdea").value } });
      $("#chTitle").value = j.title || "";
      $("#chQuestion").value = j.question || "";
      $("#chAnswer").value = j.answer || "";
      $("#chAlso").value = (j.alsoAccept || []).join(", ");
      $("#chWhy").value = j.explanation || "";
      toast("Check the puzzle and its answer yourself before saving.", 6000);
    } catch (e) {
      toast(e.message, 8000);
    }
  };
  $("#chForm form").onsubmit = async (ev) => {
    ev.preventDefault();
    const body = { title: $("#chTitle").value, question: $("#chQuestion").value, answer: $("#chAnswer").value, alsoAccept: $("#chAlso").value.split(",").map((x) => x.trim()).filter(Boolean), explanation: $("#chWhy").value, startsAt: new Date($("#chStart").value).toISOString(), endsAt: new Date($("#chEnd").value).toISOString(), prizeCredits: Number($("#chPrize").value), maxWinners: Number($("#chWinners").value) };
    try {
      await api(c ? `/challenges/${c.id}` : "/challenges", { method: c ? "PATCH" : "POST", body });
      toast("Draft saved in SkillStar ✓");
      renderChallenges();
    } catch (e) {
      toast(e.message, 9000);
    }
  };
}
$("#newChallenge").onclick = async () => {
  try {
    const o = await api("/challenges");
    if (!o.connected) return toast(o.help, 9000);
    challengeForm(o);
  } catch (e) {
    toast(e.message, 7000);
  }
};

// ── 🎉 Important days (Plan tab) + wishes / bonus banners ─────────────────
let wishesFor = null;
function openWishes(x) {
  wishesFor = x;
  $("#wDay").textContent = `${x.name}, ${new Date(`${x.date}T00:00:00`).toLocaleDateString([], { day: "numeric", month: "long" })}`;
  $("#wTitle").value = `Happy ${x.name}!`;
  $("#wMsg").value = "";
  $("#wCredits").value = 0;
  $("#wPush").checked = false;
  $("#wBadge").checked = false;
  $("#wBadgeName").value = `${x.name} star`;
  $("#wFrom").value = `${x.date}T00:00`;
  const next = new Date(`${x.date}T00:00:00`);
  next.setDate(next.getDate() + 1);
  $("#wTo").value = `${ymd(next)}T00:00`;
  $("#wishesDlg").showModal();
}
$("#wCancel").onclick = () => $("#wishesDlg").close();
$("#wAi").onclick = async (ev) => {
  ev.preventDefault();
  const btn = $("#wAi");
  btn.disabled = true;
  btn.textContent = "✨ Writing…";
  try {
    const r = await api(`/days/${encodeURIComponent(wishesFor.dayId)}/wishes-ai`, { method: "POST", body: { date: wishesFor.date, credits: Number($("#wCredits").value) || 0, badge: $("#wBadge").checked, hint: $("#wMsg").value.trim() } });
    $("#wTitle").value = r.title;
    $("#wMsg").value = r.message;
    $("#wEmoji").value = r.emoji;
    $("#wBadgeName").value = r.badgeName;
    $("#wBadgeIcon").value = r.badgeIcon;
    toast("Written by AI: read it, edit anything, then Save draft.", 6000);
  } catch (e) {
    toast(e.message, 9000);
  } finally {
    btn.disabled = false;
    btn.textContent = "✨ Write with AI";
  }
};
$("#wCredits").oninput = () => ($("#wPush").checked = Number($("#wCredits").value) > 0 || $("#wPush").checked);
$("#wGo").onclick = async () => {
  try {
    const credits = Number($("#wCredits").value) || 0;
    await api(`/days/${encodeURIComponent(wishesFor.dayId)}/wishes`, { method: "POST", body: { date: wishesFor.date, title: $("#wTitle").value, message: $("#wMsg").value, emoji: $("#wEmoji").value, credits, push: $("#wPush").checked, badge: $("#wBadge").checked, badgeName: $("#wBadgeName").value, badgeIcon: $("#wBadgeIcon").value, startsAt: new Date($("#wFrom").value).toISOString(), endsAt: new Date($("#wTo").value).toISOString() } });
    toast("Banner draft saved in SkillStar. Click Activate when you're ready.", 7000);
    $("#wishesDlg").close();
    renderPlan();
  } catch (e) {
    toast(e.message, 9000);
  }
};

function daysCard(d) {
  if (!d) return "";
  const u = d.upcoming;
  const planCell = (x) => {
    if (x.plan?.skipped) return `<span class="hint">no banner</span>`;
    if (x.plan?.promotionId) return `${statusChip(x.plan.status)} <span class="hint">${x.plan.credits ? `${x.plan.credits} credits` : "wishes only"}${x.plan.push ? " · push" : ""}${x.plan.badge ? " · badge" : ""}</span> ${x.plan.status === "active" ? `<button class="ghost sm" data-deact="${esc(x.dayId)}|${x.date}">Switch off</button>` : `<button class="sm" data-activate="${esc(x.dayId)}|${x.date}">✅ Activate</button> <button class="ghost sm" data-wish="${esc(x.dayId)}|${x.date}">Edit</button>`}`;
    return `<button class="ghost sm" data-wish="${esc(x.dayId)}|${x.date}">🎉 Plan wishes / bonus</button>${x.tier === "major" ? ` <button class="ghost sm" data-skip="${esc(x.dayId)}|${x.date}">No banner</button>` : ""}`;
  };
  return `<details class="plan-sec" open><summary>🎉 Important days <span class="hint">${u.reminders.length ? `<b class="bad-t">${u.reminders.length} need a banner plan</b>` : "next 21 days"}</span></summary>
    <p class="hint">${!has("content") ? "Major days get a wishes poster when the week is planned; the others are ideas for you." : `Each day gets a wishes poster and a reel / YouTube Short about its story (✨ Make this week's posts adds them). Major days remind you to plan a banner in SkillStar: wishes only by default, credits only if you choose; it stays a draft until you click Activate.`}</p>
    ${table(["Date", "Day", "Why", ...(has("content") ? ["Banner"] : [])], u.days.map((x) => [esc(new Date(`${x.date}T00:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })), `${esc(x.name)} ${x.tier === "major" ? '<span class="pill">major</span>' : ""}`, esc(x.note), ...(has("content") ? [planCell(x)] : [])]))}
    ${u.needDates.length ? `<h4>Festivals without a confirmed date</h4><p class="hint">Never guessed: import them from Google's Holidays in India calendar (uses the Search service account; turn on the Google Calendar API in its project) or type the date.</p>
      <div class="bar"><button class="ghost sm" id="daysImport">📥 Import festival dates from Google</button></div>
      ${u.needDates.map((x) => `<div class="bar" style="margin:4px 0"><span style="min-width:180px">${esc(x.name)}</span><input type="date" data-dateinput="${esc(x.id)}"><button class="ghost sm" data-setdate="${esc(x.id)}">Confirm date</button></div>`).join("")}` : ""}
    <details><summary class="hint">All important days (${d.days.length}) · add your own</summary>
      <form id="dayAdd" class="bar" style="margin:8px 0"><input id="dName" placeholder="Name" required maxlength="80"><input id="dMd" placeholder="MM-DD (every year)" style="width:130px"><input id="dDate" type="date" title="or one date"><select id="dKind"><option>observance</option><option>national</option><option>festival</option><option>gulf</option></select><select id="dTier"><option>minor</option><option>major</option></select><input id="dNote" placeholder="Why it matters (one line)" style="flex:1"><button type="submit" class="sm">➕ Add</button></form>
      ${table(["When", "Day", "Kind", "Tier", ""], d.days.map((x) => [x.md ? esc(x.md) : whenCell(x), esc(x.name), esc(x.kind), esc(x.tier), `<button class="ghost sm" data-tier="${esc(x.id)}|${x.tier === "major" ? "minor" : "major"}">make ${x.tier === "major" ? "minor" : "major"}</button> <button class="ghost sm danger" data-rmday="${esc(x.id)}">Remove</button>`]))}
    </details></details>`;
}

// A moving festival's dates: upcoming ones with ✕ (removed dates are remembered, so Google's
// import never re-adds them), plus a box to add the right date yourself.
function whenCell(x) {
  const today = ymd(new Date());
  const dates = (x.dates || []).filter((y) => y.confirmed && y.date >= today);
  const chips = dates.map((y) => `<span class="pill" title="${y.source === "google" ? "from Google's Holidays in India calendar" : "added by you"}">${esc(y.date)}${y.source === "google" ? " · Google" : ""} <button type="button" class="ghost sm" data-rmdate="${esc(x.id)}|${esc(y.date)}" title="Remove this date (the import won't add it back)">✕</button></span>`).join(" ");
  return `${chips || '<span class="hint">no date yet</span>'}<div class="bar" style="margin-top:4px"><input type="date" data-dateinput="${esc(x.id)}"><button type="button" class="ghost sm" data-setdate="${esc(x.id)}">Add date</button></div>`;
}

function wireDays(d) {
  if (!d) return;
  const find = (v) => {
    const [dayId, date] = v.split("|");
    return d.upcoming.days.find((x) => x.dayId === dayId && x.date === date) || { dayId, date, name: dayId };
  };
  const click = (sel, fn) => document.querySelectorAll(sel).forEach((b) => (b.onclick = async (ev) => {
    ev.preventDefault();
    b.disabled = true;
    try {
      await fn(b);
    } catch (e) {
      toast(e.message, 9000);
    } finally {
      b.disabled = false;
    }
  }));
  click("[data-wish]", async (b) => openWishes(find(b.dataset.wish)));
  click("[data-skip]", async (b) => {
    const x = find(b.dataset.skip);
    await api(`/days/${encodeURIComponent(x.dayId)}/skip`, { method: "POST", body: { date: x.date } });
    renderPlan();
  });
  click("[data-activate]", async (b) => {
    const x = find(b.dataset.activate);
    if (!confirm(`Switch on the ${x.name} banner in SkillStar? Families see it in its window${x.plan?.credits ? ` and can claim ${x.plan.credits} credits` : ""}${x.plan?.push ? "; phones that opted in get a push" : ""}.`)) return;
    await api(`/days/${encodeURIComponent(x.dayId)}/activate`, { method: "POST", body: { date: x.date } });
    toast("Banner switched on ✓");
    renderPlan();
  });
  click("[data-deact]", async (b) => {
    const x = find(b.dataset.deact);
    await api(`/days/${encodeURIComponent(x.dayId)}/deactivate`, { method: "POST", body: { date: x.date } });
    renderPlan();
  });
  click("#daysImport", async () => {
    const r = await api("/days/import", { method: "POST", body: {} });
    toast(`${r.added} festival date(s) added from Google.`, 6000);
    renderPlan();
  });
  click("[data-setdate]", async (b) => {
    const v = b.previousElementSibling?.value; // the date box beside this button (a festival can show two)
    if (!v) return toast("Pick a date first.", 4000);
    await api(`/days/${encodeURIComponent(b.dataset.setdate)}/date`, { method: "POST", body: { date: v, confirmed: true } });
    renderPlan();
  });
  click("[data-rmdate]", async (b) => {
    const [id, date] = b.dataset.rmdate.split("|");
    if (!confirm(`Remove ${date}? The Google import won't add this date back.`)) return;
    await api(`/days/${encodeURIComponent(id)}/date`, { method: "POST", body: { date, remove: true } });
    renderPlan();
  });
  click("[data-tier]", async (b) => {
    const [id, tier] = b.dataset.tier.split("|");
    await api(`/days/${encodeURIComponent(id)}`, { method: "PATCH", body: { tier } });
    renderPlan();
  });
  click("[data-rmday]", async (b) => {
    if (!confirm("Remove this important day?")) return;
    await api(`/days/${encodeURIComponent(b.dataset.rmday)}`, { method: "DELETE" });
    renderPlan();
  });
  const form = $("#dayAdd");
  if (form) form.onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      await api("/days", { method: "POST", body: { name: $("#dName").value, md: $("#dMd").value.trim() || undefined, date: $("#dDate").value || undefined, kind: $("#dKind").value, tier: $("#dTier").value, note: $("#dNote").value } });
      renderPlan();
    } catch (e) {
      toast(e.message, 7000);
    }
  };
}

async function remindersBadge() {
  const r = await api("/reminders").catch(() => null);
  const b = $("#planBadge");
  if (!r || !b) return;
  b.hidden = !r.days;
  b.textContent = r.days;
}

// What's live in SkillStar (studio /live): ✨ Make a post for each.
function liveRows(c) {
  const l = c.live;
  if (!l) return c.skillstarConnected ? `<p class="hint">Couldn't read what's live in SkillStar${c.liveError ? `: ${esc(c.liveError)}` : ""}.</p>` : `<p class="hint">Connect SkillStar (Settings → General → SkillStar Studio token) to see festival bonuses, grand tests and new tests here.</p>`;
  const btn = (kind, id, label) => `<button class="ghost sm" data-live="${kind}|${esc(String(id))}" title="Adds an idea on the next free day (a draft when an AI agent is set). Never approved automatically.">✨ Make a post</button> ${label || ""}`;
  const rows = [
    ...(l.promotions || []).map((p) => `<div class="conn"><b>${esc(p.emoji || "🎉")} ${esc(p.title)}</b> <span class="pill">${esc(p.status)}</span><p class="hint">${p.credits ? `${p.credits} credits per family` : "wishes only"} · ${esc(utcDay(p.startsAt))} – ${esc(utcDay(p.endsAt))}</p>${btn("promotion", p.id)}</div>`),
    ...(l.grandTests || []).map((g) => `<div class="conn"><b>📝 ${esc(g.title)}</b> <span class="pill">${esc(g.status)}</span><p class="hint">${esc(g.examFamily || "")} · ${esc((g.classes || []).join(", "))} · ${esc(utcDay(g.startsAt))} – ${esc(utcDay(g.endsAt))}</p>${btn("grandTest", g.id)}</div>`),
    ...(l.newContent || []).slice(0, 6).map((n, i) => `<div class="conn"><b>🆕 ${esc(n.name)}</b><p class="hint">${esc(n.kind)} · ${esc(n.examFamily || "")} ${esc((n.classes || []).join(", "))}</p>${btn("newContent", i)}</div>`),
    l.referral?.inviteCredits ? `<div class="conn"><b>💌 Invite rewards</b><p class="hint">${l.referral.inviteCredits} credits each${l.referral.ambassadorCredits ? `, ambassadors ${l.referral.ambassadorCredits}` : ""}</p>${btn("referral", "1")}</div>` : "",
    l.classGroups?.enabled ? `<div class="conn"><b>👩‍🏫 Class groups</b><p class="hint">${l.classGroups.activeClasses} active classes</p>${btn("classGroups", "1")}</div>` : "",
  ].filter(Boolean);
  return rows.length ? `<h4>Live in SkillStar now</h4><div class="cards">${rows.join("")}</div>` : `<p class="hint">Nothing special is live in SkillStar right now.</p>`;
}
function wireLive() {
  document.querySelectorAll("[data-live]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      const [kind, id] = b.dataset.live.split("|");
      const r = await api("/community/live-idea", { method: "POST", body: { kind, id, make: true } });
      toast(r.message, 6000);
      if (r.job) waitJob(r.job.id);
    } catch (e) {
      toast(e.message, 8000);
    } finally {
      b.disabled = false;
    }
  }));
}

// ── Search ────────────────────────────────────────────────────────────────
// Five views over one /api/search overview: what to do next, every page (with send /
// check controls), search data from Google and Bing, SEO/GEO health, AI visibility.
let searchView = localStorageGet("studio:searchView") || "todo";
let searchFilter = localStorageGet("studio:searchFilter") || "problems";
let searchData = null;
const picked = new Set();
const num = (n) => Number(n || 0).toLocaleString("en-IN");
const when = (d) => (d ? new Date(d).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "never");
const shortUrl = (u) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
const IMPACT_CLASS = { high: "e", medium: "w", low: "g" };
const AREA = { indexing: "🗂 Indexing", seo: "🏷 SEO", geo: "🤖 GEO", content: "✍️ Content", ai: "✨ AI answers" };

function pageState(p) {
  if (!p.inSitemap) return `<span class="hint">left the sitemap ${esc(when(p.removedAt))}</span>`;
  if (p.own?.problem) return `<span class="bad-t">✗ ${esc(p.own.problem)}</span>`;
  if (p.google?.problem) return `<span class="bad-t">✗ Google: ${esc(p.google.problem)}</span>`;
  if (p.google?.indexed) return `<span class="ok-t">✓ indexed</span>`;
  if (p.google) return `<span class="warn-t">${esc(p.google.coverageState || "not indexed yet")}</span>`;
  return p.own ? `<span class="ok-t">✓ page OK</span> <span class="hint">· Google not checked yet</span>` : `<span class="hint">not checked yet</span>`;
}

function searchTable(headers, rows) {
  if (!rows.length) return `<p class="hint">Nothing yet.</p>`;
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr>${headers.map(([h, n]) => `<th class="${n ? "n" : ""}">${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

const ideaBtn = (query, url = "") => `<button class="ghost sm" data-idea="${esc(query)}" data-url="${esc(url)}" title="Add an idea post about this search (and make it into a draft if the Studio has a maker)">✨ Make a post</button>`;
const queryRows = (list, idea = false) => list.map((q) => `<tr><td>${esc(q.key)}</td><td class="n">${num(q.clicks)}</td><td class="n">${num(q.impressions)}</td><td class="n">${q.ctr}%</td><td class="n">${q.position}</td>${idea ? `<td class="nowrap">${ideaBtn(q.key)} ${guideLink(q.key)}</td>` : ""}</tr>`);
const QUERY_HEAD = [["Search"], ["Clicks", 1], ["Impressions", 1], ["CTR", 1], ["Position", 1]];
const scoreClass = (s) => (s == null ? "" : s >= 90 ? "ok-t" : s >= 70 ? "warn-t" : "bad-t");

function pageMatches(p, f) {
  if (f === "problems") return p.inSitemap && (p.own?.problem || p.google?.problem);
  if (f === "notIndexed") return p.inSitemap && p.google && !p.google.indexed;
  if (f === "pending") return p.pending?.length;
  if (f === "seo") return p.inSitemap && p.seo?.issues?.length;
  if (f.startsWith("seo:")) return p.inSitemap && p.seo?.issues?.includes(f.slice(4));
  if (f === "gone") return !p.inSitemap;
  return p.inSitemap;
}

async function renderSearch() {
  const o = (searchData = await api("/search"));
  $("#searchRun").disabled = o.running;
  $("#searchRun").textContent = o.running ? "⏳ Checking…" : "🔎 Run check now";
  $("#searchNext").textContent = o.enabled ? `Next daily check ${when(o.nextRunAt)}` : "Daily check is off (Settings → Search)";
  document.querySelectorAll("#searchViews button").forEach((b) => b.classList.toggle("on", b.dataset.view === searchView));
  const d = o.searchData;
  const stats = `<div class="stats">
      <div class="stat"><span>Pages in sitemap</span><b>${num(o.counts.listed)}</b></div>
      <div class="stat"><span>Indexed by Google</span><b>${o.configured.google ? num(o.counts.indexed) : "–"}</b><span class="hint" style="text-transform:none">${o.configured.google ? `of ${num(o.counts.inspected)} checked` : "needs the Google key"}</span></div>
      <div class="stat"><span>Can't be indexed</span><b class="${o.counts.problems ? "bad-t" : "ok-t"}">${num(o.counts.problems)}</b></div>
      <div class="stat"><span>SEO health</span><b class="${scoreClass(o.counts.seoScore)}">${o.counts.seoScore ?? "–"}<small style="font-size:14px">/100</small></b></div>
      <div class="stat"><span>AI answers naming us</span><b>${o.ai.latest ? `${o.ai.latest.mentioned}/${o.ai.latest.asked}` : "–"}</b>${o.ai.latest ? `<span class="hint" style="text-transform:none">${o.ai.latest.cited} cite skillstar.in</span>` : ""}</div>
      <div class="stat"><span>Google clicks · 28 days</span><b>${d ? num(d.totals.clicks) : "–"}</b>${d ? `<span class="hint" style="text-transform:none">${num(d.totals.impressions)} impressions</span>` : ""}</div>
      <div class="stat"><span>Bing clicks · 28 days</span><b>${o.bingData ? num(o.bingData.totals.clicks) : "–"}</b>${o.bingData ? `<span class="hint" style="text-transform:none">${num(o.bingData.totals.impressions)} impressions</span>` : ""}</div>
    </div>`;
  const view = { todo: searchTodo, pages: searchPages, data: searchDataView, health: searchHealth, ai: searchAi }[searchView] || searchTodo;
  $("#searchBody").innerHTML = stats + view(o);
  wireSearch(o);
}

function engineRows(o) {
  const rows = Object.entries(o.engines).map(([id, e]) => {
    const r = e.result;
    const state = r?.error ? `<span class="bad-t">✗ ${esc(r.error)}</span>` : r ? `<span class="ok-t">✓ ${r.sent ? `took ${num(r.sent)}` : "up to date"}</span>` : `<span class="hint">not tried yet</span>`;
    return `<tr><td>${esc(e.name)}${id === "bingApi" ? ' <span class="hint">(Webmaster API)</span>' : ""}</td><td>${state}</td><td class="n">${num(e.pending)}</td></tr>`;
  });
  return searchTable([["Engine"], ["Last answer"], ["Waiting", 1]], rows);
}

function searchTodo(o) {
  const last = o.latest;
  const gaps = o.gaps || [];
  return `
    <h3>What to do next <span class="hint">(biggest first)</span></h3>
    ${gaps.length ? `<div class="gaps">${gaps.map((g, i) => `<div class="gap ${IMPACT_CLASS[g.impact]}">
        <div class="gap-h"><span class="tag">${AREA[g.area] || esc(g.area)}</span><b>${esc(g.title)}</b></div>
        <div class="hint">${esc(g.detail)}</div>
        ${g.action ? `<div class="gap-a">${gapAction(g.action, i)}</div>` : ""}
      </div>`).join("")}</div>` : `<div class="checks"><div class="g">Nothing urgent. Keep posting, and check the AI visibility view.</div></div>`}
    <h3>Search engines <span class="hint">(told about new, changed and removed pages)</span></h3>
    ${Object.keys(o.engines).length ? engineRows(o) : `<p class="hint">IndexNow is off and there's no Bing key (Settings → Search).</p>`}
    <h3>Last check</h3>
    ${last ? `<p class="hint">${esc(when(last.startedAt))} · ${esc(last.trigger)} · <b>${esc(last.status)}</b>
      ${last.steps.sitemap ? ` · ${last.steps.sitemap.added} new, ${last.steps.sitemap.changed} changed, ${last.steps.sitemap.removed} gone` : ""}
      ${last.steps.google?.inspected != null ? ` · Google checked ${last.steps.google.inspected}` : ""}
      ${last.steps.ai?.asked != null ? ` · AI asked ${last.steps.ai.asked}` : ""}</p>
      ${(() => {
        const notes = last.notes.filter((n) => !/ (is|are) off/.test(n));
        return notes.length ? `<p class="hint">${notes.map(esc).join("<br>")}</p>` : "";
      })()}` : `<p class="hint">No check has run yet. Click “Run check now”.</p>`}`;
}

// A parent guide is written and published in SkillStar's admin panel; this only opens it with the topic.
const guideLink = (query) => searchData?.guideEditorUrl ? `<a class="btn-link" href="${esc(`${searchData.guideEditorUrl}?topic=${encodeURIComponent(query)}`)}" target="_blank" rel="noopener" title="Open SkillStar's guide editor with this topic (Claude can draft it: create_guide_draft)">✍️ Write a guide</a>` : "";

function gapAction(a, i) {
  if (a.kind === "idea") return `${ideaBtn(a.query, a.url || "")} ${a.guide ? guideLink(a.query) : ""}`;
  if (a.kind === "filter") return `<button class="ghost sm" data-filter="${esc(a.filter)}">Show the pages</button>`;
  if (a.kind === "notify") return `<button class="ghost sm" data-act="notify-pending">📣 Send them now</button>`;
  if (a.kind === "settings") return `<button class="ghost sm" data-act="settings">⚙️ Settings → Search</button>`;
  if (a.kind === "ai") return `<button class="ghost sm" data-view-go="ai">Add target queries</button>`;
  if (a.kind === "open") return `<a class="btn-link" href="${esc(a.url)}" target="_blank" rel="noopener">Open the page ↗</a>`;
  return "";
}

function searchPages(o) {
  const pages = o.pages.filter((p) => pageMatches(p, searchFilter));
  const codes = Object.keys(o.health?.issues || {});
  return `
    <div class="bar" style="margin-top:6px"><h3 style="margin:0">Pages <span class="hint">(${num(pages.length)})</span></h3><span class="grow"></span>
      <select id="searchFilter">
        <option value="problems">Can't be indexed</option><option value="notIndexed">Not in Google yet</option>
        <option value="pending">Waiting to be sent</option><option value="seo">With SEO issues</option>
        ${codes.map((c) => `<option value="seo:${esc(c)}">SEO: ${esc(c)}</option>`).join("")}
        <option value="all">All in the sitemap</option><option value="gone">Left the sitemap</option>
      </select></div>
    <div class="bar" style="margin:8px 0">
      <label class="hint"><input type="checkbox" id="pickAll"> select all shown</label><span class="grow"></span>
      <span class="hint" id="pickCount">${picked.size} selected</span>
      <button class="ghost sm" data-act="notify-picked" ${picked.size ? "" : "disabled"} title="IndexNow engines and the Bing API, even if they were told before">📣 Send to search engines</button>
      <button class="ghost sm" data-act="inspect-picked" ${picked.size && o.configured.google ? "" : "disabled"} title="Google URL Inspection, up to 20 at a time">🔍 Check in Google now</button>
    </div>
    ${searchTable([[""], ["Page"], ["Changed"], ["State"], ["SEO", 1], ["Waiting for"], ["Google crawled"]], pages.map((p) => `<tr>
      <td><input type="checkbox" data-pick="${esc(p.url)}" ${picked.has(p.url) ? "checked" : ""}></td>
      <td><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(shortUrl(p.url))}</a></td>
      <td>${esc(p.lastmod)}</td><td>${pageState(p)}</td>
      <td class="n" title="${esc((p.seo?.issues || []).join(", "))}"><span class="${scoreClass(p.seo?.score)}">${p.seo ? p.seo.score : "–"}</span></td>
      <td class="hint">${p.pending?.length ? esc(p.pending.map((c) => o.engines[c]?.name || c).join(", ")) : "–"}</td>
      <td class="hint">${p.google?.lastCrawlTime ? esc(when(p.google.lastCrawlTime)) : "–"}</td></tr>`))}`;
}

function searchDataView(o) {
  const d = o.searchData;
  const b = o.bingData;
  const trend = o.trend.slice(-10).reverse();
  if (!d && !b) return `<div class="checks"><div class="w">No search data yet: connect Google Search Console and/or Bing Webmaster Tools (Settings → Search).</div></div>`;
  return `
    ${d ? `<h3>Google: close to page one <span class="hint">(position 5–20, ${esc(d.start)} to ${esc(d.end)})</span></h3>
      <p class="hint">Searches where a page already shows up but not near the top: good subjects for a post that links to that page, or for more content on it.</p>
      ${searchTable([...QUERY_HEAD, [""]], queryRows(d.opportunities, true))}
      <h3>Google: top searches</h3>${searchTable([...QUERY_HEAD, [""]], queryRows(d.queries.slice(0, 25), true))}
      <h3>Google: top pages</h3>${searchTable([["Page"], ["Clicks", 1], ["Impressions", 1], ["CTR", 1], ["Position", 1]], d.pages.slice(0, 25).map((q) => `<tr><td><a href="${esc(q.key)}" target="_blank" rel="noopener">${esc(shortUrl(q.key))}</a></td><td class="n">${num(q.clicks)}</td><td class="n">${num(q.impressions)}</td><td class="n">${q.ctr}%</td><td class="n">${q.position}</td></tr>`))}` : ""}
    ${trend.length > 1 ? `<h3>Google trend <span class="hint">(28-day totals at each check)</span></h3>${searchTable([["Data up to"], ["Clicks", 1], ["Impressions", 1], ["Avg position", 1]], trend.map((t) => `<tr><td>${esc(t.end)}</td><td class="n">${num(t.clicks)}</td><td class="n">${num(t.impressions)}</td><td class="n">${t.position}</td></tr>`))}` : ""}
    ${b ? `<h3>Bing: close to page one <span class="hint">(${esc(b.start)} to ${esc(b.end)})</span></h3>
      ${searchTable([...QUERY_HEAD, [""]], queryRows(b.opportunities, true))}
      <h3>Bing: top searches</h3>${searchTable([...QUERY_HEAD, [""]], queryRows(b.queries.slice(0, 25), true))}
      ${b.crawlIssues.length ? `<h3>Bing: crawl issues</h3>${searchTable([["Page"], ["Issue"], ["HTTP", 1]], b.crawlIssues.map((i) => `<tr><td><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(shortUrl(i.url))}</a></td><td>${esc(i.issue)}</td><td class="n">${esc(i.httpCode)}</td></tr>`))}` : ""}` : ""}`;
}

function searchHealth(o) {
  const h = o.health;
  if (!h) return `<p class="hint">Run a check to see the site's health.</p>`;
  const issues = Object.entries(h.issues).sort((a, b) => b[1] - a[1]);
  const types = Object.entries(h.schemaTypes).sort((a, b) => b[1] - a[1]);
  return `
    <h3>SEO <span class="hint">(every page in the sitemap, score ${h.score ?? "–"}/100)</span></h3>
    ${issues.length ? searchTable([["Issue"], ["Pages", 1], [""]], issues.map(([code, n]) => `<tr><td>${esc(o.health.messages?.[code] || code)}</td><td class="n">${num(n)}</td><td><button class="ghost sm" data-filter="seo:${esc(code)}">Show</button></td></tr>`)) : `<div class="checks"><div class="g">Every page has a good title, description, heading, structured data and social card.</div></div>`}
    <h3>GEO: can AI answer engines read and quote us?</h3>
    <div class="checks">
      <div class="${h.llmsTxt ? "g" : "w"}">${h.llmsTxt ? "✓ /llms.txt is there" : "No /llms.txt: a short Markdown guide to the site for AI engines (ships with the website)."}</div>
      <div class="${h.withSchema === h.pagesChecked ? "g" : "w"}">Structured data on ${num(h.withSchema)} of ${num(h.pagesChecked)} pages${types.length ? `: ${types.map(([t, n]) => `${esc(t)} ${n}`).join(" · ")}` : ""}</div>
    </div>
    ${searchTable([["Crawler"], ["For"], ["Kind"], ["robots.txt"]], h.bots.map((b) => `<tr><td>${esc(b.agent)}</td><td>${esc(b.who)}</td><td class="hint">${esc(b.kind)}</td><td>${b.allowed ? '<span class="ok-t">✓ allowed</span>' : `<span class="${b.kind === "training" ? "warn-t" : "bad-t"}">✗ blocked</span>`}</td></tr>`))}
    <p class="hint">Search and answer crawlers decide whether Google, Bing, ChatGPT, Claude and Perplexity can show or quote the site. Training crawlers don't affect search: allowing them is the owner's choice.</p>`;
}

function searchAi(o) {
  const ai = o.ai;
  const results = ai.results || [];
  const setup = !ai.providers.length ? `<div class="checks"><div class="w">Pick an AI in Settings → Search → “AI visibility: ask” (its key goes under AI: writing / AI: pictures). Now: ${esc(ai.configured)}.</div></div>` : "";
  const mark = (r) => (r.error ? `<span class="bad-t">✗ ${esc(r.error)}</span>` : r.cited ? `<span class="ok-t">✓ cites ${esc(app.site)}</span>` : r.mentioned ? `<span class="warn-t">~ names ${esc(app.name)}</span>` : '<span class="bad-t">✗ not named</span>');
  const change = (r) => (!r.was || r.error ? "" : r.mentioned && !r.was.mentioned ? " ⬆️" : !r.mentioned && r.was.mentioned ? " ⬇️" : "");
  return `
    ${setup}
    <div class="bar" style="margin-top:6px"><h3 style="margin:0">Target queries <span class="hint">(${ai.queries.length}; the first ${ai.maxQueries} are asked every ${ai.every} days)</span></h3><span class="grow"></span>
      <button class="ghost sm" data-act="ai-suggest">💡 Suggest</button>
      <button class="sm" data-act="ai-run" ${ai.providers.length && ai.queries.length && !ai.running ? "" : "disabled"}>${ai.running ? "⏳ Asking…" : "✨ Check now"}</button></div>
    <form id="aiAdd" class="bar" style="margin:8px 0"><input id="aiQuery" placeholder="What a parent would type, e.g. best app for IMO class 5 practice" style="flex:1;min-width:200px"><button class="ghost sm">Add</button></form>
    <div id="aiSuggest"></div>
    ${ai.queries.length ? `<div class="chips">${ai.queries.map((q) => `<span class="chip">${esc(q.query)} <button class="x" data-del-query="${esc(q.query)}" title="Remove">×</button></span>`).join("")}</div>` : `<p class="hint">No target queries yet: add the searches you want SkillStar to be the answer for, or click Suggest.</p>`}
    ${ai.latest ? `<h3>Latest answers <span class="hint">(${esc(when(ai.latest.at))})</span></h3>
      ${searchTable([["Query"], ["AI"], [app.name], ["Cited instead"], [""]], results.map((r) => `<tr><td>${esc(r.query)}</td><td class="hint">${esc(r.provider)}</td><td>${mark(r)}${change(r)}</td><td class="hint">${esc((r.competitors || []).slice(0, 4).join(", "))}</td><td class="nowrap">${r.mentioned || r.error ? "" : `${ideaBtn(r.query)} ${guideLink(r.query)}`}</td></tr>`))}
      ${ai.competitors.length ? `<h3>Sites AI answers cite most</h3>${searchTable([["Site"], ["Answers", 1]], ai.competitors.map((c) => `<tr><td>${esc(c.domain)}</td><td class="n">${num(c.answers)}</td></tr>`))}` : ""}
      ${ai.history.length > 1 ? `<h3>Over time</h3>${searchTable([["Check"], ["Asked", 1], ["Named us", 1], ["Cited us", 1]], ai.history.slice().reverse().map((h) => `<tr><td>${esc(when(h.at))}</td><td class="n">${h.asked}</td><td class="n">${h.mentioned}</td><td class="n">${h.cited}</td></tr>`))}` : ""}` : ""}`;
}

function wireSearch(o) {
  const body = $("#searchBody");
  const f = $("#searchFilter");
  if (f) {
    if (![...f.options].some((x) => x.value === searchFilter)) searchFilter = "all";
    f.value = searchFilter;
    f.onchange = (e) => {
      searchFilter = e.target.value;
      localStorageSet("studio:searchFilter", searchFilter);
      renderSearch();
    };
  }
  const pickAll = $("#pickAll");
  if (pickAll) {
    pickAll.onchange = () => {
      body.querySelectorAll("[data-pick]").forEach((c) => {
        c.checked = pickAll.checked;
        pickAll.checked ? picked.add(c.dataset.pick) : picked.delete(c.dataset.pick);
      });
      renderSearch();
    };
  }
  body.querySelectorAll("[data-pick]").forEach((c) => (c.onchange = () => {
    c.checked ? picked.add(c.dataset.pick) : picked.delete(c.dataset.pick);
    $("#pickCount").textContent = `${picked.size} selected`;
    body.querySelector('[data-act="notify-picked"]').disabled = !picked.size;
    body.querySelector('[data-act="inspect-picked"]').disabled = !picked.size || !o.configured.google;
  }));
  body.querySelectorAll("[data-filter]").forEach((b) => (b.onclick = () => {
    searchFilter = b.dataset.filter;
    localStorageSet("studio:searchFilter", searchFilter);
    setSearchView("pages");
  }));
  body.querySelectorAll("[data-view-go]").forEach((b) => (b.onclick = () => setSearchView(b.dataset.viewGo)));
  body.querySelectorAll("[data-idea]").forEach((b) => (b.onclick = () => searchAct(b, async () => {
    const r = await api("/search/idea", { method: "POST", body: { query: b.dataset.idea, url: b.dataset.url || undefined, make: true } });
    toast(r.message, 6000);
    if (r.job) waitJob(r.job.id);
  })));
  body.querySelectorAll("[data-del-query]").forEach((b) => (b.onclick = () => searchAct(b, () => api(`/search/queries?q=${encodeURIComponent(b.dataset.delQuery)}`, { method: "DELETE" }), true)));
  const add = $("#aiAdd");
  if (add) {
    add.onsubmit = (e) => {
      e.preventDefault();
      const q = $("#aiQuery").value.trim();
      if (q) searchAct(add.querySelector("button"), () => api("/search/queries", { method: "POST", body: { queries: [q] } }), true);
    };
  }
  body.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => {
    const act = b.dataset.act;
    if (act === "settings") return showTab("settings");
    if (act === "notify-pending") return searchAct(b, async () => toast(notifySummary(await api("/search/notify", { method: "POST", body: { pendingOnly: true } })), 8000), true);
    if (act === "notify-picked") return searchAct(b, async () => toast(notifySummary(await api("/search/notify", { method: "POST", body: { urls: [...picked] } })), 8000), true);
    if (act === "inspect-picked") {
      return searchAct(b, async () => {
        const r = await api("/search/inspect", { method: "POST", body: { urls: [...picked].slice(0, 20) } });
        toast(`Google: ${r.filter((x) => x.indexed).length} of ${r.length} indexed${r.some((x) => x.error) ? ` · ${r.find((x) => x.error).error}` : ""}`, 8000);
      }, true);
    }
    if (act === "ai-run") {
      return searchAct(b, async () => {
        const job = await api("/search/ai-check", { method: "POST", body: {} });
        toast("Asking the AI each query: a few minutes.");
        renderSearch();
        await waitJob(job.id);
      }, true);
    }
    if (act === "ai-suggest") {
      return searchAct(b, async () => {
        const list = await api("/search/queries/suggest");
        $("#aiSuggest").innerHTML = list.length ? `<p class="hint">Click to add:</p><div class="chips">${list.map((q) => `<button class="chip add" data-add-query="${esc(q)}">+ ${esc(q)}</button>`).join("")}</div>` : `<p class="hint">No more suggestions.</p>`;
        $("#aiSuggest").querySelectorAll("[data-add-query]").forEach((x) => (x.onclick = () => searchAct(x, () => api("/search/queries", { method: "POST", body: { queries: [x.dataset.addQuery] } }), true)));
      });
    }
  }));
}

function notifySummary(r) {
  const parts = Object.values(r.engines || {}).map((e) => `${e.name} ${e.error ? "✗" : `✓ ${e.sent}`}`);
  if (r.bingApi) parts.push(`Bing API ${r.bingApi.error ? `✗ ${r.bingApi.error}` : `✓ ${r.bingApi.sent}${r.bingApi.left ? ` (${r.bingApi.left} tomorrow)` : ""}`}`);
  return parts.length ? `Sent · ${parts.join(" · ")}` : "Nothing to send.";
}

// Runs a button's action with a busy state; refresh = re-render the tab afterwards.
async function searchAct(btn, fn, refresh = false) {
  btn.disabled = true;
  btn.classList.add("busy");
  try {
    await fn();
    if (refresh && tab === "search") await renderSearch();
  } catch (err) {
    toast(err.message, 8000);
  } finally {
    btn.disabled = false;
    btn.classList.remove("busy");
  }
}

function setSearchView(v) {
  searchView = v;
  localStorageSet("studio:searchView", v);
  renderSearch();
}
document.querySelectorAll("#searchViews button").forEach((b) => (b.onclick = () => setSearchView(b.dataset.view)));

$("#searchRun").onclick = async () => {
  try {
    const job = await api("/search/run", { method: "POST", body: {} });
    toast("Search check started: it takes a few minutes.");
    renderSearch();
    await waitJob(job.id);
    if (tab === "search") renderSearch();
  } catch (err) {
    toast(err.message, 6000);
  }
};
$("#searchSitemap").onclick = () => searchAct($("#searchSitemap"), async () => toast((await api("/search/sitemap", { method: "POST", body: {} })).message, 6000));

// ── Reviews (Google Play) ─────────────────────────────────────────────────
// Replies are drafted by the AI (or typed), checked by the copy rules, and posted
// only by the Send button. Play's limit is 350 characters.
let reviewsFilter = localStorageGet("studio:reviewsFilter") || "needs";
const MAX_REPLY = 350;
const stars = (n) => "★".repeat(n) + "☆".repeat(5 - n);

async function reviewsBadge() {
  const o = await api("/reviews?filter=urgent").catch(() => null);
  const b = $("#reviewsBadge");
  if (!o || !b) return;
  b.hidden = !o.counts.needsReply;
  b.textContent = o.counts.needsReply;
  b.classList.toggle("urgent", !!o.counts.urgent);
}

function replyChecks(c) {
  if (!c) return "";
  const rows = [...c.errors.map((e) => `<div class="e">${esc(e.message)}</div>`), ...c.warnings.map((w) => `<div class="w">${esc(w.message)}</div>`)];
  return rows.length ? `<div class="checks">${rows.join("")}</div>` : "";
}

function reviewCard(r) {
  const draft = r.draft?.text ?? "";
  return `<div class="review ${r.urgent && r.needsReply ? "urgent" : ""}" data-review="${esc(r.id)}">
    <div class="review-h"><span class="stars s${r.rating}">${stars(r.rating)}</span><b>${esc(r.author || "A Google user")}</b>
      <span class="hint">${esc(when(r.writtenAt))}${r.appVersion ? ` · v${esc(r.appVersion)}` : ""}${r.device ? ` · ${esc(r.device)}` : ""}${r.osVersion ? ` · Android ${esc(r.osVersion)}` : ""}${r.edited ? " · edited" : ""}${r.thumbsUp ? ` · 👍 ${r.thumbsUp}` : ""}</span>
      ${r.urgent && r.needsReply ? '<span class="tag bad-t">urgent</span>' : ""}${r.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>
    <p class="review-t">${esc(r.originalText || r.text)}</p>
    ${r.originalText ? `<p class="hint">English: ${esc(r.text)}</p>` : ""}
    ${r.reply ? `<div class="review-reply"><span class="tag">Our reply · ${esc(when(r.reply.at))}</span><p>${esc(r.reply.text)}</p></div>` : ""}
    ${r.needsReply ? `<div class="review-draft">
        ${r.reply ? '<p class="hint">They changed their review after our reply: send a new one (it replaces the old reply).</p>' : ""}
        <textarea maxlength="${MAX_REPLY + 50}" placeholder="Your reply (shown publicly under the review on Google Play)">${esc(draft)}</textarea>
        <div class="bar"><span class="hint count">${draft.length}/${MAX_REPLY}</span>${r.draft ? `<span class="hint">draft by ${esc(r.draft.by)}</span>` : ""}<span class="grow"></span>
          <button class="ghost sm" data-act="draft">✨ ${r.draft ? "Draft again" : "Draft reply"}</button>
          <button class="ghost sm" data-act="save">Save draft</button>
          <button class="sm" data-act="send">Send reply</button></div>
        <div class="draft-checks">${replyChecks(r.draft?.checks)}</div>
      </div>` : ""}
  </div>`;
}

// People's own words from the app, without names (src/feedback.mjs). Read live from the app's server.
let feedbackFilter = localStorageGet("studio:feedbackFilter") || "new";
const FEEDBACK_KIND = { suggestion: "💡 Idea", problem: "🛠️ Problem", praise: "💛 Likes", survey: "📋 Survey" };

function feedbackCard(f) {
  const words = f.kind === "survey"
    ? [f.liked && `<p class="review-t"><b>Likes:</b> ${esc(f.liked)}</p>`, f.improve && `<p class="review-t"><b>Improve:</b> ${esc(f.improve)}</p>`].filter(Boolean).join("")
    : `<p class="review-t">${esc(f.message)}</p>`;
  const from = [{ android: "Android app", ios: "iPhone app", web: "Website" }[f.platform], f.appVersion && `v${f.appVersion}`].filter(Boolean).join(" · ");
  return `<div class="review" data-feedback="${esc(f.id)}">
    <div class="review-h"><b>${FEEDBACK_KIND[f.kind] || esc(f.kind)}</b>${f.score != null ? `<span class="tag">${f.score}/10</span>` : ""}
      <span class="hint">${esc(when(f.at))}${from ? ` · ${esc(from)}` : ""}</span><span class="grow"></span>
      <button class="ghost sm">${f.done ? "↩ Not done" : "✓ Done"}</button></div>
    ${words}
  </div>`;
}

async function renderFeedback() {
  const box = $("#feedbackBody");
  let o;
  try {
    o = await api(`/feedback?filter=${encodeURIComponent(feedbackFilter)}`);
  } catch (err) {
    box.innerHTML = `<div class="checks"><div class="e">${esc(err.message)}</div></div>`;
    return;
  }
  if (!o.connected) {
    box.innerHTML = `<div class="checks"><div class="w">${esc(o.help)}</div></div>`;
    return;
  }
  const s = o.survey;
  const options = { new: "Not done yet", suggestion: "Ideas", problem: "Problems", praise: "What they like", survey: "Survey answers", done: "Done", all: "All" };
  if (!s) delete options.survey;
  if (!options[feedbackFilter]) { feedbackFilter = "new"; return renderFeedback(); }
  box.innerHTML = `
    <div class="stats">
      <div class="stat"><span>Not done yet</span><b class="${o.counts.new ? "warn-t" : "ok-t"}">${num(o.counts.new)}</b></div>
      ${s ? `<div class="stat"><span>Would recommend us</span><b>${s.nps ?? "–"}</b><span class="hint" style="text-transform:none">from -100 to 100 · ${num(s.responses)} survey answers</span></div>` : ""}
    </div>
    <div class="bar"><span class="grow"></span><select id="feedbackFilter" aria-label="Show">${Object.entries(options).map(([k, l]) => `<option value="${k}">${l} (${num(o.counts[k])})</option>`).join("")}</select></div>
    ${o.items.length ? o.items.map(feedbackCard).join("") : `<p class="hint">${o.counts.all ? "None here." : "Nothing yet. The page comes with the next app version."}</p>`}`;
  $("#feedbackFilter").value = feedbackFilter;
  $("#feedbackFilter").onchange = (e) => {
    feedbackFilter = e.target.value;
    localStorageSet("studio:feedbackFilter", feedbackFilter);
    renderFeedback();
  };
  box.querySelectorAll("[data-feedback]").forEach((card) => {
    const f = o.items.find((i) => i.id === card.dataset.feedback);
    card.querySelector("button").onclick = async (e) => {
      e.target.disabled = true;
      try {
        await api(`/feedback/${encodeURIComponent(f.id)}/done`, { method: "POST", body: { done: !f.done } });
        await renderFeedback();
      } catch (err) {
        e.target.disabled = false;
        toast(err.message, 8000);
      }
    };
  });
}

async function renderReviews() {
  if (has("content")) renderFeedback(); // another app's feedback is in its own admin portal
  const o = await api(`/reviews?filter=${encodeURIComponent(reviewsFilter)}`);
  $("#reviewsSync").disabled = o.running || !o.configured;
  $("#reviewsSync").textContent = o.running ? "⏳ Collecting…" : "⭐ Collect now";
  $("#reviewsNext").textContent = o.enabled ? `Next collection ${when(o.nextSync)}` : "Daily collection is off (Settings → Google Play)";
  const c = o.counts;
  const maxStars = Math.max(1, ...c.stars);
  $("#reviewsBody").innerHTML = `
    ${!o.configured ? `<div class="checks"><div class="w">No Google key yet: Settings → Google Play (or the Search key, given “Reply to reviews” in Play Console).</div></div>` : ""}
    ${o.lastError ? `<div class="checks"><div class="e">Last collection failed: ${esc(o.lastError)}</div></div>` : ""}
    <div class="stats">
      <div class="stat"><span>Average rating</span><b>${c.average ?? "–"}</b><span class="hint" style="text-transform:none">${num(c.total)} reviews with text</span></div>
      <div class="stat"><span>Last 30 days</span><b>${c.average30 ?? "–"}</b><span class="hint" style="text-transform:none">${num(c.last30)} reviews</span></div>
      <div class="stat"><span>Waiting for a reply</span><b class="${c.urgent ? "bad-t" : c.needsReply ? "warn-t" : "ok-t"}">${num(c.needsReply)}</b>${c.urgent ? `<span class="hint bad-t" style="text-transform:none">${c.urgent} urgent</span>` : ""}</div>
      <div class="stat"><span>Replied</span><b>${c.replyRate == null ? "–" : `${c.replyRate}%`}</b>${c.medianReplyHours != null ? `<span class="hint" style="text-transform:none">typically within ${c.medianReplyHours} h</span>` : ""}</div>
    </div>
    ${c.total ? `<div class="review-cols">
      <div><h3>Stars</h3>${[5, 4, 3, 2, 1].map((s) => `<div class="starbar"><span>${s}★</span><i style="width:${(c.stars[s - 1] / maxStars) * 100}%"></i><span class="hint">${c.stars[s - 1]}</span></div>`).join("")}</div>
      <div><h3>By app version</h3>${searchTable([["Version"], ["Reviews", 1], ["Average", 1]], o.versions.map((v) => `<tr><td>${esc(v.version)}</td><td class="n">${v.reviews}</td><td class="n ${v.average < 3 ? "bad-t" : ""}">${v.average}</td></tr>`))}</div>
      ${o.tags.length ? `<div><h3>What they talk about</h3><div class="chips">${o.tags.map((t) => `<span class="chip" style="padding-right:12px">${esc(t.tag)} · ${t.reviews}</span>`).join("")}</div></div>` : ""}
    </div>` : ""}
    <div class="bar" style="margin-top:18px"><h3 style="margin:0">Reviews <span class="hint">(${o.reviews.length})</span></h3><span class="grow"></span>
      <select id="reviewsFilter"><option value="needs">Waiting for a reply</option><option value="urgent">Urgent</option><option value="low">1–2 stars</option><option value="replied">Replied</option><option value="all">All</option></select></div>
    ${o.reviews.length ? o.reviews.map(reviewCard).join("") : `<p class="hint">${c.total ? "None here." : "No reviews collected yet."}</p>`}`;
  $("#reviewsFilter").value = reviewsFilter;
  $("#reviewsFilter").onchange = (e) => {
    reviewsFilter = e.target.value;
    localStorageSet("studio:reviewsFilter", reviewsFilter);
    renderReviews();
  };
  document.querySelectorAll("#reviewsBody .review").forEach(wireReview);
  reviewsBadge();
}

function wireReview(card) {
  const id = card.dataset.review;
  const ta = card.querySelector("textarea");
  if (!ta) return;
  const count = card.querySelector(".count");
  ta.oninput = () => {
    count.textContent = `${ta.value.length}/${MAX_REPLY}`;
    count.classList.toggle("bad-t", ta.value.length > MAX_REPLY);
  };
  const act = async (btn, fn) => {
    card.querySelectorAll("button").forEach((b) => (b.disabled = true));
    btn.classList.add("busy");
    try {
      await fn();
    } catch (err) {
      toast(err.message, 8000);
    } finally {
      card.querySelectorAll("button").forEach((b) => (b.disabled = false));
      btn.classList.remove("busy");
    }
  };
  card.querySelector('[data-act="draft"]').onclick = (e) => act(e.target, async () => {
    const r = await api(`/reviews/${encodeURIComponent(id)}/draft`, { method: "POST", body: {} });
    ta.value = r.draft;
    ta.oninput();
    card.querySelector(".draft-checks").innerHTML = replyChecks(r.checks);
  });
  card.querySelector('[data-act="save"]').onclick = (e) => act(e.target, async () => {
    const r = await api(`/reviews/${encodeURIComponent(id)}/draft`, { method: "PUT", body: { text: ta.value } });
    card.querySelector(".draft-checks").innerHTML = replyChecks(r.checks);
    toast(r.checks.ok ? "Draft saved." : "Draft saved, but it can't be sent until the red items are fixed.");
  });
  card.querySelector('[data-act="send"]').onclick = (e) => act(e.target, async () => {
    if (!confirm(`Post this reply publicly on Google Play?\n\n${ta.value.trim()}`)) return;
    await api(`/reviews/${encodeURIComponent(id)}/reply`, { method: "POST", body: { text: ta.value } });
    toast("Reply posted on Google Play ✓");
    renderReviews();
  });
}

$("#reviewsSync").onclick = async () => {
  try {
    const job = await api("/reviews/sync", { method: "POST", body: {} });
    toast("Collecting reviews (and drafting replies)…");
    renderReviews();
    await waitJob(job.id);
    if (tab === "reviews") renderReviews();
  } catch (err) {
    toast(err.message, 6000);
  }
};

// ── 📈 Results ────────────────────────────────────────────────────────────
let resultsDays = Number(localStorageGet("studio:resultsDays") || 7);
const delta = (now, before) => {
  if (!before && !now) return "";
  if (!before) return ` <span class="hint ok-t">new</span>`;
  const pct = Math.round(((now - before) / before) * 100);
  return ` <span class="hint ${pct > 0 ? "ok-t" : pct < 0 ? "bad-t" : ""}">${pct > 0 ? "+" : ""}${pct}%</span>`;
};
const metricCell = (v) => (v == null ? "–" : num(v));

async function renderResults() {
  const o = await api(`/results?days=${resultsDays}`);
  $("#resultsDays").value = String(resultsDays);
  $("#resultsSync").disabled = o.running;
  $("#resultsSync").textContent = o.running ? "⏳ Reading…" : "📈 Read now";
  $("#resultsNext").textContent = o.enabled ? `Last read ${when(o.lastSync)} · next ${when(o.nextSync)}` : "Daily reading is off (Settings → Growth)";
  const w = o.week;
  const p = o.previous;
  const stat = (label, key, hint = "") => `<div class="stat"><span>${label}</span><b>${num(w[key])}</b><span class="hint" style="text-transform:none">${hint || `before: ${num(p[key])}`}${delta(w[key], p[key])}</span></div>`;
  $("#resultsBody").innerHTML = `
    ${o.lastError ? `<div class="checks"><div class="w">Last read: ${esc(o.lastError)}</div></div>` : ""}
    ${o.skillstar === null ? `<div class="checks"><div class="w">Installs and new families need the SkillStar token (Settings → General).</div></div>` : ""}
    <div class="stats">
      ${stat("Posts", "posts")}${stat("Views", "views")}${stat("Reach", "reach")}${stat("Saves", "saves")}${stat("Shares", "shares")}${stat("Comments", "comments")}${stat("Follows", "follows", "Instagram follows + YouTube subscribers")}${stat("Profile visits", "profileVisits")}${stat("App installs", "installs", "from these posts (Android)")}${stat("New families", "newFamilies", `on SkillStar · before: ${num(p.newFamilies)}`)}
    </div>
    <h3>What to test next</h3>
    ${o.notes.length ? o.notes.map((n) => `<div class="conn" style="margin-bottom:8px"><b>${esc(n.seen)}</b><p style="margin:4px 0">→ ${esc(n.next)}</p>${n.posts.length ? `<div class="hint">${n.posts.map((x) => `<a href="#" data-open-post="${esc(x.id)}">${esc(x.title)}</a>`).join(" · ")}</div>` : ""}</div>`).join("") : `<p class="hint">${o.adviceNeedsHistory ? "Advice starts once a few posts have numbers (3 or more): keep posting, the Studio reads them every day." : "Nothing stands out this period: keep the rhythm, and try one 🧩 trial reel with a new opening."}</p>`}
    ${o.best.length ? `<h3>Best this period</h3>${searchTable([["Post"], ["Reach", 1], ["Engagement", 1], ["Saves", 1], ["Installs", 1]], o.best.map((b) => `<tr><td><a href="#" data-open-post="${esc(b.id)}">${esc(b.title)}</a></td><td class="n">${metricCell(b.reach)}</td><td class="n">${b.engagementRate == null ? "–" : `${b.engagementRate}%`}</td><td class="n">${metricCell(b.saves)}</td><td class="n">${metricCell(b.installs)}</td></tr>`))}` : ""}
    ${o.slots.length ? `<h3>Weekly slots <span class="hint">(last 35 days, middle value per post)</span></h3>${searchTable([["Slot"], ["Posts", 1], ["Reach", 1], ["Engagement", 1], ["Saves", 1], ["Installs", 1]], o.slots.map((s) => `<tr><td>${esc(s.label)}</td><td class="n">${s.posts}</td><td class="n">${metricCell(s.medianReach)}</td><td class="n">${s.engagementRate == null ? "–" : `${s.engagementRate}%`}</td><td class="n">${num(s.saves)}</td><td class="n">${num(s.installs)}</td></tr>`))}` : ""}
    <h3>Every post <span class="hint">(last 35 days)</span></h3>
    ${o.posts.length ? searchTable([["Post"], ["Views", 1], ["Reach", 1], ["Saves", 1], ["Shares", 1], ["Follows", 1], ["Watch", 1], ["Installs", 1]], o.posts.map((x) => `<tr><td><a href="#" data-open-post="${esc(x.id)}">${esc(x.title)}</a><div class="hint">${esc(new Date(x.postedAt).toLocaleDateString([], { day: "numeric", month: "short" }))}${x.action ? ` · 🎯 ${esc(x.action)}` : ""}${x.trialReel ? " · 🧪 trial" : ""}${x.collaborators.length ? ` · 🤝 @${x.collaborators.map(esc).join(", @")}` : ""}${x.errors.length ? ` · <span class="bad-t" title="${esc(x.errors.join(" · "))}">⚠️ not read</span>` : ""}</div></td><td class="n">${metricCell(x.views)}</td><td class="n">${metricCell(x.reach)}</td><td class="n">${metricCell(x.saves)}</td><td class="n">${metricCell(x.shares)}</td><td class="n">${metricCell(x.follows)}</td><td class="n">${x.avgWatchSeconds != null ? `${x.avgWatchSeconds}s${x.avgViewPercent != null ? ` · ${x.avgViewPercent}%` : ""}` : x.skipRate != null ? `skip ${Math.round(x.skipRate)}%` : "–"}</td><td class="n">${metricCell(x.installs)}</td></tr>`)) : `<p class="hint">No published posts in the last 35 days yet.</p>`}`;
  document.querySelectorAll("#resultsBody [data-open-post]").forEach((a) => (a.onclick = (e) => (e.preventDefault(), openWithNav(a.dataset.openPost, []))));
}
$("#resultsDays").onchange = (e) => {
  resultsDays = Number(e.target.value);
  localStorageSet("studio:resultsDays", String(resultsDays));
  renderResults();
};
$("#resultsSync").onclick = async () => {
  try {
    const job = await api("/results/sync", { method: "POST", body: {} });
    toast("Reading each post's numbers…");
    renderResults();
    await waitJob(job.id);
    if (tab === "results") renderResults();
  } catch (err) {
    toast(err.message, 6000);
  }
};

// ── 💬 Comments ───────────────────────────────────────────────────────────
const MAX_COMMENT_REPLY = 300;
let commentsFilter = localStorageGet("studio:commentsFilter") || "new";

async function commentsBadge() {
  const o = await api("/comments?filter=new").catch(() => null);
  const b = $("#commentsBadge");
  if (!o || !b) return;
  b.hidden = !o.counts.new;
  b.textContent = o.counts.new;
}

function commentCard(x) {
  const draft = x.draft?.text ?? "";
  return `<div class="review" data-comment="${esc(x.id)}">
    <div class="review-h">${ICON[x.platform] || ""}<b>${esc(x.author || "Someone")}</b>
      <span class="hint">${esc(when(x.at))} · on <a href="#" data-open-post="${esc(x.postId)}">${esc(x.postTitle)}</a>${x.link ? ` · <a href="${esc(x.link)}" target="_blank" rel="noopener">open ↗</a>` : ""}</span>
      ${x.status !== "new" ? `<span class="tag">${x.repliedElsewhere ? "answered in the app" : esc(x.status)}</span>` : ""}</div>
    <p class="review-t">${esc(x.text)}</p>
    ${x.reply ? `<div class="review-reply"><span class="tag">Our reply · ${esc(when(x.reply.at))}</span><p>${esc(x.reply.text)}</p></div>` : ""}
    ${x.status === "new" ? `<div class="review-draft">
        ${x.draft?.skipSuggested ? `<p class="hint">The AI suggests no reply: ${esc(x.draft.skipSuggested)}</p>` : ""}
        <textarea maxlength="${MAX_COMMENT_REPLY + 50}" placeholder="Your reply (shown publicly under the comment)">${esc(draft)}</textarea>
        <div class="bar"><span class="hint count">${draft.length}/${MAX_COMMENT_REPLY}</span>${x.draft?.by ? `<span class="hint">draft by ${esc(x.draft.by)}</span>` : ""}<span class="grow"></span>
          <button class="ghost sm" data-act="skip" title="No reply needed (spam, an emoji, answered elsewhere)">🙈 No reply</button>
          <button class="ghost sm" data-act="draft">✨ ${x.draft ? "Draft again" : "Draft reply"}</button>
          <button class="ghost sm" data-act="save">Save draft</button>
          <button class="sm" data-act="send">Send reply</button></div>
        <div class="draft-checks">${replyChecks(x.draft?.checks)}</div>
      </div>` : x.status === "skipped" ? `<div class="bar"><span class="grow"></span><button class="ghost sm" data-act="unskip">↩︎ Back to waiting</button></div>` : ""}
  </div>`;
}

async function renderComments() {
  const o = await api(`/comments?filter=${encodeURIComponent(commentsFilter)}`);
  $("#commentsFilter").value = commentsFilter;
  $("#commentsSync").disabled = o.running;
  $("#commentsSync").textContent = o.running ? "⏳ Reading…" : "💬 Read now";
  $("#commentsNext").textContent = o.enabled ? `Last read ${when(o.lastRun)}${o.nextCheck ? ` · next ${when(o.nextCheck)}` : ""}` : "Comment checks are off (Settings → Growth)";
  const c = o.counts;
  $("#commentsBody").innerHTML = `
    ${o.lastError ? `<div class="checks"><div class="w">Last read: ${esc(o.lastError)}</div></div>` : ""}
    <div class="stats">
      <div class="stat"><span>Waiting</span><b class="${c.new ? "warn-t" : "ok-t"}">${num(c.new)}</b></div>
      <div class="stat"><span>Replied</span><b>${num(c.replied)}</b>${c.medianReplyMinutes != null ? `<span class="hint" style="text-transform:none">typically within ${c.medianReplyMinutes < 120 ? `${c.medianReplyMinutes} min` : `${Math.round(c.medianReplyMinutes / 60)} h`}</span>` : ""}</div>
      <div class="stat"><span>Skipped</span><b>${num(c.skipped)}</b></div>
    </div>
    ${o.comments.length ? o.comments.map(commentCard).join("") : `<p class="hint">${commentsFilter === "new" ? "Nothing waiting. 🎉" : "None here."}</p>`}`;
  document.querySelectorAll("#commentsBody [data-open-post]").forEach((a) => (a.onclick = (e) => (e.preventDefault(), openWithNav(a.dataset.openPost, []))));
  document.querySelectorAll("#commentsBody .review").forEach(wireComment);
  commentsBadge();
}

function wireComment(card) {
  const id = card.dataset.comment;
  const path = `/comments/${encodeURIComponent(id)}`;
  const act = async (btn, fn) => {
    card.querySelectorAll("button").forEach((b) => (b.disabled = true));
    btn.classList.add("busy");
    try {
      await fn();
    } catch (err) {
      toast(err.message, 8000);
    } finally {
      card.querySelectorAll("button").forEach((b) => (b.disabled = false));
      btn.classList.remove("busy");
    }
  };
  const unskip = card.querySelector('[data-act="unskip"]');
  if (unskip) unskip.onclick = (e) => act(e.target, async () => (await api(`${path}/unskip`, { method: "POST", body: {} }), renderComments()));
  const ta = card.querySelector("textarea");
  if (!ta) return;
  const count = card.querySelector(".count");
  ta.oninput = () => {
    count.textContent = `${ta.value.length}/${MAX_COMMENT_REPLY}`;
    count.classList.toggle("bad-t", ta.value.length > MAX_COMMENT_REPLY);
  };
  card.querySelector('[data-act="skip"]').onclick = (e) => act(e.target, async () => (await api(`${path}/skip`, { method: "POST", body: {} }), renderComments()));
  card.querySelector('[data-act="draft"]').onclick = (e) => act(e.target, async () => {
    const r = await api(`${path}/draft`, { method: "POST", body: {} });
    if (r.skip) return toast(`The AI suggests no reply: ${r.why || "nothing to answer"}`, 6000);
    ta.value = r.draft;
    ta.oninput();
    card.querySelector(".draft-checks").innerHTML = replyChecks(r.checks);
  });
  card.querySelector('[data-act="save"]').onclick = (e) => act(e.target, async () => {
    const r = await api(`${path}/draft`, { method: "PUT", body: { text: ta.value } });
    card.querySelector(".draft-checks").innerHTML = replyChecks(r.checks);
    toast(r.checks.ok ? "Draft saved." : "Draft saved, but it can't be sent until the red items are fixed.");
  });
  card.querySelector('[data-act="send"]').onclick = (e) => act(e.target, async () => {
    if (!confirm(`Post this reply publicly under the comment?\n\n${ta.value.trim()}`)) return;
    await api(`${path}/reply`, { method: "POST", body: { text: ta.value } });
    toast("Reply posted ✓");
    renderComments();
  });
}

$("#commentsFilter").onchange = (e) => {
  commentsFilter = e.target.value;
  localStorageSet("studio:commentsFilter", commentsFilter);
  renderComments();
};
$("#commentsSync").onclick = async () => {
  try {
    const job = await api("/comments/sync", { method: "POST", body: {} });
    toast("Reading new comments (and drafting replies)…");
    renderComments();
    await waitJob(job.id);
    if (tab === "comments") renderComments();
  } catch (err) {
    toast(err.message, 6000);
  }
};

// ── Family photos ─────────────────────────────────────────────────────────
// Images are redrawn on a canvas before upload: that applies the phone's
// rotation and drops EXIF (GPS location, device, time). The server strips again.
async function cleanImage(file, kind) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return kind === "cartoon" ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.9);
}

let peopleState = null;
async function renderPeople() {
  peopleState = await api("/people");
  const setConsent = () => ($("#consentText").textContent = peopleState.consent[$("#pRole").value] || peopleState.consent.child);
  setConsent();
  $("#pRole").onchange = setConsent;
  $("#peopleList").innerHTML =
    peopleState.people
      .map(
        (p) => `<div class="conn" data-person="${esc(p.id)}">
      <div class="bar"><h3 style="margin:0">${esc(p.name)}</h3><span class="st">${esc(p.role)}</span><span class="hint">consent ${new Date(p.consent.at).toLocaleDateString()}</span><span class="grow"></span>
        <label class="ghost" style="cursor:pointer;border:1px solid var(--line);border-radius:999px;padding:7px 14px;font-weight:800">📷 Add photos<input type="file" accept="image/*" multiple hidden data-kind="photo"></label>
        <label class="ghost" style="cursor:pointer;border:1px solid var(--line);border-radius:999px;padding:7px 14px;font-weight:800">🎨 Add cartoon<input type="file" accept="image/png,image/webp,image/jpeg" hidden data-kind="cartoon"></label>
        <button class="ghost" data-act="cartoonify">✨ Make cartoon</button>
        <button class="danger" data-act="remove">Remove</button></div>
      <div class="grid" style="margin-top:10px">${p.photos
        .map(
          (x) => `<div class="tile" data-photo="${esc(x.id)}" title="Click the face to centre round frames on it">
          <div style="position:relative">${x.transparent ? `<img src="${x.url}" style="object-fit:contain;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/16px 16px">` : `<img src="${x.url}">`}
          ${x.kind === "photo" ? `<span style="position:absolute;left:${x.focus.x}%;top:${x.focus.y}%;width:18px;height:18px;margin:-9px;border:3px solid #fff;border-radius:50%;box-shadow:0 0 0 2px #ff6068"></span>` : ""}</div>
          <div class="t">${x.kind === "cartoon" ? "🎨 Cartoon" : "📷 Photo"}${x.source && x.source !== "upload" ? ` · ${esc(x.source)}` : ""}</div>
          <button class="danger" style="padding:2px 10px;font-size:12px" data-act="del-photo">Delete</button></div>`,
        )
        .join("") || `<p class="hint">No photos yet.</p>`}</div></div>`,
      )
      .join("") || `<p class="hint">Add your children above, then their photos.</p>`;

  document.querySelectorAll("[data-person]").forEach((card) => {
    const id = card.dataset.person;
    card.querySelectorAll("input[type=file]").forEach((inp) =>
      inp.addEventListener("change", async () => {
        try {
          for (const f of inp.files) {
            toast(`Cleaning and uploading ${f.name}…`);
            await api(`/people/${id}/photos`, { method: "POST", body: { dataUrl: await cleanImage(f, inp.dataset.kind), kind: inp.dataset.kind } });
          }
          toast("Saved (location data removed).");
          renderPeople();
        } catch (e) {
          toast(e.message, 6000);
        }
      }),
    );
    card.querySelector('[data-act="remove"]').onclick = async () => {
      if (!confirm("Remove this person and all their photos from the Studio?")) return;
      await api(`/people/${id}`, { method: "DELETE" });
      renderPeople();
    };
    card.querySelector('[data-act="cartoonify"]').onclick = async () => {
      try {
        toast(peopleState.imageProvider !== "none" ? `Asking ${peopleState.imageProvider} for a cartoon (about a minute)…` : "Getting the ChatGPT prompt…", 60000);
        const r = await api(`/people/${id}/cartoonify`, { method: "POST", body: {} });
        if (r.result.manual) {
          await navigator.clipboard.writeText(r.result.prompt).catch(() => {});
          alert(`${r.result.message}\n\nThe prompt is copied to your clipboard:\n\n${r.result.prompt}`);
        } else toast("Cartoon added ✨");
        renderPeople();
      } catch (e) {
        toast(e.message, 6000);
      }
    };
    card.querySelectorAll("[data-photo]").forEach((tile) => {
      tile.querySelector('[data-act="del-photo"]').onclick = async (ev) => {
        ev.stopPropagation();
        if (!confirm("Delete this photo?")) return;
        await api(`/people/${id}/photos/${tile.dataset.photo}`, { method: "DELETE" });
        renderPeople();
      };
      tile.querySelector("img").onclick = async (ev) => {
        const r = ev.target.getBoundingClientRect();
        // The tile crops with object-position top; map the click back to the image.
        const img = ev.target;
        const scale = Math.max(r.width / img.naturalWidth, r.height / img.naturalHeight);
        const shownH = img.naturalHeight * scale;
        const x = ((ev.clientX - r.left) / r.width) * 100;
        const y = Math.min(100, ((ev.clientY - r.top) / shownH) * 100);
        await api(`/people/${id}/photos/${tile.dataset.photo}`, { method: "PATCH", body: { focus: { x, y } } });
        renderPeople();
      };
    });
  });
}
$("#addPerson").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/people", { method: "POST", body: { name: $("#pName").value, role: $("#pRole").value, consent: $("#pConsent").checked } });
    $("#pName").value = "";
    $("#pConsent").checked = false;
    renderPeople();
  } catch (err) {
    toast(err.message, 6000);
  }
});

// ── Settings ──────────────────────────────────────────────────────────────
const TESTS = { General: ["skillstar"], "AI: writing": ["anthropic", "openai", "gemini"], "AI: pictures": ["openai", "gemini"], "AI: voice": ["google", "openai", "elevenlabs"], Storage: ["storage"], Search: ["search"], "Google Play": ["play"] };
const GUIDE = {
  General: "SkillStar Studio token: as a superadmin open skillstar.in/admin/studio-connection, make a token (shown once) and paste it below, then Test. With it the Studio drafts blog posts, guides, the weekly digest, challenges and wishes banners in SkillStar; anything going live is your click in the Content, Challenges and Plan tabs.",
  "Instagram + Facebook": "README → Connect Instagram and Facebook: create a Meta app, save its id + secret here, then paste a user token from the Graph API Explorer below with these permissions: pages_show_list, pages_manage_posts, pages_read_engagement, pages_read_user_content, instagram_basic, instagram_content_publish, instagram_manage_comments (the last two read challenge comments: connected before 14 Nov 2026? connect again).",
  YouTube: "Google Cloud → OAuth client of type Web application, with the redirect URI below. Save its id + secret, then Connect. The Studio asks to upload videos and to manage them (read challenge comments, make a video public): connected before 14 Nov 2026? Reconnect.",
  Search: "Google: in Google Cloud, enable the Search Console API, make a service account and a JSON key, and add the service account's email as a Full user on the Search Console property. Bing: in Bing Webmaster Tools, import the site from Google Search Console, then Settings → API access → Generate API key and paste it below. AI visibility uses the keys under AI: writing / AI: pictures. README → Search.",
  "Google Play": "Play Console → Users and permissions → Invite new users: the service account's email (the Search one is fine), app permission “Reply to reviews”. In its Google Cloud project, enable the Google Play Android Developer API. Then tick “Collect Google Play reviews daily”, Save and Test.",
  WhatsApp: "📲 To your own phones, to forward to your Status: in the Meta app you use for Instagram + Facebook, add the WhatsApp product. API Setup gives a free test number (up to 5 recipients): copy its Phone number ID, add your numbers under “To” (each confirms a code), and make a permanent System User token (whatsapp_business_messaging). Then Configuration → Webhook: the callback URL below + your verify token, subscribe to messages. Send “hi” from each phone to the test number to open WhatsApp's 24-hour window. README → WhatsApp to your phones.",
  LinkedIn: "LinkedIn developer app with the redirect URL below (products: Share on LinkedIn + Sign In with LinkedIn; Community Management API for a company page). Save its id + secret, then Connect.",
};

async function renderSettings() {
  const [cfg, state] = await Promise.all([api("/settings"), api("/state")]);
  const conn = state.connections;
  const sections = [...new Set(cfg.schema.map((f) => f.section))];
  const field = (f) => {
    const v = cfg.values[f.id];
    const help = f.help ? `<div class="hint">${esc(f.help)}</div>` : "";
    if (f.type === "secret") {
      return `<label class="field"><span>${esc(f.label)} ${v.set ? `<em style="text-transform:none;color:var(--ok)">saved ${esc(v.hint)}</em>` : ""}${v.unreadable ? ` <em style="color:var(--bad)">can't be read (secret key changed): enter it again</em>` : ""}</span>
        <input type="password" data-id="${f.id}" placeholder="${v.set ? "leave blank to keep" : "not set"}" autocomplete="new-password">
        ${v.set ? `<a href="#" data-clear="${f.id}" class="hint">Remove</a>` : ""}${help}</label>`;
    }
    if (f.type === "bool") return `<label class="field"><span><input type="checkbox" data-id="${f.id}" ${v === true || v === "true" ? "checked" : ""}> ${esc(f.label)}</span>${help}</label>`;
    if (f.type === "select") return `<label class="field"><span>${esc(f.label)}</span><select data-id="${f.id}">${f.options.map((o) => `<option ${o === v ? "selected" : ""}>${o}</option>`).join("")}</select>${help}</label>`;
    return `<label class="field"><span>${esc(f.label)}</span><input data-id="${f.id}" value="${esc(v ?? "")}">${help}</label>`;
  };
  const connBox = (section) => {
    if (section === "Instagram + Facebook") {
      const m = conn.instagram_facebook;
      return `<div class="conn" style="background:var(--bg)"><b>${m.connected ? `✅ Connected: ${esc(m.page)} ${m.instagram ? `· ${esc(m.instagram)}` : "· no Instagram linked"}` : "Not connected"}</b>
        <label class="field"><span>User access token (Graph API Explorer)</span><textarea id="metaToken" style="min-height:60px" placeholder="EAAB…"></textarea></label>
        <button type="button" id="metaConnect">🔗 Connect</button> ${m.connected ? `<button type="button" class="danger" data-disconnect="meta">Disconnect</button>` : ""}</div>`;
    }
    if (section === "YouTube" || section === "LinkedIn") {
      const key = section.toLowerCase();
      const st = conn[key];
      return `<div class="conn" style="background:var(--bg)"><div class="hint">Redirect URI to register: <code>${esc(cfg.redirectUris[key])}</code></div>
        <b>${st.connected ? `✅ Connected${st.author ? ` as ${esc(st.author)}` : ""}${st.expiresInDays != null ? ` · ${st.expiresInDays} days left` : ""}` : "Not connected"}</b><br>
        <button type="button" data-oauth="${key}">🔗 ${st.connected ? "Reconnect" : "Connect"}</button> ${st.connected ? `<button type="button" class="danger" data-disconnect="${key}">Disconnect</button>` : ""}</div>`;
    }
    if (section === "WhatsApp") {
      const w = conn.whatsapp.phones || {};
      return `<div class="conn" style="background:var(--bg)"><b>📲 ${w.connected ? `✅ Sends to ${esc(w.to.join(", "))}` : "Not set up"}</b>${w.problem ? `<div class="bad-t">${esc(w.problem)}</div>` : ""}
        <div class="hint">Webhook callback URL for Meta: <code>${esc(conn.whatsapp.webhookUrl)}</code> (subscribe to <b>messages</b>) · ${w.webhook ? "verify token + app secret set ✓" : "set the verify token (and the Meta app secret) first"}</div></div>`;
    }
    if (section === "Access") {
      return `<div class="conn" style="background:var(--bg)"><div class="hint">Claude over HTTP: <code>${esc(cfg.mcpUrl)}</code> with header <code>Authorization: Bearer &lt;token&gt;</code>.</div>
        <button type="button" id="mcpGen">🔑 Generate a new MCP token</button> <span id="mcpOut" class="hint"></span></div>`;
    }
    return "";
  };
  $("#settingsBody").innerHTML = `
    <div class="conn" style="margin-bottom:12px"><h3 style="margin-top:0">This installation</h3>
      <div class="hint">Public URL <code>${esc(cfg.bootstrap.publicUrl)}</code> · database <code>${esc(cfg.bootstrap.mongo)}</code> · login ${cfg.bootstrap.login ? "on" : "off (local only)"} · storage <code>${esc(state.settings.storage)}</code>. These come from <code>.env</code>; the rest is below.</div>
      ${cfg.brokenSecrets.length ? `<p style="color:var(--bad);font-weight:800">Some saved secrets can't be read (STUDIO_SECRET_KEY changed): ${esc(cfg.brokenSecrets.join(", "))}. Enter them again.</p>` : ""}</div>
    ${sections
      .map(
        (sec) => `<form class="conn" data-section="${esc(sec)}" style="margin-bottom:12px"><h3 style="margin-top:0">${esc(sec)}</h3>
        ${GUIDE[sec] && (sec !== "General" || has("content")) ? `<p class="hint">${esc(GUIDE[sec])}</p>` : ""}
        <div class="two">${cfg.schema.filter((f) => f.section === sec).map(field).join("")}</div>
        ${connBox(sec)}
        <div class="bar" style="margin-top:10px"><button type="submit">💾 Save ${esc(sec)}</button>
        ${(TESTS[sec] || []).filter((t) => t !== "skillstar" || has("content")).map((t) => `<button type="button" class="ghost" data-test="${t}">Test ${t}</button>`).join("")}</div></form>`,
      )
      .join("")}`;

  // A section's current fields, as the save request sends them (a blank secret keeps the saved one).
  const sectionValues = (form) => {
    const values = {};
    form.querySelectorAll("[data-id]").forEach((el) => {
      values[el.dataset.id] = el.type === "checkbox" ? el.checked : el.value;
    });
    return values;
  };
  document.querySelectorAll("#settingsBody form").forEach((form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const values = sectionValues(form);
      try {
        await api("/settings", { method: "PATCH", body: { values } });
        toast(`${form.dataset.section} saved`);
        renderSettings();
      } catch (err) {
        toast(err.message, 6000);
      }
    });
  });
  document.querySelectorAll("[data-clear]").forEach((a) =>
    a.addEventListener("click", async (e) => {
      e.preventDefault();
      if (!confirm("Remove this saved secret?")) return;
      await api("/settings", { method: "PATCH", body: { values: { [a.dataset.clear]: null } } });
      renderSettings();
    }),
  );
  document.querySelectorAll("[data-test]").forEach((b) =>
    b.addEventListener("click", async () => {
      try {
        toast(`Testing ${b.dataset.test}…`);
        const r = await api(`/settings/test/${b.dataset.test}`, { method: "POST", body: {} });
        toast(`✅ ${r.message}`, 7000);
      } catch (err) {
        toast(`❌ ${err.message}`, 8000);
      }
    }),
  );
  document.querySelectorAll("[data-disconnect]").forEach((b) =>
    b.addEventListener("click", async () => {
      if (!confirm(`Disconnect ${b.dataset.disconnect}? Scheduled posts for it will fail until you connect again.`)) return;
      await api(`/connect/${b.dataset.disconnect}`, { method: "DELETE" });
      renderSettings();
    }),
  );
  // Connect saves its section first, so an id / secret typed but not yet saved is used.
  document.querySelectorAll("[data-oauth]").forEach((b) =>
    b.addEventListener("click", async () => {
      try {
        await api("/settings", { method: "PATCH", body: { values: sectionValues(b.closest("form")) } });
        location.href = `/oauth/${b.dataset.oauth}/start?app=${encodeURIComponent(app.id)}`;
      } catch (err) {
        toast(err.message, 8000);
      }
    }),
  );
  const mc = $("#metaConnect");
  if (mc)
    mc.onclick = async () => {
      try {
        await api("/settings", { method: "PATCH", body: { values: sectionValues(mc.closest("form")) } });
        const r = await api("/connect/meta", { method: "POST", body: { userToken: $("#metaToken").value.trim() } });
        toast(`Connected: ${r.page} · ${r.instagram}`, 7000);
        renderSettings();
      } catch (err) {
        toast(err.message, 8000);
      }
    };
  const mg = $("#mcpGen");
  if (mg)
    mg.onclick = async () => {
      if (!confirm("Make a new MCP token? The old one stops working.")) return;
      const r = await api("/settings/mcp-token", { method: "POST", body: {} });
      await navigator.clipboard.writeText(r.token).catch(() => {});
      $("#mcpOut").innerHTML = `New token (copied, shown once): <code>${esc(r.token)}</code>`;
    };
}

async function refresh() {
  if (!app.id) return;
  const s = await api("/state").catch(() => null);
  if (s) {
    $("#sched").textContent = s.settings.autoPublish ? "⏰ Scheduler on" : "⏸ Scheduler off";
    $("#logout").hidden = !s.settings.login;
  }
  if (tab === "calendar") renderWeek();
  if (tab === "queue") renderQueue();
  if (tab === "search") renderSearch();
  // The Reviews and Comments tabs aren't re-rendered (it would wipe a reply being typed): only their badges.
  reviewsBadge();
  commentsBadge();
  remindersBadge();
}

Object.assign(page, { openPost: (id) => openWithNav(id, []), openViewer, showTab });

// Which app: the address, else the one used last, else the All apps page.
async function chooseApp(q) {
  const { apps } = await api("/apps");
  const want = q.get("app") || localStorageGet("studio:app");
  const mine = apps.find((a) => a.id === want) || (apps.length === 1 ? apps[0] : null);
  $("#appPick").innerHTML = `${mine ? "" : `<option value="">Choose an app…</option>`}${apps.map((a) => `<option value="${esc(a.id)}" ${a.id === mine?.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}`;
  $("#appPick").onchange = () => $("#appPick").value && (location.href = pageFor($("#appPick").value, tab === "apps" ? "calendar" : tab));
  if (mine) {
    Object.assign(app, { id: mine.id, name: mine.name, features: mine.features });
    localStorageSet("studio:app", mine.id);
    const p = await api("/profile");
    Object.assign(app, { app: p.app, site: p.site, hashtag: p.hashtag, relations: p.relations });
    $("#appIcon").src = `/api/apps/${encodeURIComponent(mine.id)}/icon`;
    $("#appIcon").hidden = false;
    document.title = `${mine.name} · Dhil Tech Studio`;
  }
  document.querySelectorAll("[data-feature]").forEach((el) => (el.hidden = el.dataset.feature.startsWith("!") ? has(el.dataset.feature.slice(1)) : !has(el.dataset.feature)));
  document.querySelectorAll("#tabs button:not([data-tab=apps]):not([data-tab=finance])").forEach((b) => (b.hidden ||= !mine));
  document.querySelectorAll("#tabs .group").forEach((g) => (g.hidden = ![...g.querySelectorAll("button")].some((b) => !b.hidden)));
  document.querySelectorAll("[data-app-name]").forEach((el) => (el.textContent = app.name));
  document.querySelectorAll("[data-app-site]").forEach((el) => (el.textContent = app.site || "the website"));
}

const query = new URLSearchParams(location.search);
await chooseApp(query);
if (query.get("tab")) tab = query.get("tab");
if (query.get("msg")) setTimeout(() => toast(query.get("msg"), 7000), 300);
history.replaceState(null, "", app.id ? pageFor(app.id) : "/");
showTab(tab);
refresh();
if (app.id) resumeWeek();
if (query.get("post")) page.openPost(query.get("post")).catch((e) => toast(e.message));
setInterval(async () => {
  if (document.visibilityState !== "visible" || !$("#drawer").hidden) return;
  net.background = true;
  try {
    await refresh();
  } finally {
    net.background = false;
  }
}, 30000);
$("#menu").onclick = () => $("#menu").setAttribute("aria-expanded", String($("#tabs").classList.toggle("open")));
$("#tabs").addEventListener("click", (e) => e.target.dataset.tab && $("#tabs").classList.remove("open"));
