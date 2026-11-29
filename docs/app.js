/* SMITE 2 Database — static web GUI (CDN / Netlify / any static host) */

const state = {
  meta: null,
  tiers: null,
  builds: null,
  gods: null,
  items: null,
  meta_lab: null,
  featured_builds: null,
  selectedGod: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

function fmt(v, d = 1) {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  return n.toFixed(d);
}

/* -------------------- Visual / share helpers (Package D) -------------------- */
const ROLE_THEME = {
  Carry: "role-carry",
  Mid: "role-mid",
  Jungle: "role-jungle",
  Solo: "role-solo",
  Support: "role-support",
};

const shareStore = new Map();
let shareSeq = 0;
let activeShare = null;

function roleClass(role) {
  return ROLE_THEME[role] || "role-mid";
}

/** Build-path confidence from export (confidence_card / ladder_games). */
function resolveBuildConfidence(gb) {
  if (!gb || typeof gb !== "object") return null;
  const card = gb.confidence_card || null;
  const label = String(
    (card && card.confidence) || gb.confidence || ""
  ).toLowerCase();
  if (!label && card == null && gb.ladder_games == null) return null;
  const n =
    card?.ladder_games ??
    gb.ladder_games ??
    null;
  const w =
    card?.ladder_weight ??
    gb.ladder_weight ??
    null;
  const lock = !!(card?.identity_lock ?? gb.identity_lock);
  const score = card?.confidence_score;
  const rationale = card?.rationale || "";
  const hooks = card?.identity_hooks || gb.identity_hooks || [];
  return {
    label: label || (n >= 40 ? "high" : n >= 12 ? "medium" : "low"),
    n,
    w,
    lock,
    score,
    rationale,
    hooks,
  };
}

function buildConfidencePills(gb, { compact = false } = {}) {
  const conf = resolveBuildConfidence(gb);
  if (!conf) return "";
  const cls =
    conf.label === "high"
      ? "conf-high"
      : conf.label === "medium"
        ? "conf-med"
        : "conf-low";
  const title = conf.rationale
    ? escapeAttr(conf.rationale)
    : escapeAttr(
        `${conf.label} confidence` +
          (conf.n != null ? ` · ${conf.n} god×role games` : "") +
          (conf.lock ? " · identity lock" : "")
      );
  const nBit =
    conf.n != null
      ? `<span class="pill" title="God×role ladder / inspiration sample">n=${escapeHtml(
          String(conf.n)
        )}</span>`
      : "";
  const lockBit = conf.lock
    ? `<span class="pill ice" title="Kit identity lock — cores beat thin ladder">kit lock</span>`
    : "";
  if (compact) {
    return `<span class="pill ${cls}" title="${title}">conf ${escapeHtml(
      conf.label
    )}</span>`;
  }
  return `${`<span class="pill ${cls}" title="${title}">conf ${escapeHtml(
    conf.label
  )}</span>`}${nBit}${lockBit}`;
}

function buildConfidenceDetail(gb) {
  const conf = resolveBuildConfidence(gb);
  if (!conf) return "";
  const bits = [];
  if (conf.rationale) bits.push(escapeHtml(conf.rationale));
  if (conf.w != null)
    bits.push(`ladder weight ${Number(conf.w).toFixed(2)}`);
  if (conf.score != null)
    bits.push(`score ${Number(conf.score).toFixed(2)}`);
  if ((conf.hooks || []).length)
    bits.push(`hooks: ${escapeHtml(conf.hooks.slice(0, 4).join(", "))}`);
  if (!bits.length) return "";
  return `<p class="muted conf-rationale">${bits.join(" · ")}</p>`;
}

function blendCalibrationStrip() {
  const cal = state.meta?.blend_calibration;
  if (!cal || cal.holdout_mean_hit_rate == null) return "";
  const hit = Number(cal.holdout_mean_hit_rate);
  const unlocked = cal.unlocked_mean_holdout_hit_rate;
  const gap = cal.win_association?.gap;
  const n = cal.holdout_n;
  const parts = [
    `holdout hit ${(hit * 100).toFixed(0)}%`,
    unlocked != null ? `unlocked ${(Number(unlocked) * 100).toFixed(0)}%` : null,
    gap != null ? `win-assoc gap ${(Number(gap) * 100).toFixed(1)}pp` : null,
    n != null ? `n=${n}` : null,
  ].filter(Boolean);
  return `<p class="muted blend-cal-strip" title="${escapeAttr(
    cal.note || "Holdout item hit-rate vs tracker inspiration; win-assoc from higher-WR bags."
  )}">Blend check: ${escapeHtml(parts.join(" · "))}</p>`;
}

function setActiveRoleTheme(role) {
  document.body.classList.remove("role-carry", "role-mid", "role-jungle", "role-solo", "role-support");
  if (role && ROLE_THEME[role]) document.body.classList.add(ROLE_THEME[role]);
}

function slotKind(it) {
  if (!it) return "core";
  if (it.troll) return "troll";
  if (it.counter || it.slot === "counter") return "counter";
  if (it.is_active) return "active";
  if (it.slot === "pen") return "pen";
  if (it.slot === "mitigate") return "mitigate";
  if (it.slot === "luxury" || /luxury/i.test(String(it.slot || ""))) return "luxury";
  return it.slot || "core";
}

function itemInitials(name) {
  const parts = String(name || "?")
    .replace(/[''"]/g, "")
    .split(/[\s\-–—/]+/)
    .filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(name || "?").slice(0, 2).toUpperCase();
}

function godInitials(name) {
  return itemInitials(name);
}

/** Wiki hosts art; urllib scrapers get 403 — browsers can load these hotlinks. */
const WIKI_IMG = "https://wiki.smite2.com/images";

function wikiImageUrl(filename, thumbPx) {
  const file = String(filename || "");
  if (!file) return "";
  const enc = encodeURIComponent(file).replace(/'/g, "%27");
  if (thumbPx) {
    return `${WIKI_IMG}/thumb/${enc}/${thumbPx}px-${enc}`;
  }
  return `${WIKI_IMG}/${enc}`;
}

function godWikiKey(name) {
  return String(name || "")
    .trim()
    .replace(/\s+/g, "_");
}

function godIconCandidates(name, size = 64) {
  const key = godWikiKey(name);
  const keyTight = key.replace(/_/g, "");
  const files = [
    `T_${key}(S2)_Default_Icon.png`,
    `T_${keyTight}(S2)_Default_Icon.png`,
  ];
  return files.map((f) => wikiImageUrl(f, size));
}

function godCardCandidates(name, size = 180) {
  const key = godWikiKey(name);
  const files = [`T_${key}(S2)_Default.png`, `T_${key.replace(/_/g, "")}(S2)_Default.png`];
  return files.map((f) => wikiImageUrl(f, size));
}

function itemIconCandidates(name, size = 64) {
  const raw = String(name || "").trim();
  const noApos = raw.replace(/[''′]/g, "");
  const underscored = noApos.replace(/\s+/g, "_");
  const glued = noApos.replace(/\s+/g, "");
  const files = [
    `T3_${underscored}.png`, // T3_Genji's_Guard style (apostrophe may vary)
    `T3_${raw.replace(/\s+/g, "_")}.png`,
    `${glued}_T3.png`, // MysticalMail_T3
    `${underscored}_T3.png`,
    `T3_${glued}.png`,
  ];
  // Unique preserve order
  const seen = new Set();
  const urls = [];
  for (const f of files) {
    if (seen.has(f)) continue;
    seen.add(f);
    urls.push(wikiImageUrl(f, size));
  }
  return urls;
}

/** Progressive wiki art with monogram/text fallback when all candidates 404. */
function artFrame(opts) {
  const {
    candidates = [],
    fallback = "?",
    className = "",
    alt = "",
    title = "",
  } = opts || {};
  const cands = (candidates || []).filter(Boolean);
  const fb = escapeHtml(fallback);
  if (!cands.length) {
    return `<span class="art-frame ${escapeAttr(className)}" title="${escapeAttr(title)}"><span class="art-fallback">${fb}</span></span>`;
  }
  const first = escapeAttr(cands[0]);
  const rest = escapeAttr(JSON.stringify(cands.slice(1)));
  return `<span class="art-frame ${escapeAttr(className)}" title="${escapeAttr(title)}">
    <span class="art-fallback" aria-hidden="true">${fb}</span>
    <img class="art-img" src="${first}" data-art-rest='${rest}' alt="${escapeAttr(alt)}" loading="lazy" decoding="async" onerror="window.__artImgErr&&__artImgErr(this)" />
  </span>`;
}

window.__artImgErr = function artImgErr(img) {
  try {
    let rest = [];
    try {
      rest = JSON.parse(img.getAttribute("data-art-rest") || "[]");
    } catch (_) {
      rest = [];
    }
    if (rest.length) {
      const next = rest.shift();
      img.setAttribute("data-art-rest", JSON.stringify(rest));
      img.src = next;
      return;
    }
  } catch (_) {}
  img.remove();
};

function loadoutRail(items) {
  const list = items || [];
  if (!list.length) return "";
  const parts = [];
  list.forEach((it, i) => {
    const kind = slotKind(it);
    parts.push(`<div class="loadout-slot is-${escapeAttr(kind)}${
      it.is_diff ? " is-diff" : ""
    }${it.signature ? " is-signature" : ""}" title="${escapeAttr(it.name || "")}${
      it.signature ? " · THE BIT" : ""
    }${it.is_diff ? " · lobby swap" : ""}">
      <span class="ls-n">${i + 1}</span>
      ${artFrame({
        candidates: itemIconCandidates(it.name, 64),
        fallback: itemInitials(it.name),
        className: "ls-art",
        alt: it.name || "",
        title: it.name || "",
      })}
      <span class="ls-name">${escapeHtml(it.name || "—")}</span>
      ${it.signature ? `<span class="ls-bit" aria-label="signature">BIT</span>` : ""}
    </div>`);
    if (i < list.length - 1) parts.push(`<span class="loadout-conn" aria-hidden="true"></span>`);
  });
  return `<div class="loadout-rail" role="list" aria-label="Buy order">${parts.join("")}</div>`;
}

function registerShare(data) {
  const id = `s${++shareSeq}`;
  shareStore.set(id, data);
  return id;
}

function shareBar(data) {
  if (!data.deeplink) data.deeplink = deeplinkForShare(data);
  const id = registerShare(data);
  return `<div class="card-actions">
    <button type="button" class="btn-share" data-share-id="${id}">Share</button>
  </div>`;
}

function trustLine(extra) {
  return `<p class="trust-line">Not live win rates${extra ? ` · ${escapeHtml(extra)}` : ""}</p>`;
}

function emptyHud(title, body) {
  return `<div class="empty-hud card">
    <img class="empty-hud-art" src="./assets/empty-relic.jpg" width="120" height="120" alt="" loading="lazy" decoding="async" />
    <div class="empty-hud-title">${escapeHtml(title)}</div>
    <p class="muted">${escapeHtml(body)}</p>
  </div>`;
}

function showToast(msg) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 2200);
}

function closeIntelModal() {
  const modal = $("#intel-modal");
  if (!modal) return;
  modal.classList.remove("open");
  modal.hidden = true;
  activeShare = null;
}

function intelPreviewHtml(data) {
  const mode = data.mode || "base";
  const items = data.items || [];
  const tags = (data.tags || []).map((t) => `<span class="pill">${escapeHtml(t)}</span>`).join("");
  const path = items
    .map(
      (it, i) =>
        `<li><span class="n">${i + 1}</span><span>${escapeHtml(it.name || "—")}</span><span class="cost">${
          it.cost != null ? it.cost + "g" : ""
        }</span></li>`
    )
    .join("");
  const starter = data.starter
    ? `<li><span class="n">S</span><span>${escapeHtml(data.starter)}</span><span class="cost">start</span></li>`
    : "";
  return `
    <div class="ic-brand">SMITE 2 · Arena Intel</div>
    ${mode === "troll" ? `<div class="ic-stamp">Not ranked</div>` : ""}
    <h2 class="ic-title">${escapeHtml(data.title || data.god || "Intel")}</h2>
    <p class="ic-sub">${escapeHtml(data.subtitle || "")}</p>
    ${tags ? `<div class="ic-tags">${tags}</div>` : ""}
    ${data.why ? `<p class="ic-why">${escapeHtml(data.why)}</p>` : ""}
    <ul class="ic-path">${starter}${path}</ul>
    <div class="ic-footer">
      <span>${escapeHtml(data.footerLeft || "kit · patch · build")}</span>
      <span>${escapeHtml(data.footerRight || "smitebuilddatabase.netlify.app")}</span>
    </div>`;
}

function openIntelModal(data) {
  activeShare = data;
  const modal = $("#intel-modal");
  const preview = $("#intel-card-preview");
  if (!modal || !preview) return;
  preview.className = `intel-card-preview mode-${escapeAttr(data.mode || "base")}`;
  preview.innerHTML = intelPreviewHtml(data);
  modal.hidden = false;
  modal.classList.add("open");
}

function intelPathText(data) {
  const lines = [
    `SMITE 2 Arena Intel — ${data.title || data.god || ""}`,
    data.subtitle || "",
    data.why ? `Why: ${data.why}` : "",
    data.starter ? `Starter: ${data.starter}` : "",
    ...(data.items || []).map((it, i) => `${i + 1}. ${it.name}${it.cost != null ? ` (${it.cost}g)` : ""}`),
    data.mode === "troll" ? "TROLL / MEME — not ranked advice." : "",
    "smitebuilddatabase.netlify.app",
  ].filter(Boolean);
  return lines.join("\n");
}

function downloadIntelPng(data) {
  const W = 900;
  const H = 520;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const mode = data.mode || "base";

  // bg
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0a0c14");
  bg.addColorStop(0.5, "#10141f");
  bg.addColorStop(1, "#080a12");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // radial accents
  const r1 = ctx.createRadialGradient(80, 40, 10, 80, 40, 320);
  r1.addColorStop(0, mode === "troll" ? "rgba(244,114,182,0.22)" : "rgba(247,37,133,0.18)");
  r1.addColorStop(1, "transparent");
  ctx.fillStyle = r1;
  ctx.fillRect(0, 0, W, H);
  const r2 = ctx.createRadialGradient(W - 60, 60, 10, W - 60, 60, 280);
  r2.addColorStop(0, "rgba(76,201,240,0.16)");
  r2.addColorStop(1, "transparent");
  ctx.fillStyle = r2;
  ctx.fillRect(0, 0, W, H);

  // top stripe
  const stripe = ctx.createLinearGradient(0, 0, W, 0);
  if (mode === "troll") {
    stripe.addColorStop(0, "#f472b6");
    stripe.addColorStop(0.5, "#a855f7");
    stripe.addColorStop(1, "#22d3ee");
  } else if (mode === "counter") {
    stripe.addColorStop(0, "#ff4d6d");
    stripe.addColorStop(0.5, "#f72585");
    stripe.addColorStop(1, "#4cc9f0");
  } else if (mode === "aspect") {
    stripe.addColorStop(0, "#fbbf24");
    stripe.addColorStop(1, "#ffd60a");
  } else {
    stripe.addColorStop(0, "#f72585");
    stripe.addColorStop(0.5, "#ffd60a");
    stripe.addColorStop(1, "#4cc9f0");
  }
  ctx.fillStyle = stripe;
  ctx.fillRect(0, 0, W, 4);

  // border
  ctx.strokeStyle = "rgba(76,201,240,0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 12, W - 24, H - 24);

  ctx.fillStyle = "#6b7a99";
  ctx.font = "600 14px Consolas, monospace";
  ctx.fillText("SMITE 2  ·  ARENA INTEL", 36, 48);

  ctx.fillStyle = "#eef2ff";
  ctx.font = "800 36px Orbitron, Rajdhani, sans-serif";
  const title = String(data.title || data.god || "Intel").slice(0, 42);
  ctx.fillText(title, 36, 96);

  ctx.fillStyle = "#8b97b3";
  ctx.font = "600 18px Rajdhani, sans-serif";
  const sub = String(data.subtitle || "").slice(0, 80);
  ctx.fillText(sub, 36, 126);

  if (data.why) {
    ctx.fillStyle = "rgba(76,201,240,0.08)";
    ctx.fillRect(36, 144, W - 72, 48);
    ctx.fillStyle = "#c5d0e8";
    ctx.font = "500 16px Rajdhani, sans-serif";
    wrapCanvasText(ctx, String(data.why).slice(0, 160), 48, 166, W - 96, 18);
  }

  let y = 220;
  if (data.starter) {
    drawItemLine(ctx, "S", data.starter, "", y);
    y += 36;
  }
  (data.items || []).slice(0, 6).forEach((it, i) => {
    drawItemLine(ctx, String(i + 1), it.name || "—", it.cost != null ? `${it.cost}g` : "", y);
    y += 36;
  });

  if (mode === "troll") {
    ctx.save();
    ctx.translate(W - 120, 90);
    ctx.rotate(0.2);
    ctx.strokeStyle = "rgba(244,114,182,0.7)";
    ctx.lineWidth = 2;
    ctx.strokeRect(-70, -16, 140, 32);
    ctx.fillStyle = "rgba(249,168,212,0.9)";
    ctx.font = "700 14px Orbitron, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("NOT RANKED", 0, 6);
    ctx.restore();
  }

  ctx.fillStyle = "#5a6a88";
  ctx.font = "500 12px Consolas, monospace";
  ctx.textAlign = "left";
  ctx.fillText(String(data.footerLeft || "KIT · PATCH · BUILD"), 36, H - 36);
  ctx.textAlign = "right";
  ctx.fillText(String(data.footerRight || "smitebuilddatabase.netlify.app"), W - 36, H - 36);

  canvas.toBlob((blob) => {
    if (!blob) {
      showToast("PNG export failed");
      return;
    }
    const a = document.createElement("a");
    const safe = String(data.god || data.title || "intel")
      .replace(/[^\w\-]+/g, "_")
      .slice(0, 40);
    a.href = URL.createObjectURL(blob);
    a.download = `arena-intel-${safe}.png`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("PNG downloaded");
  }, "image/png");
}

function drawItemLine(ctx, n, name, cost, y) {
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.strokeStyle = "rgba(42,53,80,0.85)";
  ctx.lineWidth = 1;
  roundRect(ctx, 36, y - 22, 828, 32, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#4cc9f0";
  ctx.font = "800 14px Orbitron, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(n, 56, y);
  ctx.fillStyle = "#eef2ff";
  ctx.font = "700 17px Rajdhani, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(String(name).slice(0, 48), 78, y);
  if (cost) {
    ctx.fillStyle = "#8b97b3";
    ctx.font = "500 13px Consolas, monospace";
    ctx.textAlign = "right";
    ctx.fillText(cost, 848, y);
  }
  ctx.textAlign = "left";
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapCanvasText(ctx, text, x, y, maxW, lineH) {
  const words = text.split(/\s+/);
  let line = "";
  let yy = y;
  let lines = 0;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, yy);
      line = w;
      yy += lineH;
      lines++;
      if (lines >= 2) {
        ctx.fillText(line.slice(0, 60) + "…", x, yy);
        return;
      }
    } else line = test;
  }
  if (line) ctx.fillText(line, x, yy);
}

function deeplinkForShare(data) {
  const mode = data.mode || "base";
  if (mode === "counter" && data.god) {
    const vs = (data.enemies || []).map(encodeURIComponent).join(",");
    const withA = (data.allies || []).map(encodeURIComponent).join(",");
    let h = `#counter/${encodeURIComponent(data.god)}/${encodeURIComponent(data.role || "Support")}`;
    if (vs || withA) h += `/${vs || "-"}`;
    if (withA) h += `/${withA}`;
    return h;
  }
  if (mode === "troll" && data.party) {
    const seed = data.seed != null ? (data.seed >>> 0).toString(16) : "0";
    return `#troll/party/r${seed}`;
  }
  if (mode === "troll" && data.god) {
    let h = `#troll/${encodeURIComponent(data.god)}/${encodeURIComponent(data.role || "Support")}`;
    const flags = buildTrollFlags({
      aspect: data.aspect !== false && data.aspect !== 0,
      chaos: !!data.chaos,
      kind: data.kind || data.trollKind || null,
      maxStatKey: data.maxStatKey || (data.kind === "maxstat" ? data.primary : null),
      seed: data.seed,
      lockedAxis: data.lockedAxis || data.lockAxis || null,
    });
    if (flags.length) h += `/${flags.join(",")}`;
    return h;
  }
  // Prefer builds deep-link (role + god) so share opens the buy order
  if (data.god && data.role) {
    return `#builds/${encodeURIComponent(data.role)}/${encodeURIComponent(data.god)}`;
  }
  if (data.god) return `#gods/${encodeURIComponent(data.god)}`;
  if (data.role) return `#builds/${encodeURIComponent(data.role)}`;
  return "#builds";
}

function absoluteShareUrl(data) {
  const hash = data.deeplink || deeplinkForShare(data);
  return `${location.origin}${location.pathname}${location.search}${hash}`;
}

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMsg || "Copied");
  } catch {
    showToast("Copy failed");
  }
}

function setupShareUi() {
  document.addEventListener("click", (e) => {
    const copyBtn = e.target.closest("[data-copy-path]");
    if (copyBtn) {
      e.preventDefault();
      e.stopPropagation();
      const msg = copyBtn.getAttribute("data-copy-msg") || "List copied";
      copyText(copyBtn.getAttribute("data-copy-path") || "", msg);
      return;
    }
    const btn = e.target.closest("[data-share-id]");
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      const data = shareStore.get(btn.getAttribute("data-share-id"));
      if (data) openIntelModal(data);
      return;
    }
  });
  $("#intel-close")?.addEventListener("click", closeIntelModal);
  $("#intel-modal")?.addEventListener("click", (e) => {
    if (e.target === $("#intel-modal")) closeIntelModal();
  });
  $("#intel-copy-text")?.addEventListener("click", () => {
    if (!activeShare) return;
    copyText(intelPathText(activeShare), "Path copied");
  });
  $("#intel-copy-link")?.addEventListener("click", () => {
    if (!activeShare) return;
    copyText(absoluteShareUrl(activeShare), "Link copied");
  });
  $("#intel-dl-png")?.addEventListener("click", () => {
    if (!activeShare) return;
    downloadIntelPng(activeShare);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if ($("#intel-modal")?.classList.contains("open")) {
        closeIntelModal();
        return;
      }
      const sheet = $("#mobile-more-sheet");
      if (sheet && !sheet.hidden) {
        sheet.hidden = true;
      }
    }
  });
}

function itemsForShare(items) {
  return (items || []).map((it) => ({
    name: it.name,
    cost: it.cost ?? it.total_cost ?? null,
    slot: it.slot || null,
  }));
}

/* -------------------- Routing / deep links -------------------- */
const VALID_TABS = new Set(["builds", "counter", "troll", "gods", "tiers", "items", "meta", "about"]);
const routeState = {
  suppressHash: false,
  build: null, // { getRole, setRole, getGod, focusGod, setMode, getMode }
  metaView: "lab", // lab | guide (tiers uses ladder via panel-tiers)
};

// Main chrome: Builds | Counter | Meta | More
// Meta group → Ladder (tiers) or Lab (meta). More → items, troll, about.
const ADVANCED_TABS = new Set(["items", "about", "gods", "troll"]);
const META_GROUP = new Set(["meta", "tiers"]);
const MAIN_NAV_TABS = new Set(["builds", "counter", "meta"]);

function mainNavHighlight(tab) {
  if (META_GROUP.has(tab)) return "meta";
  if (ADVANCED_TABS.has(tab)) return "more";
  if (tab === "builds" || tab === "counter") return tab;
  return "builds";
}

function updateBreadcrumbs(tab, extra) {
  const el = $("#site-breadcrumbs");
  if (!el) return;
  const parts = [];
  const t = tab;
  if (t === "builds") {
    parts.push("Builds");
    const mode = routeState.build?.getMode?.() || "role";
    if (mode === "search") {
      parts.push("Search");
      if (extra?.god) parts.push(extra.god);
    } else {
      const role = extra?.role || routeState.build?.getRole?.();
      if (role) parts.push(role);
      if (extra?.god || routeState.build?.getGod?.()) {
        parts.push(extra?.god || routeState.build.getGod());
      }
    }
  } else if (t === "counter") {
    parts.push("Counter");
    const role = $("#ctr-role")?.value;
    const you = ($("#ctr-you")?.value || "").trim();
    if (role) parts.push(role);
    if (you) parts.push(you);
  } else if (t === "tiers") {
    parts.push("Meta", "Ladder");
  } else if (t === "meta") {
    parts.push("Meta", routeState.metaView === "guide" ? "Item guide" : "Lab");
  } else if (t === "items") {
    parts.push("More", "Items");
  } else if (t === "troll") {
    parts.push("More", "Troll");
  } else if (t === "about") {
    parts.push("More", "About");
  } else if (t === "gods") {
    parts.push("More", "God dossier");
    if (state.selectedGod?.name) parts.push(state.selectedGod.name);
  } else {
    parts.push(String(t || "Builds"));
  }
  el.innerHTML = parts
    .map((p, i) =>
      i === parts.length - 1
        ? `<span class="bc-current">${escapeHtml(p)}</span>`
        : `<span class="bc-part">${escapeHtml(p)}</span><span class="bc-sep">›</span>`
    )
    .join("");
}

function syncMetaSubnav(tab) {
  const view =
    tab === "meta" ? routeState.metaView || "lab" : tab === "tiers" ? "ladder" : "lab";
  $$(".meta-sub-btn").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-meta-view") === view);
  });
}

function openMetaGuide({ updateHash = true } = {}) {
  routeState.metaView = "guide";
  activateTab("meta", { updateHash });
  queueMicrotask(() => {
    const el = $("#item-guide-heading") || $("#meta-guide-featured") || $("#meta-item-guide");
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  });
}

function activateTab(tab, { updateHash = true } = {}) {
  if (!VALID_TABS.has(tab)) tab = "builds";
  const panelTab = tab;
  const navKey = mainNavHighlight(panelTab);

  $$(".tab-btn").forEach((b) => {
    if (b.classList.contains("more-trigger")) {
      b.classList.toggle("active", navKey === "more");
      return;
    }
    const bt = b.dataset.tab;
    if (bt === "meta") {
      b.classList.toggle("active", navKey === "meta");
      return;
    }
    b.classList.toggle("active", bt === panelTab || bt === navKey);
  });
  $$(".mobile-tab").forEach((b) => {
    if (b.dataset.tab === "more") {
      b.classList.toggle("active", navKey === "more");
    } else if (b.dataset.tab === "meta") {
      b.classList.toggle("active", navKey === "meta");
    } else {
      b.classList.toggle("active", b.dataset.tab === panelTab || b.dataset.tab === navKey);
    }
  });
  $$(".panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${panelTab}`));
  syncMetaSubnav(panelTab);
  updateBreadcrumbs(panelTab);
  const sheet = $("#mobile-more-sheet");
  if (sheet) sheet.hidden = true;
  const menu = $("#more-menu");
  if (menu) menu.hidden = true;
  const moreBtn = $("#more-tools-btn");
  if (moreBtn) moreBtn.setAttribute("aria-expanded", "false");
  if (updateHash) syncHashFromUi(panelTab);
  return panelTab;
}

function setupTabs() {
  const onTab = (tab, el) => {
    if (tab === "more") {
      const sheet = $("#mobile-more-sheet");
      if (sheet) sheet.hidden = !sheet.hidden;
      return;
    }
    // Top-level Meta chrome opens Ladder (tiers); subnav can open Lab
    if (
      tab === "meta" &&
      el &&
      (el.classList.contains("tab-btn") || el.classList.contains("mobile-tab")) &&
      !el.classList.contains("more-item") &&
      !el.classList.contains("mobile-sheet-btn")
    ) {
      activateTab("tiers", { updateHash: true });
      return;
    }
    activateTab(tab, { updateHash: true });
  };
  $$(".tab-btn").forEach((btn) => {
    if (btn.classList.contains("more-trigger")) return;
    btn.addEventListener("click", () => onTab(btn.dataset.tab, btn));
  });
  $$(".mobile-tab, .mobile-sheet-btn, .more-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.getAttribute("data-meta-view") === "guide") {
        openMetaGuide({ updateHash: true });
        return;
      }
      onTab(btn.dataset.tab, btn);
    });
  });
  // Meta subnav: Ladder ↔ Lab ↔ Item guide
  document.addEventListener("click", (e) => {
    const sub = e.target.closest("[data-meta-view]");
    if (!sub) return;
    // Ignore More/mobile buttons — handled above (they also have data-tab)
    if (sub.classList.contains("more-item") || sub.classList.contains("mobile-sheet-btn")) return;
    e.preventDefault();
    const view = sub.getAttribute("data-meta-view");
    if (view === "lab") {
      routeState.metaView = "lab";
      activateTab("meta", { updateHash: true });
    } else if (view === "guide") {
      openMetaGuide({ updateHash: true });
    } else {
      routeState.metaView = "lab";
      activateTab("tiers", { updateHash: true });
    }
  });
  const moreBtn = $("#more-tools-btn");
  const menu = $("#more-menu");
  moreBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!menu) return;
    const open = menu.hidden;
    menu.hidden = !open;
    moreBtn.setAttribute("aria-expanded", open ? "true" : "false");
  });
  document.addEventListener("click", (e) => {
    if (!menu || menu.hidden) return;
    if (e.target.closest(".more-wrap")) return;
    menu.hidden = true;
    moreBtn?.setAttribute("aria-expanded", "false");
  });
}

function setupHelp() {
  const panel = $("#help-panel");
  const open = () => {
    if (panel) panel.hidden = false;
  };
  const close = () => {
    if (panel) panel.hidden = true;
    try {
      localStorage.setItem("arena_intel_help_v6", "1");
    } catch (_) {}
  };
  $("#btn-help")?.addEventListener("click", open);
  $("#help-close")?.addEventListener("click", close);
  panel?.addEventListener("click", (e) => {
    if (e.target === panel) close();
  });
  // First visit / nav overhaul: show help once
  try {
    if (localStorage.getItem("arena_intel_help_v6") !== "1") {
      open();
    }
  } catch (_) {}
}

function currentHash() {
  return (location.hash || "").replace(/^#/, "");
}

function parseRoute(hash) {
  const raw = (hash || "").replace(/^#/, "").trim();
  if (!raw) return { tab: "builds", mode: "search" };
  const segs = raw.split("/").map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  const tab = (segs[0] || "builds").toLowerCase();
  if (!VALID_TABS.has(tab)) return { tab: "builds" };
  if (tab === "builds") {
    // #builds | #builds/search | #builds/search/Artemis | #builds/Carry | #builds/Carry/Artemis
    const seg1 = (segs[1] || "").toLowerCase();
    if (!seg1 || seg1 === "search") {
      return { tab, mode: "search", god: segs[2] || null, role: null };
    }
    return { tab, mode: "role", role: segs[1] || null, god: segs[2] || null };
  }
  if (tab === "gods") {
    // Legacy: fold into Builds → Search any god
    return { tab: "builds", mode: "search", god: segs[1] || null, role: null, legacyGods: true };
  }
  if (tab === "meta") {
    // #meta → lab; #meta/ladder → tiers; #meta/guide → item guide
    const sub = (segs[1] || "").toLowerCase();
    if (sub === "ladder") return { tab: "tiers" };
    if (sub === "guide" || sub === "items") return { tab: "meta", metaView: "guide" };
    return { tab: "meta", metaView: "lab" };
  }
  if (tab === "counter") {
    // #counter/You/Role/Enemy1,Enemy2/Ally1,Ally2
    // enemies segment "-" means empty (when only allies are shared)
    const enemySeg = segs[3] || "";
    const allySeg = segs[4] || "";
    const splitNames = (seg) =>
      !seg || seg === "-"
        ? []
        : seg.split(",").map((x) => x.trim()).filter(Boolean);
    return {
      tab,
      god: segs[1] || null,
      role: segs[2] || null,
      enemies: splitNames(enemySeg),
      allies: splitNames(allySeg),
    };
  }
  if (tab === "troll") {
    // #troll/party/r{hex}
    if ((segs[1] || "").toLowerCase() === "party") {
      const seedTok = (segs[2] || "").toLowerCase();
      let seed = null;
      const m = seedTok.match(/^r([0-9a-f]+)$/i);
      if (m) seed = parseInt(m[1], 16) >>> 0;
      return { tab, party: true, seed };
    }
    const parsed = parseTrollFlags(segs[3] || "");
    return {
      tab,
      god: segs[1] || null,
      role: segs[2] || null,
      aspect: parsed.aspect,
      chaos: parsed.chaos,
      kind: parsed.kind,
      maxStatKey: parsed.maxStatKey,
      seed: parsed.seed,
      lockAxis: parsed.lockAxis,
    };
  }
  return { tab };
}

/** Parse `#troll/God/Role/{flags}` comma list into structured fields. */
function parseTrollFlags(flagsRaw) {
  const raw = String(flagsRaw || "").toLowerCase().trim();
  const parts = raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : [];
  const out = {
    aspect: !parts.length || parts.includes("aspect"),
    chaos: false,
    kind: null,
    maxStatKey: null,
    seed: null,
    lockAxis: null,
  };
  if (!parts.length) return out;
  out.aspect = parts.includes("aspect");
  out.chaos = parts.includes("chaos");
  const kinds = new Set(["annoy", "maxstat", "random", "surprise", "lottery"]);
  for (const p of parts) {
    if (kinds.has(p)) {
      out.kind = p === "lottery" ? "random" : p;
      continue;
    }
    if (p.startsWith("max:")) {
      out.maxStatKey = resolveMaxStatFlag(p.slice(4));
      if (!out.kind) out.kind = "maxstat";
      continue;
    }
    if (/^r[0-9a-f]+$/i.test(p)) {
      out.seed = parseInt(p.slice(1), 16) >>> 0;
      continue;
    }
    if (p.startsWith("lock:")) {
      const ax = p.slice(5).replace(/-/g, "_");
      out.lockAxis = ax || null;
    }
  }
  return out;
}

function resolveMaxStatFlag(raw) {
  const r = String(raw || "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "_");
  if (!r) return null;
  if (typeof MAX_STAT_MODES !== "undefined" && MAX_STAT_MODES[r]) return r;
  if (typeof MAX_STAT_MODES !== "undefined" && MAX_STAT_MODES[`max_${r}`]) return `max_${r}`;
  const aliases = {
    intelligence: "max_int",
    int: "max_int",
    magic: "max_int",
    strength: "max_str",
    str: "max_str",
    physical: "max_str",
    health: "max_hp",
    hp: "max_hp",
    attackspeed: "max_as",
    as: "max_as",
    protections: "max_prots",
    prots: "max_prots",
    penetration: "max_pen",
    pen: "max_pen",
    crit: "max_crit",
    cooldown: "max_cdr",
    cdr: "max_cdr",
    lifesteal: "max_ls",
    ls: "max_ls",
  };
  return aliases[r] || null;
}

/** Build flag tokens for troll deep links (kind always written when known). */
function buildTrollFlags({ aspect, chaos, kind, maxStatKey, seed, lockedAxis } = {}) {
  const flags = [];
  if (aspect) flags.push("aspect");
  if (chaos) flags.push("chaos");
  let k = kind || null;
  if (k === "lottery") k = "random";
  if (k) flags.push(k);
  if (k === "maxstat" && maxStatKey) flags.push(`max:${maxStatKey}`);
  if (seed != null && seed !== "") flags.push(`r${(Number(seed) >>> 0).toString(16)}`);
  if (lockedAxis) flags.push(`lock:${lockedAxis}`);
  return flags;
}

function writeHash(hash) {
  const next = hash.startsWith("#") ? hash : `#${hash}`;
  if ((location.hash || "") === next) return;
  // replaceState keeps the URL shareable without re-firing hashchange loops
  history.replaceState(null, "", `${location.pathname}${location.search}${next}`);
}

function syncHashFromUi(tab) {
  if (routeState.suppressHash) return;
  let hash = tab || "builds";
  if (hash === "builds" && routeState.build) {
    const mode = routeState.build.getMode?.() || "search";
    if (mode === "search") {
      const god = routeState.build.getGod?.() || state.selectedGod?.name;
      hash = god
        ? `builds/search/${encodeURIComponent(god)}`
        : "builds/search";
    } else {
      const role = routeState.build.getRole?.() || "Support";
      const god = routeState.build.getGod?.();
      hash = god
        ? `builds/${encodeURIComponent(role)}/${encodeURIComponent(god)}`
        : `builds/${encodeURIComponent(role)}`;
    }
  } else if (hash === "gods" && state.selectedGod?.name) {
    hash = `builds/search/${encodeURIComponent(state.selectedGod.name)}`;
  } else if (hash === "tiers") {
    hash = "meta/ladder";
  } else if (hash === "meta") {
    hash = routeState.metaView === "guide" ? "meta/guide" : "meta";
  } else if (hash === "counter") {
    const you = ($("#ctr-you")?.value || "").trim();
    const role = $("#ctr-role")?.value || "Support";
    if (you) {
      const vs = (counterState.enemies || []).map(encodeURIComponent).join(",");
      const withA = (counterState.allies || []).map(encodeURIComponent).join(",");
      hash = `counter/${encodeURIComponent(you)}/${encodeURIComponent(role)}`;
      if (vs || withA) hash += `/${vs || "-"}`;
      if (withA) hash += `/${withA}`;
    }
  } else if (hash === "troll") {
    if (trollRollState?.party && trollRollState.seed != null) {
      hash = `troll/party/r${(trollRollState.seed >>> 0).toString(16)}`;
    } else {
      const god = ($("#troll-god")?.value || "").trim() || trollRollState?.god;
      const role = $("#troll-role")?.value || trollRollState?.role || "Support";
      if (god) {
        const flags = buildTrollFlags({
          aspect: $("#troll-aspect")?.checked ?? trollRollState?.aspect,
          chaos: $("#troll-chaos")?.checked ?? trollRollState?.chaos,
          kind: trollRollState?.kind || $("#troll-mode")?.value || "annoy",
          maxStatKey:
            trollRollState?.maxStatKey ||
            (trollRollState?.kind === "maxstat" ? trollRollState?.primary : null) ||
            $("#troll-maxstat")?.value ||
            null,
          seed: trollRollState?.seed,
          lockedAxis:
            trollRollState?.lockedAxis ||
            ($("#troll-lock-axis")?.checked ? trollRollState?.primary : null),
        });
        hash = `troll/${encodeURIComponent(god)}/${encodeURIComponent(role)}${
          flags.length ? `/${flags.join(",")}` : ""
        }`;
      }
    }
  }
  writeHash(hash);
}

function applyRoute(route) {
  if (!route) return;
  routeState.suppressHash = true;
  activateTab(route.tab, { updateHash: false });

  if (route.tab === "builds") {
    if (route.mode === "role") {
      routeState.build?.setMode?.("role", { updateHash: false });
      if (route.role && routeState.build?.setRole) {
        routeState.build.setRole(route.role, { updateHash: false });
      }
      if (route.god && routeState.build?.focusGod) {
        queueMicrotask(() =>
          routeState.build.focusGod(route.god, { updateHash: false })
        );
      }
    } else {
      // Default / god-first
      routeState.build?.setMode?.("search", { updateHash: false });
      if (route.god) {
        queueMicrotask(() =>
          routeState.build?.focusSearchGod?.(route.god, { updateHash: false })
        );
      }
    }
  }
  if (route.tab === "counter") {
    if (route.god && $("#ctr-you")) {
      $("#ctr-you").value = route.god;
      try {
        localStorage.setItem("ctr_you", route.god);
      } catch (_) {}
    }
    if (route.role && $("#ctr-role")) {
      const opt = [...($("#ctr-role").options || [])].find(
        (o) => o.value.toLowerCase() === String(route.role).toLowerCase()
      );
      if (opt) {
        $("#ctr-role").value = opt.value;
        if (typeof syncCtrRolePills === "function") syncCtrRolePills(opt.value);
      }
    }
    if (route.enemies) {
      counterState.enemies = route.enemies
        .map((n) => findGodByName(n)?.name)
        .filter(Boolean)
        .slice(0, 5);
    }
    if (route.allies) {
      counterState.allies = route.allies
        .map((n) => findGodByName(n)?.name)
        .filter(Boolean)
        .slice(0, 4);
    }
    if (typeof renderYourTeam === "function") renderYourTeam();
    if (typeof renderEnemyPicks === "function") renderEnemyPicks();
    if (typeof updateLobbyCount === "function") updateLobbyCount();
    if (typeof setSlotMode === "function") setSlotMode(route.god ? "enemy" : "me");
    if (route.god && (route.enemies?.length || route.allies?.length)) {
      if (route.enemies?.length) runCounterFromForm({ updateHash: false });
    }
  }
  if (route.tab === "troll") {
    if (route.party) {
      queueMicrotask(() => runTrollParty({ seed: route.seed, updateHash: false }));
    } else {
      if (route.god && $("#troll-god")) $("#troll-god").value = route.god;
      if (route.role && $("#troll-role")) {
        const opt = [...($("#troll-role").options || [])].find(
          (o) => o.value.toLowerCase() === String(route.role).toLowerCase()
        );
        if (opt) $("#troll-role").value = opt.value;
      }
      if ($("#troll-aspect")) $("#troll-aspect").checked = route.aspect !== false;
      if ($("#troll-chaos")) $("#troll-chaos").checked = !!route.chaos;
      if (route.kind && $("#troll-mode")) {
        const opt = [...($("#troll-mode").options || [])].find(
          (o) => o.value.toLowerCase() === String(route.kind).toLowerCase()
        );
        if (opt) $("#troll-mode").value = opt.value;
      }
      if (route.maxStatKey && $("#troll-maxstat")) {
        const opt = [...($("#troll-maxstat").options || [])].find(
          (o) => o.value.toLowerCase() === String(route.maxStatKey).toLowerCase()
        );
        if (opt) $("#troll-maxstat").value = opt.value;
      }
      if (route.lockAxis && $("#troll-lock-axis")) $("#troll-lock-axis").checked = true;
      if (typeof syncTrollModeUi === "function") syncTrollModeUi();
      if (route.god) {
        queueMicrotask(() =>
          runTrollFromForm({
            updateHash: false,
            seed: route.seed != null ? route.seed : null,
            lockAxis: route.lockAxis || null,
          })
        );
      }
    }
  }
  if (route.tab === "meta") {
    routeState.metaView = route.metaView || "lab";
    syncMetaSubnav("meta");
    if (route.metaView === "guide") {
      queueMicrotask(() => {
        const el = $("#item-guide-heading") || $("#meta-item-guide");
        el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      });
    }
  }

  queueMicrotask(() => {
    routeState.suppressHash = false;
    // Fold legacy #gods[/Name] into shareable Builds search URLs
    if (route.legacyGods) {
      writeHash(
        route.god
          ? `builds/search/${encodeURIComponent(route.god)}`
          : "builds/search"
      );
    }
  });
}

function setupRouting() {
  window.addEventListener("hashchange", () => {
    if (routeState.suppressHash) return;
    applyRoute(parseRoute(currentHash()));
  });
  applyRoute(parseRoute(currentHash()));
}

function applyPayload(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid data payload");
  }
  state.meta = payload.meta || {};
  state.tiers = payload.tiers || {};
  state.builds = payload.builds || {};
  state.gods = payload.gods || [];
  state.items = payload.items || [];
  state.meta_lab = payload.meta_lab || null;
  state.featured_builds = payload.featured_builds || null;
}

async function fetchJson(url) {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.json();
}

async function loadData() {
  // Embedded single-file build (standalone.html) — no network fetch needed.
  if (window.__SMITE2_DATA__) {
    applyPayload(window.__SMITE2_DATA__);
    return;
  }

  const base = new URL("./data/", window.location.href);
  // Prefer one-shot bundle (fewer requests on CDNs).
  try {
    const payload = await fetchJson(new URL("bundle.json", base));
    // Bundle may lag editorial featured_builds — refresh side file when missing
    if (!payload.featured_builds) {
      payload.featured_builds = await fetchJson(
        new URL("featured_builds.json", base)
      ).catch(() => null);
    }
    applyPayload(payload);
    return;
  } catch (bundleErr) {
    console.warn("bundle.json failed, falling back to split files", bundleErr);
  }

  const [meta, tiers, builds, gods, items, meta_lab, featured_builds] =
    await Promise.all([
      fetchJson(new URL("meta.json", base)),
      fetchJson(new URL("tiers.json", base)),
      fetchJson(new URL("builds.json", base)),
      fetchJson(new URL("gods.json", base)),
      fetchJson(new URL("items.json", base)),
      fetchJson(new URL("meta_lab.json", base)).catch(() => null),
      fetchJson(new URL("featured_builds.json", base)).catch(() => null),
    ]);
  applyPayload({ meta, tiers, builds, gods, items, meta_lab, featured_builds });
}

/* -------------------- Tiers -------------------- */
function setupTiers() {
  const scopeSel = $("#tier-scope");
  const filterSel = $("#tier-filter");
  const scopes = Object.keys(state.tiers || {}).sort();
  // Prefer overall first
  scopes.sort((a, b) => {
    if (a === "overall") return -1;
    if (b === "overall") return 1;
    return a.localeCompare(b);
  });
  scopeSel.innerHTML = scopes
    .map((s) => `<option value="${s}">${s}</option>`)
    .join("");
  if (scopes.includes("overall")) scopeSel.value = "overall";

  setupMetaLadderBanner();

  const render = () => {
    const scope = scopeSel.value;
    const filt = filterSel.value;
    let rows = state.tiers[scope] || [];
    rows = rows.filter((r) => r.entity_type === "god" || scope.startsWith("items"));
    if (filt !== "All") rows = rows.filter((r) => r.tier === filt);

    // Visual tier board (gods only)
    const board = $("#tier-board");
    if (board) {
      const godRows = rows.filter((r) => r.entity_type === "god" || !scope.startsWith("items"));
      if (scope.startsWith("items")) {
        board.innerHTML = `<p class="muted" style="margin:0">Item ladder — use the table below.</p>`;
      } else {
        const bands = ["S", "A", "B", "C", "D"];
        board.innerHTML = bands
          .map((t) => {
            const chips = godRows
              .filter((r) => r.tier === t)
              .slice(0, t === "S" || t === "A" ? 24 : 18)
              .map(
                (r) =>
                  `<button type="button" class="tier-chip tier-${t}" data-tier-god="${escapeAttr(
                    r.entity_name
                  )}">${escapeHtml(r.entity_name)}</button>`
              )
              .join("");
            return `<div class="tier-band">
              <div class="tier-band-label tier-${t}">${t}</div>
              <div class="tier-band-chips">${chips || `<span class="muted">—</span>`}</div>
            </div>`;
          })
          .join("");
        board.querySelectorAll("[data-tier-god]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const name = btn.getAttribute("data-tier-god");
            const row = godRows.find((r) => r.entity_name === name);
            if (row) showTierDetail(row);
            selectGod(name, true);
          });
        });
      }
    }

    const tbody = $("#tier-body");
    tbody.innerHTML = rows
      .map(
        (r, i) => `
      <tr data-name="${escapeAttr(r.entity_name)}" data-type="${r.entity_type}">
        <td>${r.rank_in_scope ?? i + 1}</td>
        <td class="tier-${r.tier}">${r.tier}</td>
        <td>${escapeHtml(r.entity_name)}</td>
        <td>${fmt(r.score)}</td>
        <td>${fmt(r.patch_score)}</td>
        <td>${fmt(r.kit_score)}</td>
        <td>${fmt(r.build_score)}</td>
        <td>${r.ranked_wr != null ? (Number(r.ranked_wr) * 100).toFixed(1) + "%" : "—"}</td>
      </tr>`
      )
      .join("");

    tbody.querySelectorAll("tr").forEach((tr) => {
      tr.addEventListener("click", () => {
        tbody.querySelectorAll("tr").forEach((x) => x.classList.remove("selected"));
        tr.classList.add("selected");
        const name = tr.dataset.name;
        const type = tr.dataset.type;
        const row = rows.find((r) => r.entity_name === name && r.entity_type === type);
        showTierDetail(row);
        if (type === "god") selectGod(name, false);
      });
      tr.addEventListener("dblclick", () => {
        if (tr.dataset.type === "god") {
          selectGod(tr.dataset.name, true);
        }
      });
    });

    $("#tier-count").textContent = `${rows.length} entries · scope ${scope}`;
  };

  scopeSel.addEventListener("change", render);
  filterSel.addEventListener("change", render);
  render();
}

function showTierDetail(row) {
  const el = $("#tier-detail");
  if (!row) {
    el.innerHTML = "Pick a row.";
    return;
  }
  const bar = (label, val) => {
    const n = Math.max(0, Math.min(100, Number(val) || 0));
    return `<div class="stat-bar-row"><span>${escapeHtml(label)}</span><div class="stat-bar"><i style="width:${n}%"></i></div><span class="val">${fmt(n, 0)}</span></div>`;
  };
  el.innerHTML = `
    <div style="font-family:var(--display);font-size:1.1rem;letter-spacing:0.08em;text-transform:uppercase;margin-bottom:6px">
      <span class="tier-${escapeAttr(row.tier || "")}">[${escapeHtml(row.tier || "?")}]</span>
      ${escapeHtml(row.entity_name)}
    </div>
    <div class="muted">#${row.rank_in_scope ?? "—"} · ${escapeHtml(row.entity_type || "")} · conf ${
      row.confidence != null ? (row.confidence * 100).toFixed(0) + "%" : "—"
    }</div>
    <div class="stat-bars">
      ${bar("Score", row.score)}
      ${bar("Patch", row.patch_score)}
      ${bar("Kit", row.kit_score)}
      ${bar("Build", row.build_score)}
      ${bar("Ladder WR", row.ladder_score)}
    </div>
    ${
      row.ranked_wr != null
        ? `<p class="muted" style="margin:8px 0 0;font-size:0.85rem">Ranked WR <strong>${(Number(row.ranked_wr) * 100).toFixed(1)}%</strong>${
            row.ranked_matches != null ? ` · n=${row.ranked_matches}` : ""
          }${row.ladder_source ? ` · ${escapeHtml(row.ladder_source)}` : ""}</p>`
        : ""
    }
    <p class="muted" style="margin:12px 0 6px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;font-size:0.75rem">Rationale</p>
    <div class="detail" style="margin:0">${escapeHtml(row.rationale || "—")}</div>
    <p class="muted" style="margin-top:10px;font-size:0.85rem">Double-click a god → Gods tab.</p>
  `;
}

/* -------------------- Gods -------------------- */
function setupGods() {
  const search = $("#god-search");
  const renderList = () => {
    const q = (search.value || "").toLowerCase().trim();
    let list = state.gods || [];
    if (q) {
      list = list.filter(
        (g) =>
          g.name.toLowerCase().includes(q) ||
          (g.pantheon || "").toLowerCase().includes(q) ||
          (g.primary_damage_type || "").toLowerCase().includes(q)
      );
    }
    const tbody = $("#god-list-body");
    tbody.innerHTML = list
      .map(
        (g) => `
      <tr data-name="${escapeAttr(g.name)}">
        <td>${escapeHtml(g.name)}</td>
        <td>${escapeHtml(g.pantheon || "")}</td>
        <td>${escapeHtml(g.primary_damage_type || "")}</td>
        <td class="tier-${g.tier || ""}">${g.tier || "—"}</td>
        <td>${g.rank_in_scope ?? "—"}</td>
      </tr>`
      )
      .join("");
    tbody.querySelectorAll("tr").forEach((tr) => {
      tr.addEventListener("click", () => {
        tbody.querySelectorAll("tr").forEach((x) => x.classList.remove("selected"));
        tr.classList.add("selected");
        selectGod(tr.dataset.name, false);
      });
    });
  };
  search.addEventListener("input", renderList);
  renderList();

  // Compare dropdown
  const cmp = $("#god-compare");
  if (cmp) {
    const names = [...(state.gods || [])].map((g) => g.name).sort();
    cmp.innerHTML =
      `<option value="">— none —</option>` +
      names.map((n) => `<option value="${escapeAttr(n)}">${escapeHtml(n)}</option>`).join("");
    cmp.addEventListener("change", () => {
      renderGodCompare(state.selectedGod?.name, cmp.value);
    });
  }
}

function renderGodCompare(nameA, nameB) {
  const panel = $("#god-compare-panel");
  if (!panel) return;
  if (!nameA || !nameB || nameA === nameB) {
    panel.style.display = "none";
    panel.innerHTML = "";
    return;
  }
  const a = (state.gods || []).find((g) => g.name === nameA);
  const b = (state.gods || []).find((g) => g.name === nameB);
  if (!a || !b) {
    panel.style.display = "none";
    return;
  }
  const pathFor = (g) => {
    const by = g.conquest_by_role || {};
    const roles = Object.keys(by);
    if (!roles.length) return { role: "—", items: [], starter: null, arch: null };
    const order = ["Carry", "Mid", "Jungle", "Solo", "Support"];
    roles.sort((x, y) => order.indexOf(x) - order.indexOf(y));
    const role = roles[0];
    const gb = by[role];
    return {
      role,
      items: gb.items || gb.full_path || [],
      starter: gb.starter,
      arch: gb.archetype,
      why: gb.why,
    };
  };
  const pa = pathFor(a);
  const pb = pathFor(b);
  const axesA = a.patch_axes || a.recent_axes || {};
  const axesB = b.patch_axes || b.recent_axes || {};
  const axisKeys = [...new Set([...Object.keys(axesA), ...Object.keys(axesB)])].sort();
  panel.style.display = "block";
  panel.innerHTML = `
    <div class="card compare-card">
      <h3>Compare · ${escapeHtml(a.name)} vs ${escapeHtml(b.name)}</h3>
      <div class="compare-grid">
        <div>
          <h4>${escapeHtml(a.name)}</h4>
          <div class="muted">${escapeHtml(a.primary_damage_type || "")} · tier ${escapeHtml(a.tier || "?")} · ${escapeHtml(a.trajectory || "—")}</div>
          <div class="build-meta" style="margin:8px 0">
            <span class="pill">r5 ${fmt(a.recent_5_score, 1)}</span>
            <span class="pill">kit ${fmt(a.kit_score)}</span>
            ${pa.arch ? `<span class="pill hot">${escapeHtml(String(pa.arch).replace(/_/g, " "))}</span>` : ""}
          </div>
          <div><strong>${escapeHtml(pa.role)}</strong> starter: ${escapeHtml(pa.starter?.name || "—")}</div>
          <ol class="buy-list">${pa.items.map((it, i) => buyRow(it, i + 1)).join("")}</ol>
        </div>
        <div>
          <h4>${escapeHtml(b.name)}</h4>
          <div class="muted">${escapeHtml(b.primary_damage_type || "")} · tier ${escapeHtml(b.tier || "?")} · ${escapeHtml(b.trajectory || "—")}</div>
          <div class="build-meta" style="margin:8px 0">
            <span class="pill">r5 ${fmt(b.recent_5_score, 1)}</span>
            <span class="pill">kit ${fmt(b.kit_score)}</span>
            ${pb.arch ? `<span class="pill hot">${escapeHtml(String(pb.arch).replace(/_/g, " "))}</span>` : ""}
          </div>
          <div><strong>${escapeHtml(pb.role)}</strong> starter: ${escapeHtml(pb.starter?.name || "—")}</div>
          <ol class="buy-list">${pb.items.map((it, i) => buyRow(it, i + 1)).join("")}</ol>
        </div>
      </div>
      ${
        axisKeys.length
          ? `<table class="compare-axes"><thead><tr><th>Axis</th><th>${escapeHtml(a.name)}</th><th>${escapeHtml(b.name)}</th></tr></thead>
             <tbody>${axisKeys
               .map((k) => {
                 const va = Number(axesA[k] || 0);
                 const vb = Number(axesB[k] || 0);
                 return `<tr><td>${escapeHtml(k)}</td>
                   <td class="${va > 0.15 ? "axis-up" : va < -0.15 ? "axis-down" : ""}">${va >= 0 ? "+" : ""}${fmt(va, 2)}</td>
                   <td class="${vb > 0.15 ? "axis-up" : vb < -0.15 ? "axis-down" : ""}">${vb >= 0 ? "+" : ""}${fmt(vb, 2)}</td></tr>`;
               })
               .join("")}</tbody></table>`
          : ""
      }
    </div>`;
}

function selectGod(name, switchTab) {
  const g = (state.gods || []).find((x) => x.name === name);
  if (!g) return;
  state.selectedGod = g;
  if (switchTab) {
    // Prefer Builds → Search any god (primary flow)
    activateTab("builds", { updateHash: false });
    routeState.build?.setMode?.("search", { updateHash: false });
    routeState.build?.focusSearchGod?.(g.name, { updateHash: true });
    return;
  }
  if (!routeState.suppressHash) {
    const activePanel = $$(".panel.active")[0]?.id?.replace("panel-", "");
    if (activePanel === "gods") {
      writeHash(`builds/search/${encodeURIComponent(g.name)}`);
    }
  }
  const cmp = $("#god-compare");
  if (cmp && cmp.value) {
    renderGodCompare(g.name, cmp.value);
  }

  $("#god-title").textContent = g.name;
  $("#god-sub").textContent = [
    g.title || "",
    g.pantheon || "",
    g.primary_damage_type || "",
    g.primary_scaling ? `scaling ${g.primary_scaling}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  // Ambient pantheon glow on dossier
  const dossierEl = document.querySelector(".god-dossier");
  if (dossierEl) {
    const pan = String(g.pantheon || "")
      .toLowerCase()
      .replace(/\s+/g, "-");
    dossierEl.dataset.pantheon = pan;
  }

  // Compact banner — only the essentials (full stats live in patch/abilities details)
  $("#god-metrics").innerHTML = [
    pill(`${g.tier || "—"} #${g.rank_in_scope ?? "—"}`),
    pill(`${fmt(g.score)}`),
    pill(g.trajectory || "—"),
    pill(`${fmt(g.avg_scaling_str, 0)}/${fmt(g.avg_scaling_int, 0)} STR/INT`),
  ]
    .filter(Boolean)
    .join(" ");

  // Patch exploit panel: r5 axes → how we itemize
  const axes = g.patch_axes || g.recent_axes || g.axes || {};
  const axEntries = Object.entries(axes).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const exploitHints = [];
  const dmgA = Number(axes.damage || 0);
  const cdA = Number(axes.cooldown || 0);
  const asA = Number(axes.attack_speed || 0);
  if (dmgA >= 0.25) exploitHints.push("damage buffed → pen + power");
  if (dmgA <= -0.35) exploitHints.push("damage nerfed → bulk / CDR / efficiency");
  if (cdA <= -0.25) exploitHints.push("CD nerfed → stack CDR");
  if (cdA >= 0.25) exploitHints.push("CD buffed → free to stack damage");
  if (asA >= 0.2) exploitHints.push("AS buffed → attack-speed cores");
  if (Number(axes.survivability || 0) >= 0.25) exploitHints.push("survivability buffed → prots / HP");
  if (Number(axes.pen || 0) >= 0.15) exploitHints.push("pen buffed → shred items");
  const axesEl = $("#god-patch-axes");
  if (axesEl) {
    if (!axEntries.length && !exploitHints.length) {
      axesEl.innerHTML = `<span class="muted">No strong r5 patch axes (stable / unmentioned).</span>
        <span class="pill ice">${escapeHtml(g.trajectory || "stable")}</span>
        <span class="muted">net ${fmt(g.net_weighted_score, 2)} · r5 ${fmt(g.recent_5_score, 2)}</span>`;
    } else {
      axesEl.innerHTML = `
        <div class="build-meta" style="margin-bottom:8px">
          <span class="pill ice">${escapeHtml(g.trajectory || "stable")}</span>
          <span class="pill">net ${fmt(g.net_weighted_score, 2)}</span>
          <span class="pill">r5 ${fmt(g.recent_5_score, 2)}</span>
        </div>
        <div class="kit-tags">
          ${axEntries
            .slice(0, 8)
            .map(([k, v]) => {
              const n = Number(v);
              const cls = n > 0.15 ? "axis-up" : n < -0.15 ? "axis-down" : "";
              return `<span class="tag ${cls}">${escapeHtml(k)} ${n >= 0 ? "+" : ""}${fmt(n, 1)}</span>`;
            })
            .join("")}
        </div>
        ${
          exploitHints.length
            ? `<p class="why" style="margin-top:8px"><strong>Exploit:</strong> ${escapeHtml(
                exploitHints.join("; ")
              )}.</p>`
            : ""
        }
        ${
          (g.patch_samples || []).length
            ? `<ul class="patch-sample-list">${(g.patch_samples || [])
                .slice(0, 5)
                .map((s) => {
                  const ab = s.ability_hint
                    ? `<span class="tag">${escapeHtml(s.ability_hint)}</span> `
                    : "";
                  return `<li><span class="tag ${
                    s.direction === "buff" ? "axis-up" : s.direction === "nerf" ? "axis-down" : ""
                  }">${escapeHtml(s.direction || "")}</span> ${ab}${escapeHtml(
                    (s.sample_text || "").slice(0, 100)
                  )} <span class="muted">${escapeHtml(s.patch_name || "")}</span></li>`;
                })
                .join("")}</ul>`
            : ""
        }`;
    }
  }

  const ab = $("#god-abilities");
  ab.innerHTML = (g.abilities || [])
    .map(
      (a) => `
    <tr>
      <td>${escapeHtml(a.slot || "")}</td>
      <td>${escapeHtml(a.name || "")}</td>
      <td>${fmt(a.damage_rank5)}</td>
      <td>${fmt(a.scaling_str_pct)}</td>
      <td>${fmt(a.scaling_int_pct)}</td>
      <td>${fmt(a.cooldown_rank5)}</td>
      <td>${fmt(a.power_score)}</td>
    </tr>`
    )
    .join("");

  // One clear Conquest path per role (no separate Cores/Defense dump).
  // Include roles that only exist on aspects (e.g. Kali Unbound Destruction → Carry).
  const byRole = g.conquest_by_role || {};
  const byAspectFlat = g.conquest_by_role_aspect || {};
  const byAspectAll = g.conquest_by_aspect || {};
  const aspectNames = Object.keys(byAspectAll);
  let roleKeys = Object.keys(byRole);
  if (!roleKeys.length) {
    // Fallback: hunt role lists in builds export
    for (const [role, data] of Object.entries(state.builds?.roles || {})) {
      for (const gb of data.recommended_gods || []) {
        if (gb.god === g.name) {
          byRole[role] = gb;
        }
      }
    }
    roleKeys = Object.keys(byRole);
  }
  // Aspect-only roles (melee base + ranged aspect, etc.)
  const aspectOnlyRoles = new Set();
  for (const aname of aspectNames) {
    for (const role of Object.keys(byAspectAll[aname] || {})) {
      if (!byRole[role]) aspectOnlyRoles.add(role);
    }
  }
  for (const role of Object.keys(byAspectFlat)) {
    if (!byRole[role]) aspectOnlyRoles.add(role);
  }
  roleKeys = [...new Set([...roleKeys, ...aspectOnlyRoles])];

  const dtype = (g.primary_damage_type || "").toLowerCase();
  const powerHint =
    dtype === "magical"
      ? "Magical damage → INT / magical items (ignore inflated basic-attack STR%)."
      : dtype === "physical"
        ? "Physical damage → STR / physical items."
        : `Kit scaling: ${g.primary_scaling || "—"}.`;

  $("#god-build-hint").textContent = powerHint;

  if (!roleKeys.length) {
    $("#god-build").innerHTML = `<p class="muted">${escapeHtml(g.build_notes || "No conquest path exported for this god yet.")}</p>`;
  } else {
    // Always show all five roles when present (native + flex + aspect-only)
    const order = ["Carry", "Mid", "Jungle", "Solo", "Support"];
    roleKeys.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const native = new Set(g.native_roles || g.role_list || []);
    $("#god-build").innerHTML = roleKeys
      .map((role) => {
        const gb = byRole[role];
        const cards = [];
        // Base kit path (if this role is legal on base, e.g. not melee Carry)
        if (gb) {
          cards.push(renderRolePathCard(gb, role, dtype, g, false, null, !native.has(role)));
        }
        // Every aspect variant for this role (including aspect-only roles)
        if (aspectNames.length) {
          for (const aname of aspectNames) {
            const ga = byAspectAll[aname]?.[role];
            const meta = (g.aspects || []).find((a) => a.name === aname) || {
              name: aname,
            };
            if (ga) {
              cards.push(
                renderRolePathCard(ga, role, dtype, g, true, meta, !native.has(role))
              );
            }
          }
        } else if (byAspectFlat[role]) {
          const aspectMeta = (g.aspects || [])[0];
          cards.push(
            renderRolePathCard(
              byAspectFlat[role],
              role,
              dtype,
              g,
              true,
              aspectMeta,
              !native.has(role)
            )
          );
        }
        return cards.join("");
      })
      .join("");
  }

  // Keep banner in view; only nudge if builds are far below
  requestAnimationFrame(() => {
    const dossier = document.querySelector(".god-dossier");
    if (dossier) dossier.scrollTop = 0;
  });

  const axLines = Object.entries(axes)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .map(([k, v]) => `  ${k}: ${Number(v) >= 0 ? "+" : ""}${fmt(v, 2)}`);
  const samples = (g.patch_samples || [])
    .slice(0, 8)
    .map(
      (s) =>
        `  [${s.direction}] ${s.patch_name || "?"} — ${(s.sample_text || "").slice(0, 120)}`
    );
  const conf = g.confidence;
  $("#god-patch").textContent = [
    `Trajectory: ${g.trajectory || "—"}`,
    `Net weighted: ${fmt(g.net_weighted_score, 2)}`,
    `Last 5 patches: ${fmt(g.recent_5_score, 2)}`,
    `Buff / Nerf events: ${g.buff_events ?? "—"} / ${g.nerf_events ?? "—"}`,
    conf != null ? `Confidence: ${Math.round(conf * 100)}%` : "",
    "",
    "Patch axes (recent / full):",
    ...(axLines.length ? axLines : ["  (none)"]),
    "",
    "Recent balance lines:",
    ...(samples.length ? samples : ["  (none attributed)"]),
    "",
    "Tier rationale:",
    g.rationale || "—",
    g.build_notes ? `\nBuild notes:\n${g.build_notes}` : "",
  ]
    .filter((x) => x !== "")
    .join("\n");
}

function renderRolePathCard(gb, role, dtype, g, isAspect, aspectMeta, isFlex) {
  if (!gb) return "";
  const items = gb.items || gb.full_path || [];
  const nAct = gb.active_count ?? items.filter((i) => i.is_active).length;
  const maxA = gb.max_shop_actives ?? 2;
  const penG = gb.pen_total ?? items.reduce((s, it) => s + (it.pen || 0), 0);
  const flex = !!(isFlex || gb.flex_role);
  let label = flex ? `${role} (flex)` : role;
  if (isAspect) {
    label = `${label} · ${aspectMeta?.name || gb.aspect_name || "Aspect"}`;
  }
  const shareData = {
    mode: isAspect ? "aspect" : "base",
    god: g.name,
    role,
    title: `${g.name} · ${label}`,
    subtitle: `${role} · ${isAspect ? "aspect path" : "base kit"}${flex ? " · off-role flex" : ""} · ${g.primary_damage_type || ""} · tier ${g.tier || "?"}`,
    why: gb.why || "",
    starter: gb.starter?.name || "",
    items: itemsForShare(items),
    tags: [
      isAspect ? "aspect" : "base",
      role,
      flex ? "flex" : "native",
      gb.archetype ? String(gb.archetype).replace(/_/g, " ") : null,
      `actives ${nAct}/${maxA}`,
    ].filter(Boolean),
    footerLeft: `PATCH · KIT · ${role.toUpperCase()}`,
    deeplink: `#builds/${encodeURIComponent(role)}/${encodeURIComponent(g.name)}`,
  };
  return `
    <div class="card build-card god-role-build simple-build ${roleClass(role)} ${isAspect ? "is-aspect" : ""} ${flex ? "is-flex-role" : ""}">
      <h3>${escapeHtml(label)}</h3>
      <p class="card-plain-what">Buy top → bottom${isAspect ? " · aspect" : " · base kit"}${flex ? " · off-role flex" : " · native"}</p>
      ${
        flex
          ? `<p class="muted" style="margin:4px 0 8px;font-size:0.85rem">Off-role flex path (e.g. Solo warrior or mage in Jungle) — same algorithm as main roles.</p>`
          : ""
      }
      ${
        isAspect && (gb.aspect_description || aspectMeta?.description)
          ? `<p class="aspect-blurb">${escapeHtml(
              String(gb.aspect_description || aspectMeta.description).slice(0, 180)
            )}</p>`
          : ""
      }
      <div class="build-meta conf-row">${buildConfidencePills(gb)}</div>
      <div class="starter-line"><span class="tag-start">Start</span> ${escapeHtml(gb.starter?.name || "—")}</div>
      ${loadoutRail(items)}
      <ol class="buy-list simple-buy">
        ${items.map((it, i) => buyRow(it, i + 1, { simple: true })).join("")}
      </ol>
      <div class="muted gbc-relics">Relics: ${(gb.relics || []).map((r) => r.name).join(", ") || "—"}</div>
      ${flexChipsHtml(resolveFlexChips(gb, role), { compact: true })}
      <details class="extra-details">
        <summary>Why this path?</summary>
        <p class="why">${escapeHtml(gb.why || "")}</p>
        <div class="build-meta">
          ${gb.archetype ? `<span class="pill">${escapeHtml(String(gb.archetype).replace(/_/g, " "))}</span>` : ""}
          <span class="pill">pen ≈ ${fmt(penG, 0)}</span>
          <span class="pill">actives ${nAct}/${maxA}</span>
          ${buildConfidencePills(gb)}
        </div>
        ${buildConfidenceDetail(gb)}
        ${flexChipsHtml(resolveFlexChips(gb, role), { compact: false })}
      </details>
      ${shareBar(shareData)}
    </div>`;
}

/* -------------------- Builds (god-first) -------------------- */
const ROLE_JOB = {
  Carry: { title: "Carry — backline ADC", blurb: "Native hunters + mage ADCs. Flex only via aspects that make basics ranged (Geb Calamity, Kali Unbound…)." },
  Mid: { title: "Mid — backline burst", blurb: "INT power, pen, CDR. Support peels for combos." },
  Jungle: { title: "Jungle — ganks", blurb: "Bumba clear, burst pen, CDR, Blink. Not full-tank solo." },
  Solo: { title: "Solo — unkillable frontline", blurb: "Dual prots, HP, Damp/Plat/Ten, hybrid offline damage." },
  Support: { title: "Support — peel for ADC & mid", blurb: "Mitigate, anti-AS/crit, auras. Not personal lifesteal DPS." },
};

function syncSharedRole(role) {
  if (!role) return;
  try {
    localStorage.setItem("shared_role", role);
    localStorage.setItem("ctr_role", role);
  } catch (_) {}
  const sel = $("#ctr-role");
  if (sel) {
    const opt = [...(sel.options || [])].find(
      (o) => o.value.toLowerCase() === String(role).toLowerCase()
    );
    if (opt) {
      sel.value = opt.value;
      if (typeof syncCtrRolePills === "function") syncCtrRolePills(opt.value);
    }
  }
}

/* -------------------- Patch highlights + Featured Builds -------------------- */
let featuredActiveId = null;
let featuredPatchFilter = "current"; // current | archive | all

function resolveFeaturedPath(entry) {
  if (!entry?.god) return null;
  const g = (state.gods || []).find((x) => x.name === entry.god);
  if (!g) return null;
  const role = entry.role || "Support";
  if (entry.aspect) {
    const byAspect = g.conquest_by_aspect || {};
    const fromMap = byAspect[entry.aspect]?.[role];
    if (fromMap) return { godRow: g, path: fromMap, isAspect: true };
    const flat = g.conquest_by_role_aspect || {};
    const flatPath = flat[role];
    if (
      flatPath &&
      (!flatPath.aspect_name || flatPath.aspect_name === entry.aspect)
    ) {
      return { godRow: g, path: flatPath, isAspect: true };
    }
  }
  const base = (g.conquest_by_role || {})[role];
  if (!base) return null;
  return { godRow: g, path: base, isAspect: false };
}

function matchItemWhy(itemName, whyList) {
  const n = String(itemName || "").toLowerCase();
  for (const w of whyList || []) {
    const m = String(w.match || "").toLowerCase();
    if (m && n.includes(m)) return w.why || "";
  }
  return "";
}

function featuredCurrentPatch() {
  const data = state.featured_builds || {};
  return String(data.current_patch || "OB48").toUpperCase();
}

function featuredEntryPatch(entry) {
  return String(entry?.patch || featuredCurrentPatch()).toUpperCase();
}

function featuredPatchBadge(entry) {
  const patch = featuredEntryPatch(entry);
  const label = entry?.patch_label || patch;
  const cur = featuredCurrentPatch();
  const isCurrent = patch === cur;
  return `<span class="fc-patch${isCurrent ? " is-current" : " is-archive"}" title="${escapeAttr(
    label
  )}">${escapeHtml(isCurrent ? patch : label)}</span>`;
}

function leanClass(lean) {
  const l = String(lean || "").toLowerCase();
  if (l === "up" || l === "buff") return "lean-up";
  if (l === "down" || l === "nerf") return "lean-down";
  if (l === "fix") return "lean-fix";
  if (l === "watch") return "lean-mixed";
  return "lean-mixed";
}

function leanLabel(lean) {
  const l = String(lean || "").toLowerCase();
  if (l === "up" || l === "buff") return "Stronger";
  if (l === "down" || l === "nerf") return "Weaker";
  if (l === "fix") return "Fixed";
  if (l === "watch") return "Watch";
  return "Note";
}

function parseRoleHint(roleStr) {
  const s = String(roleStr || "");
  for (const r of ["Support", "Carry", "Jungle", "Mid", "Solo"]) {
    if (s.includes(r)) return r;
  }
  return null;
}

function lookupGodTier(godName, roleHint) {
  if (!godName) return null;
  const tiers = state.tiers || {};
  const role = parseRoleHint(roleHint);
  if (role) {
    const hit = (tiers[`role:${role}`] || []).find((r) => r.entity_name === godName);
    if (hit) {
      return {
        scope: role,
        tier: hit.tier,
        rank: hit.rank_in_scope,
        score: hit.score,
      };
    }
  }
  const ov = (tiers.overall || []).find((r) => r.entity_name === godName);
  if (!ov) return null;
  return {
    scope: "Overall",
    tier: ov.tier,
    rank: ov.rank_in_scope,
    score: ov.score,
  };
}

function lookupItemTier(itemName) {
  if (!itemName) return null;
  const needle = String(itemName).split("/")[0].trim().toLowerCase();
  const rows = state.tiers?.["items:overall"] || [];
  const hit = rows.find((r) => {
    const n = String(r.entity_name || "").toLowerCase();
    return n === needle || n.includes(needle) || needle.includes(n);
  });
  if (!hit) return null;
  return {
    scope: "Items",
    tier: hit.tier,
    rank: hit.rank_in_scope,
    score: hit.score,
  };
}

function tierBadgeHtml(info, { compact = false } = {}) {
  if (!info?.tier) return "";
  const label = compact
    ? `${info.tier}`
    : `${info.tier} · #${info.rank ?? "—"}`;
  const title = `${info.scope || "Tier"} #${info.rank ?? "—"}`;
  return `<span class="ph-tier tier-${escapeAttr(info.tier)}" title="${escapeAttr(
    title
  )}">${escapeHtml(label)}</span>`;
}

function shortChipLabel(name, max = 22) {
  const s = String(name || "").trim();
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}

function fillPatchOverview(ids) {
  const data = state.featured_builds;
  const overview =
    data?.overview || state.meta_lab?.patch_overview || null;
  const root = $(ids.root);
  if (!root) return false;
  const hasOverview = !!(
    overview &&
    (overview.gods?.length || overview.items?.length)
  );
  if (!hasOverview) {
    root.hidden = true;
    return false;
  }
  root.hidden = false;
  const cur = featuredCurrentPatch();
  const headline =
    overview?.headline ||
    data?.overview?.headline ||
    `${cur} · Patch overview`;
  const titleEl = $(ids.title);
  const kickerEl = $(ids.kicker);
  const summaryEl = $(ids.summary);
  const discEl = $(ids.disclaimer);
  const godsList = $(ids.gods);
  const itemsList = $(ids.items);
  if (titleEl) titleEl.textContent = headline;
  if (kickerEl) {
    kickerEl.textContent =
      data?.current_patch_title || overview?.current_patch_title
        ? `${cur} · ${data?.current_patch_title || overview.current_patch_title}`
        : `${cur} highlights`;
  }
  if (summaryEl) summaryEl.textContent = overview?.summary || "";
  if (discEl) {
    if (ids.compact) {
      discEl.hidden = true;
      discEl.textContent = "";
    } else {
      discEl.textContent = overview?.disclaimer || "";
      discEl.hidden = !overview?.disclaimer;
    }
  }

  if (ids.compact) {
    const godsChips = $(ids.godsChips || "#patch-gods-chips");
    const itemsChips = $(ids.itemsChips || "#patch-items-chips");
    const detail = $(ids.chipDetail || "#patch-chip-detail");
    const showDetail = (kind, payload) => {
      if (!detail) return;
      if (!payload) {
        detail.hidden = true;
        detail.innerHTML = "";
        return;
      }
      const tier =
        kind === "god"
          ? lookupGodTier(
              String(payload.name || "").split("(")[0].trim(),
              payload.role
            )
          : lookupItemTier(payload.name);
      const openGod =
        kind === "god"
          ? String(payload.name || "").split("(")[0].trim()
          : "";
      detail.hidden = false;
      detail.innerHTML = `
        <div class="ph-chip-detail-top">
          <strong>${escapeHtml(payload.name || "")}</strong>
          ${
            payload.role
              ? `<span class="ph-role">${escapeHtml(payload.role)}</span>`
              : ""
          }
          ${tierBadgeHtml(tier)}
          <span class="ph-lean ${leanClass(payload.lean)}">${escapeHtml(
            leanLabel(payload.lean)
          )}</span>
        </div>
        <p>${escapeHtml(payload.why || "")}</p>
        ${
          openGod
            ? `<button type="button" class="btn-secondary ph-chip-open" data-open-god="${escapeAttr(
                openGod
              )}">Open ${escapeHtml(openGod)} builds →</button>`
            : ""
        }`;
      detail.querySelector("[data-open-god]")?.addEventListener("click", () => {
        const name = detail
          .querySelector("[data-open-god]")
          ?.getAttribute("data-open-god");
        if (name) selectGod(name, true);
      });
    };
    const bindChips = (el, kind, rows) => {
      if (!el) return;
      el.innerHTML = (rows || [])
        .map((row, idx) => {
          const label =
            kind === "god"
              ? shortChipLabel(String(row.name || "").split("(")[0].trim(), 16)
              : shortChipLabel(row.name, 20);
          const tier =
            kind === "god"
              ? lookupGodTier(
                  String(row.name || "").split("(")[0].trim(),
                  row.role
                )
              : lookupItemTier(row.name);
          return `<button type="button" class="ph-chip ${leanClass(
            row.lean
          )}" data-ph-kind="${kind}" data-ph-idx="${idx}" aria-pressed="false">
            <span class="ph-chip-name">${escapeHtml(label)}</span>
            ${tierBadgeHtml(tier, { compact: true })}
            <span class="ph-chip-lean">${escapeHtml(leanLabel(row.lean))}</span>
          </button>`;
        })
        .join("");
      el.querySelectorAll(".ph-chip").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.getAttribute("data-ph-idx"));
          const active = btn.getAttribute("aria-pressed") === "true";
          el.querySelectorAll(".ph-chip").forEach((b) =>
            b.setAttribute("aria-pressed", "false")
          );
          if (ids.godsChips) {
            $(ids.godsChips)
              ?.querySelectorAll(".ph-chip")
              .forEach((b) => b.setAttribute("aria-pressed", "false"));
          }
          if (ids.itemsChips) {
            $(ids.itemsChips)
              ?.querySelectorAll(".ph-chip")
              .forEach((b) => b.setAttribute("aria-pressed", "false"));
          }
          if (active) {
            showDetail(null, null);
            return;
          }
          btn.setAttribute("aria-pressed", "true");
          showDetail(kind, rows[idx]);
        });
      });
    };
    bindChips(godsChips, "god", overview?.gods || []);
    bindChips(itemsChips, "item", overview?.items || []);
    if (detail) {
      detail.hidden = true;
      detail.innerHTML = "";
    }
    if (godsList) godsList.innerHTML = "";
    if (itemsList) itemsList.innerHTML = "";
    return true;
  }

  if (godsList) {
    godsList.innerHTML = (overview?.gods || [])
      .map((g) => {
        const godName = String(g.name || "").split("(")[0].trim();
        const tier = lookupGodTier(godName, g.role);
        return `<li class="ph-row ${leanClass(g.lean)}">
          <div class="ph-row-top">
            <strong>${escapeHtml(g.name || "")}</strong>
            ${g.role ? `<span class="ph-role">${escapeHtml(g.role)}</span>` : ""}
            ${tierBadgeHtml(tier)}
            <span class="ph-lean">${escapeHtml(leanLabel(g.lean))}</span>
          </div>
          <p>${escapeHtml(g.why || "")}</p>
        </li>`;
      })
      .join("");
  }
  if (itemsList) {
    itemsList.innerHTML = (overview?.items || [])
      .map((it) => {
        const tier = lookupItemTier(it.name);
        return `<li class="ph-row ${leanClass(it.lean)}">
          <div class="ph-row-top">
            <strong>${escapeHtml(it.name || "")}</strong>
            ${tierBadgeHtml(tier)}
            <span class="ph-lean">${escapeHtml(leanLabel(it.lean))}</span>
          </div>
          <p>${escapeHtml(it.why || "")}</p>
        </li>`;
      })
      .join("");
  }
  return true;
}

function setupPatchHighlights() {
  const root = $("#patch-highlights");
  if (!root) return;
  const data = state.featured_builds;
  const hasFeatured = (data?.builds || []).length > 0;
  const filled = fillPatchOverview({
    root: "#patch-highlights",
    title: "#patch-highlights-title",
    kicker: "#patch-highlights-kicker",
    summary: "#patch-highlights-summary",
    disclaimer: "#patch-highlights-disclaimer",
    gods: "#patch-gods-list",
    items: "#patch-items-list",
    compact: true,
    godsChips: "#patch-gods-chips",
    itemsChips: "#patch-items-chips",
    chipDetail: "#patch-chip-detail",
  });
  if (!filled && !hasFeatured) {
    root.hidden = true;
  }
}

function setupMetaPatchHighlights() {
  fillPatchOverview({
    root: "#meta-patch-highlights",
    title: "#meta-ph-title",
    kicker: "#meta-ph-kicker",
    summary: "#meta-ph-summary",
    disclaimer: "#meta-ph-disclaimer",
    gods: "#meta-ph-gods-list",
    items: "#meta-ph-items-list",
  });
}

function setupMetaLadderBanner() {
  const banner = $("#meta-ladder-banner");
  if (!banner) return;
  const data = state.featured_builds;
  const overview = data?.overview || state.meta_lab?.patch_overview;
  const cur = featuredCurrentPatch();
  const title = data?.current_patch_title || overview?.current_patch_title || "";
  const headline = overview?.headline || `${cur} ladder`;
  const upGods = (overview?.gods || [])
    .filter((g) => ["up", "buff"].includes(String(g.lean || "").toLowerCase()))
    .slice(0, 4)
    .map((g) => {
      const name = String(g.name || "").split("(")[0].trim();
      const tier = lookupGodTier(name, g.role);
      return `<button type="button" class="meta-banner-chip" data-tier-god="${escapeAttr(
        name
      )}"><span class="meta-banner-name">${escapeHtml(name)}</span>${tierBadgeHtml(
        tier,
        { compact: true }
      )}</button>`;
    })
    .join("");
  if (!overview && !(state.tiers?.overall || []).length) {
    banner.hidden = true;
    banner.innerHTML = "";
    return;
  }
  banner.hidden = false;
  banner.innerHTML = `
    <div class="meta-banner-copy">
      <p class="ph-kicker">${escapeHtml(title ? `${cur} · ${title}` : cur)}</p>
      <strong>${escapeHtml(headline)}</strong>
      <p class="muted">${escapeHtml(
        overview?.summary ||
          "Same composite ladder that ranks Builds role boards and Meta Lab watch lists."
      )}</p>
    </div>
    <div class="meta-banner-chips" aria-label="Patch lean-up gods">
      ${upGods || `<span class="muted">Open Meta Lab for patch watch lists.</span>`}
    </div>`;
  banner.querySelectorAll("[data-tier-god]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.getAttribute("data-tier-god");
      const row = (state.tiers?.overall || []).find((r) => r.entity_name === name);
      if (row) showTierDetail(row);
      selectGod(name, true);
    });
  });
}

function featuredCardHtml(entry, resolved, { selected = false } = {}) {
  const path = resolved?.path || {};
  const items = path.items || [];
  const starter = path.starter;
  const starterName =
    starter && typeof starter === "object" ? starter.name : starter;
  const roleCls = roleClass(entry.role);
  const preview = items.slice(0, 4);
  const more = Math.max(0, items.length - preview.length);
  const tierInfo = lookupGodTier(entry.god, entry.role);
  return `<button type="button" class="featured-card ${roleCls}${
    selected ? " is-selected" : ""
  }" data-featured-id="${escapeAttr(entry.id)}" aria-pressed="${
    selected ? "true" : "false"
  }">
    <div class="fc-top">
      ${artFrame({
        candidates: godIconCandidates(entry.god, 64),
        fallback: godInitials(entry.god),
        className: "fc-god-art bes-mono",
        alt: entry.god,
        title: entry.god,
      })}
      <div class="fc-meta">
        <div class="fc-name-row">
          <strong class="fc-god">${escapeHtml(entry.god)}</strong>
          <span class="fc-role-pill">${escapeHtml(entry.role)}</span>
          ${tierBadgeHtml(tierInfo)}
          ${featuredPatchBadge(entry)}
        </div>
        ${
          entry.aspect
            ? `<span class="fc-aspect">${escapeHtml(entry.aspect)}</span>`
            : ""
        }
        <span class="fc-headline">${escapeHtml(entry.headline || "")}</span>
      </div>
    </div>
    <p class="fc-tagline">${escapeHtml(entry.tagline || "")}</p>
    <div class="fc-items" aria-hidden="true">
      ${
        starterName
          ? `<span class="fc-item-chip is-starter" title="${escapeAttr(
              starterName
            )}">${artFrame({
              candidates: itemIconCandidates(starterName, 48),
              fallback: itemInitials(starterName),
              className: "fc-item-art",
              alt: starterName,
            })}</span>`
          : ""
      }
      ${preview
        .map((it) => {
          const nm = it?.name || it;
          return `<span class="fc-item-chip" title="${escapeAttr(nm)}">${artFrame({
            candidates: itemIconCandidates(nm, 48),
            fallback: itemInitials(nm),
            className: "fc-item-art",
            alt: nm,
          })}</span>`;
        })
        .join("")}
      ${more ? `<span class="fc-more">+${more}</span>` : ""}
    </div>
    <span class="fc-open">${selected ? "Hide guide ▲" : "Why this build ▼"}</span>
  </button>`;
}

function featuredDetailHtml(entry, resolved) {
  const path = resolved?.path || {};
  const items = path.items || [];
  const starter = path.starter;
  const starterName =
    starter && typeof starter === "object" ? starter.name : starter;
  const relics = (path.relics || [])
    .map((r) => (typeof r === "object" ? r.name : r))
    .filter(Boolean);
  const whyList = entry.item_why || [];
  const buyRows = [];
  if (starterName) {
    buyRows.push({
      name: starterName,
      kind: "Starter",
      why: entry.starter_why || "Support starter for this path.",
    });
  }
  items.forEach((it, i) => {
    const nm = it?.name || it;
    buyRows.push({
      name: nm,
      kind: `Item ${i + 1}`,
      why: matchItemWhy(nm, whyList) || "Core shell piece for this kit cheese.",
    });
  });
  if (relics.length) {
    buyRows.push({
      name: relics.join(" + "),
      kind: "Relics",
      why: entry.relics_why || "Standard Support relics.",
    });
  }
  const loadoutItems = [
    ...(starterName ? [{ name: starterName, slot: "starter" }] : []),
    ...items.map((it) =>
      typeof it === "object" ? it : { name: it }
    ),
  ];
  return `<article class="featured-detail-card role-${escapeAttr(
    String(entry.role || "support").toLowerCase()
  )}">
    <div class="fd-head">
      ${artFrame({
        candidates: godIconCandidates(entry.god, 96),
        fallback: godInitials(entry.god),
        className: "fd-god-art bes-mono",
        alt: entry.god,
      })}
      <div class="fd-titles">
        <h3>${escapeHtml(entry.god)} <span class="muted">· ${escapeHtml(
    entry.role
  )}</span></h3>
        <div class="fd-patch-row">${featuredPatchBadge(entry)}${tierBadgeHtml(
          lookupGodTier(entry.god, entry.role)
        )}</div>
        ${
          entry.aspect
            ? `<p class="fd-aspect">${escapeHtml(entry.aspect)}</p>`
            : ""
        }
        <p class="fd-headline">${escapeHtml(entry.headline || "")}</p>
        ${
          entry.hook_label
            ? `<span class="fd-hook">${escapeHtml(entry.hook_label)}</span>`
            : ""
        }
      </div>
      <button type="button" class="btn-secondary fd-close" data-featured-close>Close</button>
    </div>
    <div class="fd-loadout">${loadoutRail(loadoutItems)}</div>
    <div class="fd-sections">
      <section class="fd-block">
        <h4>How the kit works</h4>
        <p>${escapeHtml(entry.ability_plain || "")}</p>
      </section>
      <section class="fd-block">
        <h4>Playstyle</h4>
        <p>${escapeHtml(entry.playstyle || "")}</p>
      </section>
      <section class="fd-block fd-items-why">
        <h4>Why these items</h4>
        <ol class="fd-why-list">
          ${buyRows
            .map(
              (row) => `<li>
              <div class="fd-why-item">
                ${artFrame({
                  candidates: String(row.name).includes(" + ")
                    ? []
                    : itemIconCandidates(row.name, 48),
                  fallback: itemInitials(row.name.split(" + ")[0]),
                  className: "fd-why-art",
                  alt: row.name,
                })}
                <div>
                  <strong>${escapeHtml(row.name)}</strong>
                  <span class="fd-why-kind">${escapeHtml(row.kind)}</span>
                  <p>${escapeHtml(row.why)}</p>
                </div>
              </div>
            </li>`
            )
            .join("")}
        </ol>
      </section>
    </div>
    <p class="fd-foot muted">This path also lives on the normal ${escapeHtml(
      entry.god
    )} god card below. Featured is the guided tour.</p>
  </article>`;
}

function setupFeaturedBuilds() {
  setupPatchHighlights();

  const fold = $("#featured-builds");
  const grid = $("#featured-builds-grid");
  const detail = $("#featured-builds-detail");
  const blurbEl = $("#featured-builds-blurb");
  const titleEl = $("#featured-builds-title");
  const filters = $("#featured-patch-filters");
  if (!fold || !grid) return;

  const data = state.featured_builds;
  const entries = data?.builds || [];
  if (!entries.length) {
    fold.hidden = true;
    return;
  }
  fold.hidden = false;
  if (titleEl && data.title) titleEl.textContent = data.title;
  if (blurbEl && data.blurb) blurbEl.textContent = data.blurb;

  const cur = featuredCurrentPatch();
  const archivePatches = [
    ...new Set(
      entries
        .map((e) => featuredEntryPatch(e))
        .filter((p) => p && p !== cur)
    ),
  ];
  const hasArchive = archivePatches.length > 0;
  if (!hasArchive && featuredPatchFilter === "archive") {
    featuredPatchFilter = "current";
  }

  const filteredEntries = () => {
    if (featuredPatchFilter === "all") return entries;
    if (featuredPatchFilter === "archive") {
      return entries.filter((e) => featuredEntryPatch(e) !== cur);
    }
    return entries.filter((e) => featuredEntryPatch(e) === cur);
  };

  const paintFilters = () => {
    if (!filters) return;
    if (!hasArchive) {
      filters.hidden = true;
      filters.innerHTML = "";
      return;
    }
    filters.hidden = false;
    const archiveLabel =
      archivePatches.length === 1
        ? archivePatches[0]
        : `Earlier (${archivePatches.join(", ")})`;
    const opts = [
      { id: "current", label: `This patch (${cur})` },
      { id: "archive", label: archiveLabel },
      { id: "all", label: "All" },
    ];
    filters.innerHTML = opts
      .map(
        (o) => `<button type="button" class="featured-filter-btn${
          featuredPatchFilter === o.id ? " active" : ""
        }" data-featured-filter="${o.id}">${escapeHtml(o.label)}</button>`
      )
      .join("");
  };

  const paint = () => {
    paintFilters();
    const list = filteredEntries();
    if (
      featuredActiveId &&
      !list.some((e) => e.id === featuredActiveId)
    ) {
      featuredActiveId = null;
    }
    grid.innerHTML = list.length
      ? list
          .map((entry) => {
            const resolved = resolveFeaturedPath(entry);
            return featuredCardHtml(entry, resolved, {
              selected: featuredActiveId === entry.id,
            });
          })
          .join("")
      : `<p class="muted featured-empty">No featured builds in this filter.</p>`;

    if (!detail) return;
    if (!featuredActiveId) {
      detail.hidden = true;
      detail.innerHTML = "";
      return;
    }
    const entry = entries.find((e) => e.id === featuredActiveId);
    if (!entry) {
      detail.hidden = true;
      detail.innerHTML = "";
      return;
    }
    const resolved = resolveFeaturedPath(entry);
    detail.hidden = false;
    detail.innerHTML = featuredDetailHtml(entry, resolved);
    detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  if (!fold.dataset.featuredBound) {
    fold.dataset.featuredBound = "1";
    grid.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-featured-id]");
      if (!btn) return;
      const id = btn.getAttribute("data-featured-id");
      featuredActiveId = featuredActiveId === id ? null : id;
      paint();
    });
    detail?.addEventListener("click", (e) => {
      if (e.target.closest("[data-featured-close]")) {
        featuredActiveId = null;
        paint();
      }
    });
    filters?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-featured-filter]");
      if (!btn) return;
      featuredPatchFilter = btn.getAttribute("data-featured-filter") || "current";
      paint();
    });
  }

  paint();
}

function setupBuilds() {
  const roles = ["Carry", "Mid", "Jungle", "Solo", "Support"].filter(
    (r) => state.builds?.roles?.[r]
  );
  const pills = $("#role-pills");
  const search = $("#build-god-search");
  let activeRole = roles[0] || "Mid";
  try {
    const saved = localStorage.getItem("shared_role");
    if (saved && roles.some((r) => r === saved)) activeRole = saved;
  } catch (_) {}
  let focusGodName = null;
  let buildsMode = "search"; // "search" (god-first) | "role" (browse ladder by lane)
  let searchFocusGod = null;

  pills.innerHTML = roles
    .map(
      (r) =>
        `<button type="button" class="role-pill ${r === activeRole ? "active" : ""}" data-role="${r}">${r}</button>`
    )
    .join("");

  const syncModeToggle = () => {
    $$(".builds-mode-btn").forEach((btn) => {
      const mode = btn.getAttribute("data-builds-mode") || "search";
      btn.classList.toggle("active", mode === buildsMode);
    });
    const label = $("#builds-search-label");
    if (label) {
      label.textContent =
        buildsMode === "role" ? "Filter this role" : "Find a god";
    }
    if (search) {
      search.placeholder =
        buildsMode === "role"
          ? `Filter ${activeRole} roster…`
          : "Type a god — see every role build for them…";
    }
    const homeHint = $("#builds-god-home-hint");
    if (homeHint) {
      homeHint.hidden = buildsMode !== "search" || !!searchFocusGod;
    }
  };

  const setRole = (role, { updateHash = true } = {}) => {
    const hit = roles.find((r) => r.toLowerCase() === String(role || "").toLowerCase());
    if (!hit) return false;
    activeRole = hit;
    focusGodName = null;
    // Role browse is explicit — leave god detail and show the lane ladder
    if (buildsMode === "search") {
      searchFocusGod = null;
      buildsMode = "role";
      const detail = $("#builds-any-detail");
      if (detail) {
        detail.hidden = true;
        detail.innerHTML = "";
      }
      if (search) search.value = "";
      const anySearch = $("#builds-any-search");
      if (anySearch) anySearch.value = "";
    }
    syncSharedRole(activeRole);
    pills.querySelectorAll(".role-pill").forEach((b) =>
      b.classList.toggle("active", b.dataset.role === activeRole)
    );
    applyBuildsModeUi();
    render();
    updateBreadcrumbs("builds", { role: activeRole });
    if (updateHash) syncHashFromUi("builds");
    return true;
  };

  const applyBuildsModeUi = () => {
    const roleView = $("#builds-view-role");
    if (roleView) roleView.hidden = false;
    const searchView = $("#builds-view-search");
    if (searchView) searchView.hidden = true;
    const detail = $("#builds-any-detail");
    const godsBox = $("#build-gods");
    const jobWrap = $("#role-job-wrap");
    const allHits = $("#builds-all-hits");
    const patchHighlights = $("#patch-highlights");
    const rosterLabel = $("#builds-roster-label");
    const roleBrowse = $("#builds-role-browse");
    const godHome = $("#builds-god-home");
    const viewingGod = buildsMode === "search" && !!searchFocusGod;
    const godHomeMode = buildsMode === "search" && !searchFocusGod;
    const roleMode = buildsMode === "role";
    if (detail) detail.hidden = !viewingGod;
    if (roleBrowse) roleBrowse.hidden = !roleMode;
    if (godsBox) godsBox.hidden = !roleMode;
    if (jobWrap) jobWrap.hidden = !roleMode;
    if (rosterLabel) rosterLabel.hidden = !roleMode;
    const homeQuery = (
      search?.value ||
      $("#builds-any-search")?.value ||
      ""
    ).trim();
    if (godHome) {
      // Home is search-only: hide the A–Z wall until the user types a query
      godHome.hidden = !godHomeMode || !homeQuery;
    }
    if (patchHighlights) {
      const fb = state.featured_builds;
      const hasPatch =
        !!(fb?.overview && (fb.overview.gods?.length || fb.overview.items?.length)) ||
        (fb?.builds || []).length > 0;
      // Compact patch + featured on empty home; hide while searching / god detail / role browse
      patchHighlights.hidden = !godHomeMode || !hasPatch || !!homeQuery;
    }
    if (allHits && (viewingGod || roleMode)) allHits.hidden = true;
    syncModeToggle();
  };

  const setMode = (mode, { updateHash = true } = {}) => {
    buildsMode = mode === "role" ? "role" : "search";
    if (buildsMode === "role") {
      searchFocusGod = null;
      const detail = $("#builds-any-detail");
      if (detail) {
        detail.hidden = true;
        detail.innerHTML = "";
      }
      const godHome = $("#builds-god-home");
      if (godHome) godHome.hidden = true;
    } else {
      // Returning to god-first clears role-filter text so the full A–Z list shows
      focusGodName = null;
      if (!searchFocusGod && search) search.value = "";
      const anySearch = $("#builds-any-search");
      if (anySearch && !searchFocusGod) anySearch.value = "";
    }
    applyBuildsModeUi();
    if (buildsMode === "search") {
      if (searchFocusGod) focusSearchGod(searchFocusGod, { updateHash: false });
      else renderGodHome();
    } else render();
    updateBreadcrumbs("builds", {
      role: activeRole,
      god: buildsMode === "search" ? searchFocusGod : focusGodName,
    });
    if (updateHash) syncHashFromUi("builds");
  };

  const render = () => {
    const data = state.builds?.roles?.[activeRole];
    const t = data?.template || {};
    const job = ROLE_JOB[activeRole] || { title: activeRole, blurb: t.description || "" };
    const st = t.typical_starter || t.starter;

    setActiveRoleTheme(activeRole);
    const rj = $("#role-job");
    if (rj) {
      rj.className = `card role-job ${roleClass(activeRole)}`;
      rj.innerHTML = `
        <div class="role-job-head">
          <h2>${escapeHtml(job.title)}</h2>
        </div>
        <p class="role-job-blurb">${escapeHtml(job.blurb || t.description || "")}</p>
        ${
          st
            ? `<p class="muted">Common starter idea: <strong>${escapeHtml(st.name)}</strong> — still pick a god below for a full path.</p>`
            : ""
        }
        <p class="muted" style="margin:0">This is only role context. The <strong>god cards below</strong> are the real builds.</p>
        ${blendCalibrationStrip()}
      `;
    }
    const rosterLabel = $("#builds-roster-label");
    if (rosterLabel && !rosterLabel.hidden) {
      let calEl = rosterLabel.querySelector(".blend-cal-strip");
      const stripHtml = blendCalibrationStrip();
      if (stripHtml) {
        if (!calEl) {
          rosterLabel.insertAdjacentHTML("beforeend", stripHtml);
        } else {
          calEl.outerHTML = stripHtml;
        }
      }
    }

    const q = (search.value || "").toLowerCase().trim();
    let gods = [...(data?.recommended_gods || [])];
    // Aspect-only role unlocks (e.g. Kali Unbound Destruction → Carry)
    // Append after role-tier order — never insert above ranked natives
    const seenNames = new Set(gods.map((gb) => gb.god));
    const roleTierPre = state.tiers?.[`role:${activeRole}`] || [];
    const roleTierPreBy = new Map(
      roleTierPre.map((r) => [r.entity_name || r.name, r])
    );
    for (const g of state.gods || []) {
      if (seenNames.has(g.name)) continue;
      const base = (g.conquest_by_role || {})[activeRole];
      if (base) continue; // base already covers this role elsewhere
      const byAspect = g.conquest_by_aspect || {};
      for (const [aname, roleMap] of Object.entries(byAspect)) {
        const ab = roleMap?.[activeRole];
        if (!ab) continue;
        const tr = roleTierPreBy.get(g.name);
        gods.push({
          ...ab,
          god: g.name,
          is_aspect: true,
          aspect_name: aname,
          aspect_description: ab.aspect_description ||
            (g.aspects || []).find((a) => a.name === aname)?.description,
          // Role ladder if present; else park after ranked list (not overall rank)
          tier: tr?.tier || ab.tier || g.tier,
          rank: tr?.rank_in_scope ?? 950,
          damage_type: g.primary_damage_type,
        });
        seenNames.add(g.name);
        break; // one aspect path per god in the list
      }
    }
    // Align with Tiers tab: same role:{Role} ladder order (rank_in_scope)
    const roleTier = state.tiers?.[`role:${activeRole}`] || [];
    const roleTierByName = new Map(
      roleTier.map((r) => [r.entity_name || r.name, r])
    );
    const nativeFor = (name) => {
      const g = (state.gods || []).find((x) => x.name === name);
      const n = g?.native_roles || g?.role_list || g?.roles || [];
      return Array.isArray(n) ? n.map(String) : [];
    };
    gods.forEach((gb) => {
      if (gb.is_native == null) {
        gb.is_native = nativeFor(gb.god).includes(activeRole);
      }
      // Prefer live role-tier row so Builds matches Tiers even if export is stale
      const tr = roleTierByName.get(gb.god);
      if (tr) {
        if (tr.rank_in_scope != null) gb.rank = tr.rank_in_scope;
        if (tr.tier) gb.tier = tr.tier;
        if (tr.score != null) gb.model_score = tr.score;
      } else if (gb.rank == null) {
        // Flex / aspect-only not on role ladder → after all ranked gods
        gb.rank = 900 + (gb.is_native ? 0 : 50);
      }
    });
    gods.sort((a, b) => {
      const ra = Number(a.rank ?? 9999);
      const rb = Number(b.rank ?? 9999);
      if (ra !== rb) return ra - rb;
      return String(a.god || "").localeCompare(String(b.god || ""));
    });
    if (q) gods = gods.filter((g) => (g.god || "").toLowerCase().includes(q));
    const countEl = $("#build-god-count");
    if (countEl) {
      countEl.textContent = q
        ? `${gods.length} in ${activeRole} matching “${q}”`
        : `${gods.length} gods · ${activeRole}`;
    }

    const godsBox = $("#build-gods");
    if (godsBox) {
      godsBox.hidden = buildsMode === "search" && !!searchFocusGod;
      godsBox.innerHTML = gods.length
        ? gods
            .map((gb) =>
              godPickCard(gb, activeRole, {
                isNative: !!gb.is_native,
              })
            )
            .join("")
        : emptyHud(
            "No gods in this role",
            q
              ? `Nothing in ${activeRole} matches “${q}”. Try the matches above, or clear search.`
              : `No builds for ${activeRole} yet.`
          );
    }
    renderAllGodHits(q);
  };

  const renderAllGodHits = (qRaw) => {
    const box = $("#builds-all-hits");
    if (!box) return;
    const q = (qRaw || "").toLowerCase().trim();
    if (q.length < 2 || (buildsMode === "search" && searchFocusGod)) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    let gods = [...(state.gods || [])].filter((g) =>
      (g.name || "").toLowerCase().includes(q)
    );
    gods.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    // Prefer exact / prefix matches first
    gods.sort((a, b) => {
      const an = (a.name || "").toLowerCase();
      const bn = (b.name || "").toLowerCase();
      const as = an === q ? 0 : an.startsWith(q) ? 1 : 2;
      const bs = bn === q ? 0 : bn.startsWith(q) ? 1 : 2;
      return as - bs || an.localeCompare(bn);
    });
    if (!gods.length) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    box.hidden = false;
    box.innerHTML =
      `<p class="builds-all-label muted">All gods matching “${escapeHtml(q)}” — tap for every role</p>` +
      gods
        .slice(0, 24)
        .map((g) => {
          const active =
            searchFocusGod &&
            g.name.toLowerCase() === String(searchFocusGod).toLowerCase();
          return `<button type="button" class="builds-any-chip${
            active ? " active" : ""
          }" data-search-god="${escapeAttr(g.name)}">
            <span class="bes-name">${escapeHtml(g.name)}</span>
            <span class="tier-pill tier-${g.tier || ""}">${escapeHtml(g.tier || "?")}</span>
          </button>`;
        })
        .join("");
  };

  pills.querySelectorAll(".role-pill").forEach((btn) => {
    btn.addEventListener("click", () => setRole(btn.dataset.role));
  });
  search?.addEventListener("input", () => {
    focusGodName = null;
    const anySearch = $("#builds-any-search");
    if (anySearch) anySearch.value = search.value || "";
    // Typing while viewing a god returns to the god list (stay god-first)
    if (buildsMode === "search" && searchFocusGod) {
      searchFocusGod = null;
      const detail = $("#builds-any-detail");
      if (detail) {
        detail.hidden = true;
        detail.innerHTML = "";
      }
      applyBuildsModeUi();
      renderGodHome();
      syncHashFromUi("builds");
      return;
    }
    if (buildsMode === "search") {
      applyBuildsModeUi();
      renderGodHome();
      return;
    }
    render();
  });
  search?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const q = (search.value || "").trim();
    if (!q) return;
    // Enter in role browse still jumps to that god's full multi-role page
    const exact = (state.gods || []).find(
      (g) => (g.name || "").toLowerCase() === q.toLowerCase()
    );
    const prefix = (state.gods || []).filter((g) =>
      (g.name || "").toLowerCase().startsWith(q.toLowerCase())
    );
    const hit = exact || (prefix.length === 1 ? prefix[0] : null);
    if (hit) {
      e.preventDefault();
      focusSearchGod(hit.name);
    }
  });
  $("#build-gods")?.addEventListener("click", (e) => {
    const pick = e.target.closest("[data-search-god]");
    if (pick) {
      e.preventDefault();
      focusSearchGod(pick.getAttribute("data-search-god"));
      return;
    }
    const counterBtn = e.target.closest("[data-counter-god]");
    if (counterBtn) {
      e.preventDefault();
      openCounterWithGod(
        counterBtn.getAttribute("data-counter-god"),
        counterBtn.getAttribute("data-counter-role") || activeRole
      );
      return;
    }
    const btn = e.target.closest("[data-open-god]");
    if (!btn) return;
    selectGod(btn.getAttribute("data-open-god"), true);
  });

  /* --- God-first home + search --- */
  const godNativeRoles = (g) => {
    const raw = g?.native_roles || g?.roles || [];
    if (Array.isArray(raw)) return raw.map(String);
    if (typeof raw === "string") {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.map(String);
      } catch (_) {}
      return raw.split(/[,/|]/).map((s) => s.trim()).filter(Boolean);
    }
    return [];
  };

  const renderGodHome = () => {
    const list = $("#builds-god-home");
    if (!list) return;
    const q = (search?.value || $("#builds-any-search")?.value || "")
      .toLowerCase()
      .trim();
    const hint = $("#builds-god-home-hint");
    if (hint && buildsMode === "search" && !searchFocusGod) {
      hint.hidden = false;
      hint.textContent = q
        ? "Matching gods — tap for every role path"
        : "Type a god name to see their builds. Patch tips and Featured paths are below — the full god list only shows when you search.";
    }
    // Seamless home: no A–Z god wall until the user searches
    if (!q) {
      list.hidden = true;
      list.innerHTML = "";
      return;
    }
    let gods = [...(state.gods || [])]
      .filter((g) => (g.name || "").toLowerCase().includes(q))
      .sort((a, b) => {
        const an = (a.name || "").toLowerCase();
        const bn = (b.name || "").toLowerCase();
        const as = an === q ? 0 : an.startsWith(q) ? 1 : 2;
        const bs = bn === q ? 0 : bn.startsWith(q) ? 1 : 2;
        return as - bs || an.localeCompare(bn);
      });
    if (hint && buildsMode === "search" && !searchFocusGod) {
      hint.textContent = `${gods.length} god${
        gods.length === 1 ? "" : "s"
      } matching “${q}” — tap for every role path`;
    }
    list.hidden = false;
    list.innerHTML = gods.length
      ? gods
          .slice(0, 40)
          .map((g) => {
            const natives = godNativeRoles(g);
            const nativeBit = natives.length
              ? `<span class="muted">${escapeHtml(natives.slice(0, 2).join(" · "))}</span>`
              : `<span class="muted">${escapeHtml(g.pantheon || "")}</span>`;
            return `<button type="button" class="builds-any-chip" data-search-god="${escapeAttr(
              g.name
            )}">
              <span class="bes-name">${escapeHtml(g.name)}</span>
              <span class="tier-pill tier-${g.tier || ""}">${escapeHtml(g.tier || "?")}</span>
              ${nativeBit}
            </button>`;
          })
          .join("")
      : emptyHud("No gods match", "Try another spelling.");
  };

  const renderSearchList = () => {
    // Legacy list hook — god-first home owns the chip grid now
    if (buildsMode === "search" && !searchFocusGod) renderGodHome();
  };

  const focusSearchGod = (name, { updateHash = true } = {}) => {
    const g = findGodByName(name) || (state.gods || []).find((x) => x.name === name);
    if (!g) return false;
    searchFocusGod = g.name;
    state.selectedGod = g;
    buildsMode = "search";
    if (search) search.value = g.name;
    const anySearch = $("#builds-any-search");
    if (anySearch) anySearch.value = g.name;
    applyBuildsModeUi();
    const detail = $("#builds-any-detail");
    if (detail) {
      detail.hidden = false;
      const roleOrder = ["Carry", "Mid", "Jungle", "Solo", "Support"];
      const nativeSet = new Set(
        godNativeRoles(g).map((r) => String(r).toLowerCase())
      );
      // Native roles first, then flex — still within Carry→Support order
      const ordered = [...roleOrder].sort((a, b) => {
        const an = nativeSet.has(a.toLowerCase()) ? 0 : 1;
        const bn = nativeSet.has(b.toLowerCase()) ? 0 : 1;
        if (an !== bn) return an - bn;
        return roleOrder.indexOf(a) - roleOrder.indexOf(b);
      });
      const cards = [];
      let primaryRole = activeRole;
      for (const role of ordered) {
        const gb = findGodBuild(g, role);
        if (!gb) continue;
        const isNative =
          nativeSet.has(role.toLowerCase()) && !gb.flex_role && !gb.is_aspect;
        if (isNative && cards.length === 0) primaryRole = role;
        cards.push(
          godBuildCard(
            {
              ...gb,
              god: g.name,
              tier: gb.tier || g.tier,
              rank: gb.rank ?? g.rank_in_scope,
              damage_type: g.primary_damage_type,
            },
            role,
            {
              open: true,
              isNative,
              showRoleLabel: true,
            }
          )
        );
      }
      if (cards.length && nativeSet.size) {
        const firstNative = ordered.find((r) => nativeSet.has(r.toLowerCase()));
        if (firstNative) primaryRole = firstNative;
      }
      detail.innerHTML = `
        <div class="builds-any-detail-head">
          <button type="button" class="btn-ghost builds-back-btn" id="builds-back-role">← All gods</button>
          <h2>${escapeHtml(g.name)}</h2>
          <p class="muted">${escapeHtml(
            [
              g.pantheon,
              g.primary_damage_type,
              g.tier ? `Tier ${g.tier}` : "",
              godNativeRoles(g).length
                ? `Native: ${godNativeRoles(g).join(", ")}`
                : "",
            ]
              .filter(Boolean)
              .join(" · ")
          )}</p>
          <p class="builds-god-path-blurb muted">Paths below are tailored per role — native lanes first, then flex.</p>
          <div class="card-actions">
            <button type="button" class="btn-primary" data-counter-god="${escapeAttr(
              g.name
            )}" data-counter-role="${escapeAttr(primaryRole)}">Open in Counter</button>
          </div>
        </div>
        <div class="build-god-grid">${
          cards.length
            ? cards.join("")
            : emptyHud("No paths", "No conquest builds for this god yet.")
        }</div>`;
      detail.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    updateBreadcrumbs("builds", { god: g.name });
    if (updateHash) syncHashFromUi("builds");
    return true;
  };

  // Deep links #builds/Role/God open the full recommended-builds screen
  const focusGod = (name, { updateHash = true } = {}) =>
    focusSearchGod(name, { updateHash });

  $("#builds-any-search")?.addEventListener("input", () => {
    renderSearchList();
  });
  const onSearchGodChip = (e) => {
    const btn = e.target.closest("[data-search-god]");
    if (!btn) return;
    focusSearchGod(btn.getAttribute("data-search-god"));
  };
  $("#builds-any-list")?.addEventListener("click", onSearchGodChip);
  $("#builds-all-hits")?.addEventListener("click", onSearchGodChip);
  $("#builds-god-home")?.addEventListener("click", onSearchGodChip);
  $("#builds-any-detail")?.addEventListener("click", (e) => {
    if (e.target.closest("#builds-back-role")) {
      e.preventDefault();
      searchFocusGod = null;
      if (search) search.value = "";
      const anySearch = $("#builds-any-search");
      if (anySearch) anySearch.value = "";
      const detail = $("#builds-any-detail");
      if (detail) {
        detail.hidden = true;
        detail.innerHTML = "";
      }
      buildsMode = "search";
      applyBuildsModeUi();
      renderGodHome();
      updateBreadcrumbs("builds", {});
      syncHashFromUi("builds");
      return;
    }
    const pathTog = e.target.closest("button.path-tog[data-path-mode]");
    if (pathTog) {
      e.preventDefault();
      e.stopPropagation();
      const card = pathTog.closest("details.build-expand");
      if (!card) return;
      const mode = pathTog.getAttribute("data-path-mode") === "aspect" ? "aspect" : "base";
      card.setAttribute("data-current-path", mode);
      card.classList.toggle("is-aspect", mode === "aspect");
      card.querySelectorAll("button.path-tog").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-path-mode") === mode);
      });
      const nameEl = card.querySelector("[data-path-aspect-name]");
      if (nameEl) nameEl.hidden = mode !== "aspect";
      card.querySelectorAll("[data-path-panel]").forEach((p) => {
        p.hidden = p.getAttribute("data-path-panel") !== mode;
      });
      const pill = card.querySelector("[data-path-summary-pill]");
      if (pill) {
        pill.textContent = mode === "aspect" ? "ASPECT" : "BASE";
        pill.classList.toggle("path-aspect", mode === "aspect");
        pill.classList.toggle("path-base", mode !== "aspect");
      }
      const panel = card.querySelector(`[data-path-panel="${mode}"]`);
      const starter = panel?.querySelector(".starter-line")?.textContent?.replace(/^Start\s*/i, "").trim();
      const names = [...(panel?.querySelectorAll(".buy-name") || [])]
        .slice(0, 3)
        .map((n) => n.textContent.trim())
        .filter(Boolean);
      const sub = card.querySelector("[data-path-summary-sub]");
      if (sub) {
        sub.innerHTML = `Start <strong>${escapeHtml(starter || "—")}</strong>${
          names.length ? ` · ${escapeHtml(names.join(" → "))}${names.length >= 3 ? "…" : ""}` : ""
        }`;
      }
      return;
    }
    const counterBtn = e.target.closest("[data-counter-god]");
    if (counterBtn) {
      e.preventDefault();
      openCounterWithGod(
        counterBtn.getAttribute("data-counter-god"),
        counterBtn.getAttribute("data-counter-role") || activeRole
      );
    }
  });
  $$(".builds-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      setMode(btn.getAttribute("data-builds-mode") || "role");
    });
  });

  routeState.build = {
    getRole: () => activeRole,
    getGod: () => (buildsMode === "search" ? searchFocusGod : focusGodName),
    getMode: () => buildsMode,
    setRole,
    setMode,
    focusGod,
    focusSearchGod,
  };
  applyBuildsModeUi();
  // God-first home by default; role browse only when toggled / deep-linked
  if (buildsMode === "search") renderGodHome();
  else render();
  syncSharedRole(activeRole);
}

function findGodBuild(godObj, role) {
  if (!godObj || !role) return null;
  const base = (godObj.conquest_by_role || {})[role];
  if (base) return { ...base, is_aspect: false };
  const byAspect = godObj.conquest_by_aspect || {};
  for (const [aname, roleMap] of Object.entries(byAspect)) {
    const ab = roleMap?.[role];
    if (ab) {
      return {
        ...ab,
        is_aspect: true,
        aspect_name: aname,
        aspect_description: ab.aspect_description,
      };
    }
  }
  // builds.json recommended
  const rec = (state.builds?.roles?.[role]?.recommended_gods || []).find(
    (x) => x.god === godObj.name
  );
  return rec || null;
}

function openCounterWithGod(godName, role) {
  const g = findGodByName(godName)?.name || godName;
  activateTab("counter", { updateHash: false });
  if ($("#ctr-you")) {
    $("#ctr-you").value = g;
    try {
      localStorage.setItem("ctr_you", g);
    } catch (_) {}
  }
  if (role) syncSharedRole(role);
  if (typeof setSlotMode === "function") setSlotMode("enemy");
  if (typeof renderYourTeam === "function") renderYourTeam();
  if (typeof updateLobbyCount === "function") updateLobbyCount();
  updateBreadcrumbs("counter");
  if (!routeState.suppressHash) syncHashFromUi("counter");
  showToast?.(`${g} → Counter`);
  queueMicrotask(() => {
    try {
      $("#ctr-enemy-add")?.focus({ preventScroll: true });
    } catch {
      $("#ctr-enemy-add")?.focus();
    }
  });
}

function copyPathText(starter, items, god, role, pathLabel, skillOrder) {
  const lines = [
    `${god} · ${role}${pathLabel ? ` · ${pathLabel}` : ""}`,
    starter ? `Start: ${starter}` : "",
    skillOrder ? `Skills: ${skillOrder}` : "",
    ...(items || []).map((it, i) => `${i + 1}. ${it.name || it}`),
  ].filter(Boolean);
  return lines.join("\n");
}

/** Aspect buy-orders for a god+role from gods.json (may be multiple aspects). */
function resolveAspectPathsForRole(godName, role) {
  const g = findGodByName(godName);
  if (!g) return [];
  const out = [];
  const byAspectAll = g.conquest_by_aspect || {};
  for (const [aname, roleMap] of Object.entries(byAspectAll)) {
    const build = roleMap?.[role];
    if (!build) continue;
    const meta = (g.aspects || []).find((a) => a.name === aname) || { name: aname };
    out.push({
      aspect_name: aname,
      aspect_description: build.aspect_description || meta.description || "",
      build,
    });
  }
  if (!out.length && (g.conquest_by_role_aspect || {})[role]) {
    const build = g.conquest_by_role_aspect[role];
    const meta = (g.aspects || [])[0] || { name: "Aspect" };
    out.push({
      aspect_name: meta.name || build.aspect_name || "Aspect",
      aspect_description: build.aspect_description || meta.description || "",
      build,
    });
  }
  return out;
}

function shortAspectLabel(name) {
  return (
    String(name || "Aspect")
      .replace(/^Aspect of (the\s+)?/i, "")
      .trim() || "Aspect"
  );
}

function renderGodPathPanel(gb, role, opts = {}) {
  const itemsG = gb.items || gb.full_path || [];
  const penG = gb.pen_total ?? itemsG.reduce((s, it) => s + (it.pen || 0), 0);
  const mitG = itemsG.reduce((s, it) => s + (it.damp || 0) + (it.plat || 0) + (it.ten || 0), 0);
  const showMit = role === "Support" || role === "Solo";
  const effects = gb.kit_effects || [];
  const isAspect = !!opts.isAspect;
  const isNative = !!opts.isNative;
  const aspectName = opts.aspectName || gb.aspect_name || "";
  const aspectDesc = opts.aspectDescription || gb.aspect_description || "";
  const pathLabel = isAspect ? aspectName || "Aspect" : "Base kit";
  const shortWhy = String(gb.why || "").split(".")[0];
  const buildDeep = `#builds/${encodeURIComponent(role)}/${encodeURIComponent(gb.god || opts.godName || "")}`;
  const shareData = {
    mode: isAspect ? "aspect" : "base",
    god: gb.god || opts.godName,
    role,
    title: `${gb.god || opts.godName} · ${role}`,
    subtitle: `Tier ${gb.tier || opts.tier || "?"} · #${gb.rank ?? opts.rank ?? "—"} · ${
      gb.damage_type || opts.damageType || ""
    } · ${isAspect ? aspectName || "aspect" : isNative ? "native role" : "off-role"}`,
    why: gb.why || "",
    starter: gb.starter?.name || "",
    items: itemsForShare(itemsG),
    tags: [
      isAspect ? "ASPECT" : "BASE",
      isNative ? "native" : "off-role",
      role,
      isAspect ? shortAspectLabel(aspectName) : null,
      gb.archetype ? String(gb.archetype).replace(/_/g, " ") : null,
    ].filter(Boolean),
    footerLeft: `CONQUEST // ${role.toUpperCase()}`,
    deeplink: buildDeep,
    aspect: isAspect,
  };
  const copyPayload = copyPathText(
    gb.starter?.name,
    itemsG,
    gb.god || opts.godName,
    role,
    pathLabel,
    gb.skill_order
  );
  const absLink = absoluteShareUrl(shareData);
  const preview = itemsG
    .slice(0, 3)
    .map((it) => it.name)
    .join(" → ");
  return {
    preview,
    starterName: gb.starter?.name || "—",
    html: `
        <p class="card-plain-what">
          <strong>${escapeHtml(role)}</strong> — buy top first ·
          <span class="path-kind-label">${isAspect ? "ASPECT" : "BASE"}</span>${
            isAspect && aspectName
              ? ` · ${escapeHtml(aspectName)}`
              : isNative
                ? " · native role"
                : " · off-role"
          }
        </p>
        ${
          isAspect && aspectDesc
            ? `<p class="aspect-blurb">${escapeHtml(String(aspectDesc).slice(0, 200))}</p>`
            : ""
        }
        ${shortWhy ? `<p class="why simple-why">${escapeHtml(shortWhy)}.</p>` : ""}
        <div class="build-meta conf-row">${buildConfidencePills(gb)}</div>
        <div class="starter-line"><span class="tag-start">Start</span> ${escapeHtml(gb.starter?.name || "—")}</div>
        ${
          gb.skill_order
            ? `<div class="skill-order-line" title="${escapeAttr(
                [
                  gb.skill_note || "",
                  gb.skill_names
                    ? `1=${gb.skill_names["1"] || "?"} · 2=${gb.skill_names["2"] || "?"} · 3=${
                        gb.skill_names["3"] || "?"
                      } · 4=${gb.skill_names["4"] || "Ult"}`
                    : "",
                ]
                  .filter(Boolean)
                  .join(" — ")
              )}">
                <span class="tag-skill">Skills</span>
                <code class="skill-order-seq">${escapeHtml(gb.skill_order)}</code>
                ${
                  gb.skill_priority
                    ? `<span class="muted skill-priority">max ${escapeHtml(gb.skill_priority)}</span>`
                    : ""
                }
              </div>`
            : ""
        }
        ${loadoutRail(itemsG)}
        <ol class="buy-list simple-buy">
          ${itemsG.map((it, i) => buyRow(it, i + 1, { simple: true })).join("")}
        </ol>
        <div class="muted gbc-relics">Relics: ${(gb.relics || []).map((r) => r.name).join(", ") || "—"}</div>
        ${flexChipsHtml(resolveFlexChips(gb, role), { compact: true })}
        <details class="extra-details">
          <summary>More detail</summary>
          <div class="build-meta">
            <span class="pill ${isAspect ? "path-aspect" : "path-base"}">${isAspect ? "ASPECT" : "BASE"}</span>
            ${gb.archetype ? `<span class="pill">${escapeHtml(String(gb.archetype).replace(/_/g, " "))}</span>` : ""}
            <span class="pill">pen ≈ ${fmt(penG, 0)}</span>
            ${showMit ? `<span class="pill">mit ≈ ${fmt(mitG, 0)}</span>` : ""}
            ${buildConfidencePills(gb)}
          </div>
          ${buildConfidenceDetail(gb)}
          ${
            effects.length
              ? `<div class="kit-effects">${effects
                  .slice(0, 6)
                  .map((t) => `<span class="tag effect">${escapeHtml(t)}</span>`)
                  .join("")}</div>`
              : ""
          }
          <p class="why">${escapeHtml(gb.why || "")}</p>
          ${flexChipsHtml(resolveFlexChips(gb, role), { compact: false })}
        </details>
        <div class="card-actions">
          <button type="button" class="btn-ghost btn-copy-path" data-copy-path="${escapeAttr(copyPayload)}" data-copy-msg="List copied">Copy list</button>
          <button type="button" class="btn-ghost" data-copy-path="${escapeAttr(absLink)}" data-copy-msg="Link copied">Copy link</button>
          <button type="button" class="btn-share" data-share-id="${registerShare(shareData)}">Share card</button>
          <button type="button" class="btn-ghost" data-counter-god="${escapeAttr(gb.god || opts.godName)}" data-counter-role="${escapeAttr(role)}">Counter lobby</button>
          <button type="button" class="linkish" data-open-god="${escapeAttr(gb.god || opts.godName)}">All roles →</button>
        </div>`,
  };
}

/** Role-list pick card — navigates to the full recommended-builds screen. */
function godPickCard(gb, role, opts = {}) {
  const godName = gb.god;
  const native = opts.isNative != null ? !!opts.isNative : !gb.flex_role && !gb.is_aspect;
  const godMeta = findGodByName(godName);
  const pantheon = godMeta?.pantheon || "";
  const mono = godInitials(godName);
  const items = gb.items || gb.full_path || [];
  const starter = gb.starter?.name || "—";
  const preview = items
    .slice(0, 2)
    .map((it) => it.name)
    .join(" → ");
  const roleBadge = native
    ? `<span class="pill hot compact-pill">Native</span>`
    : `<span class="pill compact-pill">Off-role</span>`;
  const confCompact = buildConfidencePills(gb, { compact: true });
  return `
    <button type="button" class="card build-card god-pick-card simple-build ${roleClass(role)}${
      native ? " is-native-role" : " is-flex-role"
    }" data-search-god="${escapeAttr(godName)}" data-god="${escapeAttr(godName)}" data-pantheon="${escapeAttr(pantheon)}">
      <span class="hud-br tl" aria-hidden="true"></span><span class="hud-br tr" aria-hidden="true"></span>
      <span class="hud-br bl" aria-hidden="true"></span><span class="hud-br br" aria-hidden="true"></span>
      <span class="gpc-top">
        <span class="bes-main">
          ${artFrame({
            candidates: godIconCandidates(godName, 64),
            fallback: mono,
            className: "bes-mono bes-art",
            alt: godName,
            title: pantheon || godName,
          })}
          <span class="bes-name">${escapeHtml(godName)}</span>
        </span>
        <span class="gpc-meta">
          ${roleBadge}
          ${confCompact}
          <span class="tier-pill tier-${gb.tier || ""}">${escapeHtml(gb.tier || "?")}</span>
        </span>
      </span>
      <span class="bes-sub muted">
        <span class="gpc-start">Start <strong>${escapeHtml(starter)}</strong></span>
        ${preview ? `<span class="gpc-preview">${escapeHtml(preview)}${items.length > 2 ? "…" : ""}</span>` : ""}
      </span>
      <span class="bes-cta">Recommended builds →</span>
    </button>`;
}

function godBuildCard(gb, role, opts = {}) {
  const godName = gb.god;
  const isNative = opts.isNative != null ? !!opts.isNative : !gb.flex_role && !gb.is_aspect;
  const aspectAlts = resolveAspectPathsForRole(godName, role);
  // Row may already be an aspect-only unlock
  const rowIsAspect = !!gb.is_aspect;
  const defaultMode = rowIsAspect && !opts.forceBase ? "aspect" : "base";
  const showRoleLabel = opts.showRoleLabel !== false;

  // Base payload: prefer exported recommended row when it's base; else god.conquest_by_role
  let baseGb = null;
  if (!rowIsAspect) {
    baseGb = gb;
  } else {
    const g = findGodByName(godName);
    baseGb = (g?.conquest_by_role || {})[role] || null;
    if (baseGb) {
      baseGb = {
        ...baseGb,
        god: godName,
        tier: gb.tier,
        rank: gb.rank,
        damage_type: gb.damage_type,
      };
    }
  }

  // Aspect payload: prefer matching aspect from row, else first alternate
  let aspectPick = null;
  if (aspectAlts.length) {
    aspectPick =
      aspectAlts.find((a) => a.aspect_name === gb.aspect_name) || aspectAlts[0];
  } else if (rowIsAspect) {
    aspectPick = {
      aspect_name: gb.aspect_name || "Aspect",
      aspect_description: gb.aspect_description || "",
      build: gb,
    };
  }

  const hasBase = !!baseGb;
  const hasAspect = !!aspectPick;
  const initialMode = defaultMode === "aspect" && hasAspect ? "aspect" : hasBase ? "base" : "aspect";

  const basePanel = hasBase
    ? renderGodPathPanel(baseGb, role, {
        isAspect: false,
        isNative,
        godName,
        tier: gb.tier,
        rank: gb.rank,
        damageType: gb.damage_type,
      })
    : null;
  const aspectPanel = hasAspect
    ? renderGodPathPanel(
        {
          ...aspectPick.build,
          god: godName,
          tier: gb.tier,
          rank: gb.rank,
          damage_type: gb.damage_type,
          aspect_name: aspectPick.aspect_name,
          aspect_description: aspectPick.aspect_description,
        },
        role,
        {
          isAspect: true,
          isNative,
          aspectName: aspectPick.aspect_name,
          aspectDescription: aspectPick.aspect_description,
          godName,
          tier: gb.tier,
          rank: gb.rank,
          damageType: gb.damage_type,
        }
      )
    : null;

  const activePanel = initialMode === "aspect" ? aspectPanel : basePanel;
  const pathToggle =
    hasBase && hasAspect
      ? `<div class="path-toggle" role="group" aria-label="Base or aspect path">
          <button type="button" class="path-tog path-base ${initialMode === "base" ? "active" : ""}" data-path-mode="base">BASE</button>
          <button type="button" class="path-tog path-aspect ${initialMode === "aspect" ? "active" : ""}" data-path-mode="aspect" title="${escapeAttr(aspectPick.aspect_name)}">ASPECT</button>
        </div>
        <div class="path-aspect-name muted" data-path-aspect-name ${initialMode === "aspect" ? "" : "hidden"}>${escapeHtml(aspectPick.aspect_name)}</div>`
      : hasAspect
        ? `<span class="pill path-aspect">ASPECT</span><span class="muted path-aspect-name">${escapeHtml(aspectPick.aspect_name)}</span>`
        : `<span class="pill path-base">BASE</span>`;

  const roleBadge = isNative
    ? `<span class="pill hot">Native</span>`
    : `<span class="pill">Off-role</span>`;

  const godMeta = findGodByName(godName);
  const pantheon = godMeta?.pantheon || "";
  const mono = godInitials(godName);
  // On the all-roles screen, lead with the role name so each build is labeled clearly
  const titleHtml = showRoleLabel
    ? `<span class="bes-name bes-role-title">${escapeHtml(role)}</span>
          <span class="bes-god-sub muted">${escapeHtml(godName)}</span>`
    : `<span class="bes-name">${escapeHtml(godName)}</span>`;
  return `
    <details class="card build-card god-build-card simple-build build-expand ${roleClass(role)}${
      opts.open ? " deep-link-focus" : ""
    }${isNative ? " is-native-role" : " is-flex-role"}${
      initialMode === "aspect" ? " is-aspect" : ""
    }${showRoleLabel ? " has-role-label" : ""}" data-god="${escapeAttr(godName)}" data-role="${escapeAttr(role)}" data-pantheon="${escapeAttr(pantheon)}" data-current-path="${initialMode}" ${opts.open ? "open" : ""}>
      <span class="hud-br tl" aria-hidden="true"></span><span class="hud-br tr" aria-hidden="true"></span>
      <span class="hud-br bl" aria-hidden="true"></span><span class="hud-br br" aria-hidden="true"></span>
      <summary class="build-expand-summary">
        <span class="bes-main">
          ${artFrame({
            candidates: godIconCandidates(godName, 64),
            fallback: mono,
            className: "bes-mono bes-art",
            alt: godName,
            title: pantheon || godName,
          })}
          ${titleHtml}
          ${roleBadge}
          <span class="pill ${initialMode === "aspect" ? "path-aspect" : "path-base"}" data-path-summary-pill>${initialMode === "aspect" ? "ASPECT" : "BASE"}</span>
          <span class="tier-pill tier-${gb.tier || ""}">${escapeHtml(gb.tier || "?")}</span>
        </span>
        <span class="bes-sub muted" data-path-summary-sub>
          Start <strong>${escapeHtml(activePanel?.starterName || "—")}</strong>
          ${activePanel?.preview ? ` · ${escapeHtml(activePanel.preview)}${(gb.items || gb.full_path || []).length > 3 ? "…" : ""}` : ""}
          ${
            (initialMode === "aspect" ? aspectPick?.build : baseGb || gb)?.skill_priority
              ? ` · Skills <strong>${escapeHtml(
                  ((initialMode === "aspect" ? aspectPick?.build : baseGb || gb).skill_priority || "").replace(
                    /^4\s*>\s*/,
                    ""
                  )
                )}</strong>`
              : ""
          }
        </span>
        <span class="bes-cta"><span class="bes-cta-closed">Show buy order ▾</span><span class="bes-cta-open">Hide buy order ▴</span></span>
      </summary>
      <div class="build-expand-body">
        <div class="path-switch-row">${pathToggle}</div>
        <div class="path-panel" data-path-panel="base" ${initialMode === "base" ? "" : "hidden"}>
          ${basePanel?.html || `<p class="muted">No base-kit path for ${escapeHtml(role)}.</p>`}
        </div>
        <div class="path-panel" data-path-panel="aspect" ${initialMode === "aspect" ? "" : "hidden"}>
          ${aspectPanel?.html || `<p class="muted">No aspect path for ${escapeHtml(role)}.</p>`}
        </div>
      </div>
    </details>`;
}

function chip(it, n) {
  if (!it) return "";
  const active = it.is_active;
  const pen = it.pen ? ` pen ${it.pen}` : "";
  return `<span class="item-chip ${active ? "active" : ""} ${it.slot === "pen" ? "pen" : ""}" title="${escapeAttr(
    it.effect || ""
  )}">
    <span class="n">${n}${active ? "A" : ""}</span>${escapeHtml(it.name)}
    <span class="muted"> ${it.cost != null ? it.cost + "g" : ""}${pen}</span>
  </span>`;
}

function buyRow(it, n, opts = {}) {
  if (!it) return "";
  const kind = slotKind(it);
  const simple = !!opts.simple;
  const tags = [];
  if (!simple) {
    if (it.slot) tags.push({ t: it.slot, metal: kind });
    if (it.is_active) tags.push({ t: "active", metal: "active" });
    if (it.pen) tags.push({ t: `pen ${it.pen}`, metal: "pen" });
    if (it.damp) tags.push({ t: `damp ${it.damp}`, metal: "mitigate" });
    if (it.plat) tags.push({ t: `plat ${it.plat}`, metal: "mitigate" });
    if (it.ten) tags.push({ t: `ten ${it.ten}`, metal: "mitigate" });
  }
  if (it.troll) tags.push({ t: "troll", metal: "troll" });
  if (it.signature) tags.push({ t: "THE BIT", metal: "signature" });
  if (it.counter || it.is_diff) tags.push({ t: "counter", metal: "counter" });
  if (it.is_active && simple) tags.push({ t: "active", metal: "active" });
  const slotClass = `is-${kind}${it.is_diff ? " is-diff" : ""}${it.signature ? " is-signature" : ""}`;
  const why = it.why
    ? `<details class="item-why-details"><summary>Why?</summary><div class="item-why">${escapeHtml(
        it.why
      )}</div></details>`
    : "";
  return `<li class="buy-row ${slotClass}" title="${escapeAttr(it.why || it.effect || "")}">
    <span class="buy-n">${n}</span>
    ${artFrame({
      candidates: itemIconCandidates(it.name, 64),
      fallback: itemInitials(it.name),
      className: "buy-art",
      alt: it.name || "",
      title: it.name || "",
    })}
    <div class="buy-main">
      <span class="buy-name">${escapeHtml(it.name)}</span>
      ${why}
    </div>
    <span class="buy-tags">${tags
      .map((x) => `<span class="tag metal-${escapeAttr(x.metal)}">${escapeHtml(x.t)}</span>`)
      .join("")}</span>
    <span class="buy-cost">${it.cost != null ? it.cost + "g" : ""}</span>
  </li>`;
}

/* -------------------- Items -------------------- */
function setupItems() {
  const search = $("#item-search");
  const tier = $("#item-tier");
  const sortSel = $("#item-sort");
  const render = () => {
    const q = (search.value || "").toLowerCase().trim();
    const t = tier.value;
    const sort = (sortSel && sortSel.value) || "name";
    let list = [...(state.items || [])];
    if (t !== "All") {
      list = list.filter(
        (it) =>
          String(it.tier || "") === t ||
          (t === "Starter" && (it.categories || "").includes("Starter"))
      );
    }
    if (q) list = list.filter((it) => it.name.toLowerCase().includes(q));
    list.sort((a, b) => {
      if (sort === "hot") return (b.recent_5_score || 0) - (a.recent_5_score || 0);
      if (sort === "cold") return (a.recent_5_score || 0) - (b.recent_5_score || 0);
      if (sort === "ladder")
        return (a.ladder_rank ?? 999) - (b.ladder_rank ?? 999);
      if (sort === "cost")
        return (a.total_cost ?? a.cost ?? 0) - (b.total_cost ?? b.cost ?? 0);
      return a.name.localeCompare(b.name);
    });
    const tbody = $("#item-body");
    tbody.innerHTML = list
      .slice(0, 400)
      .map((it) => {
        const cost = it.total_cost ?? it.cost ?? "";
        const r5 = it.recent_5_score;
        const r5s = r5 == null || r5 === "" ? "—" : (r5 >= 0 ? "+" : "") + fmt(r5, 1);
        const meta = it.ladder_tier
          ? `${it.ladder_tier}${it.ladder_rank != null ? " #" + it.ladder_rank : ""}`
          : it.trajectory || "—";
        return `<tr data-name="${escapeAttr(it.name)}">
          <td>${escapeHtml(it.name)}</td>
          <td>${escapeHtml(String(it.tier || ""))}</td>
          <td class="tier-${it.ladder_tier || ""}">${escapeHtml(String(meta))}</td>
          <td>${escapeHtml(r5s)}</td>
          <td>${cost}</td>
        </tr>`;
      })
      .join("");
    tbody.querySelectorAll("tr").forEach((tr) => {
      tr.addEventListener("click", () => {
        tbody.querySelectorAll("tr").forEach((x) => x.classList.remove("selected"));
        tr.classList.add("selected");
        const it = list.find((x) => x.name === tr.dataset.name);
        showItemDetail(it);
      });
    });
  };
  search.addEventListener("input", render);
  tier.addEventListener("change", render);
  if (sortSel) sortSel.addEventListener("change", render);
  render();
}

function lookupSimpleGuide(itemName) {
  const by = state.meta_lab?.flex_item_guide?.by_name || {};
  if (!itemName) return null;
  return (
    by[itemName] ||
    by[String(itemName).replace(/['']/g, "'")] ||
    by[String(itemName).toLowerCase()] ||
    null
  );
}

function simpleGuideCardHtml(g, { compact = false } = {}) {
  if (!g) return "";
  const tags = (g.tags || [])
    .map((t) => `<span class="tag">${escapeHtml(t)}</span>`)
    .join("");
  const patch = g.patch
    ? `<span class="tag hot">${escapeHtml(g.patch)}</span>`
    : "";
  return `<div class="simple-guide-card${g.featured ? " is-featured" : ""}">
    <div class="sg-head">
      <strong>${compact ? "Simple English" : escapeHtml(g.name)}</strong>
      <span class="sg-tags">${patch}${tags}</span>
    </div>
    <p class="sg-simple"><strong>What it does:</strong> ${escapeHtml(g.simple)}</p>
    ${g.how ? `<p class="sg-how muted"><strong>How:</strong> ${escapeHtml(g.how)}</p>` : ""}
    <p class="sg-when"><strong>Buy when:</strong> ${escapeHtml(g.when)}</p>
    <p class="sg-not"><strong>Skip when:</strong> ${escapeHtml(g.when_not)}</p>
    ${g.buy_as ? `<p class="sg-buy muted"><strong>Slot tip:</strong> ${escapeHtml(g.buy_as)}</p>` : ""}
  </div>`;
}

function showItemDetail(it) {
  const box = $("#item-patch-box");
  const guideEl = $("#item-simple-guide");
  if (!it) {
    if (box) box.textContent = "Select an item.";
    if (guideEl) {
      guideEl.hidden = true;
      guideEl.innerHTML = "";
    }
    $("#item-detail").textContent = "";
    return;
  }
  const guide = lookupSimpleGuide(it.name);
  if (guideEl) {
    if (guide) {
      guideEl.hidden = false;
      guideEl.innerHTML = simpleGuideCardHtml(guide, { compact: true });
    } else {
      guideEl.hidden = true;
      guideEl.innerHTML = "";
    }
  }
  const axes = it.patch_axes || {};
  const axEntries = Object.entries(axes).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const hints = [];
  if ((it.recent_5_score || 0) >= 0.8) hints.push("recently buffed — strong meta pick");
  if ((it.recent_5_score || 0) <= -0.8) hints.push("recently nerfed — flexible swap");
  if (Number(axes.pen || 0) > 0.2) hints.push("pen axis up");
  if (Number(axes.survivability || 0) > 0.2) hints.push("survivability axis up");
  if (Number(axes.damage || 0) > 0.2) hints.push("damage axis up");
  if (box) {
    box.innerHTML = `
      <div class="build-meta" style="margin-bottom:8px">
        <span class="pill ice">${escapeHtml(it.trajectory || "stable")}</span>
        ${it.ladder_tier ? `<span class="pill hot">ladder ${escapeHtml(it.ladder_tier)} #${it.ladder_rank ?? "—"}</span>` : ""}
        <span class="pill">r5 ${it.recent_5_score != null ? ((it.recent_5_score >= 0 ? "+" : "") + fmt(it.recent_5_score, 2)) : "—"}</span>
        <span class="pill">net ${it.net_weighted_score != null ? ((it.net_weighted_score >= 0 ? "+" : "") + fmt(it.net_weighted_score, 2)) : "—"}</span>
      </div>
      <div class="kit-tags">
        ${
          axEntries.length
            ? axEntries
                .slice(0, 8)
                .map(([k, v]) => {
                  const n = Number(v);
                  const cls = n > 0.15 ? "axis-up" : n < -0.15 ? "axis-down" : "";
                  return `<span class="tag ${cls}">${escapeHtml(k)} ${n >= 0 ? "+" : ""}${fmt(n, 1)}</span>`;
                })
                .join("")
            : `<span class="muted">No patch axes (unmentioned).</span>`
        }
      </div>
      ${
        hints.length
          ? `<p class="why" style="margin-top:8px"><strong>Intel:</strong> ${escapeHtml(hints.join("; "))}.</p>`
          : ""
      }`;
  }
  $("#item-detail").textContent = [
    it.name,
    "=".repeat(Math.min(it.name.length, 40)),
    `Shop tier: ${it.tier || "—"}  Type: ${it.item_type || "—"}`,
    `Cost: ${it.total_cost ?? it.cost ?? "—"}`,
    `Buff/Nerf events: ${it.buff_events ?? "—"} / ${it.nerf_events ?? "—"}`,
    it.ladder_rationale ? `Ladder: ${it.ladder_rationale}` : "",
    "",
    "Stats:",
    it.stats_text || "—",
    "",
    "Passive:",
    it.passive || "—",
    "",
    "Active:",
    it.active || "—",
  ]
    .filter((x) => x !== "")
    .join("\n");
}

/* -------------------- Flex chips (situational swaps) -------------------- */
function flexChipsHtml(chips, opts = {}) {
  const list = chips || [];
  if (!list.length) return "";
  const compact = !!opts.compact;
  const rows = list
    .map((c) => {
      const ok = !!c.in_path;
      const items = ok
        ? (c.path_items || []).join(", ")
        : (c.suggest || []).join(" / ");
      const cls = ok ? "flex-chip is-covered" : "flex-chip is-gap";
      const mark = ok ? "✓" : "→";
      const tip = `${c.label}: ${c.why || ""}${items ? ` · ${items}` : ""}`;
      return `<span class="${cls}" title="${escapeAttr(tip)}">
        <span class="fc-mark">${mark}</span>
        <span class="fc-label">${escapeHtml(c.short || c.label)}</span>
        ${
          compact
            ? ""
            : `<span class="fc-items muted">${escapeHtml(items || "—")}</span>`
        }
      </span>`;
    })
    .join("");
  return `<div class="flex-chips" aria-label="Situational flex">
    <span class="flex-chips-title muted">Flex</span>
    ${rows}
  </div>`;
}

function resolveFlexChips(gb, role) {
  if (gb?.flex_chips?.length) return gb.flex_chips;
  // Fall back: catalog only (no in_path detection)
  const cat = state.meta_lab?.flex_catalog?.roles?.[role] || [];
  return cat.map((c) => ({
    ...c,
    in_path: false,
    suggest: c.items || [],
    path_items: [],
  }));
}

/* -------------------- Meta lab -------------------- */
function setupMetaLab() {
  const lab = state.meta_lab;
  const disc = $("#meta-lab-disclaimer");
  setupMetaPatchHighlights();
  if (!lab || lab.error) {
    if (disc) {
      disc.textContent = lab?.error
        ? `Meta lab unavailable: ${lab.error}`
        : "Meta lab data missing — re-export the site (python -m smite2db.export_web).";
    }
    return;
  }
  if (disc) disc.textContent = lab.disclaimer || disc.textContent;

  const themes = $("#meta-lab-themes");
  if (themes) {
    const list = lab.weekly_themes || [];
    themes.innerHTML = list.length
      ? `<ul class="meta-theme-list">${list
          .map((t) => `<li>${escapeHtml(t)}</li>`)
          .join("")}</ul>`
      : "";
  }

  const fillTraj = (sel, rows) => {
    const el = $(sel);
    if (!el) return;
    el.innerHTML = (rows || []).length
      ? rows
          .map((r) => {
            const sc = Number(r.recent_5_score || 0);
            const cls = sc > 0 ? "axis-up" : sc < 0 ? "axis-down" : "";
            return `<li><span class="tag ${cls}">${sc >= 0 ? "+" : ""}${fmt(
              sc,
              2
            )}</span> ${escapeHtml(r.entity_name)} <span class="muted">${escapeHtml(
              r.trajectory || ""
            )}</span></li>`;
          })
          .join("")
      : `<li class="muted">—</li>`;
  };
  const g = lab.trajectories?.gods || {};
  const it = lab.trajectories?.items || {};
  fillTraj("#meta-gods-rising", g.rising);
  fillTraj("#meta-gods-falling", g.falling);
  fillTraj("#meta-items-rising", it.rising);
  fillTraj("#meta-items-falling", it.falling);

  const axesEl = $("#meta-axes");
  if (axesEl) {
    const axes = lab.trajectories?.patch_axes_avg_r5 || {};
    const entries = Object.entries(axes).slice(0, 8);
    axesEl.innerHTML = entries.length
      ? `<strong>Patch axes (avg r5):</strong> ${entries
          .map(([k, v]) => {
            const n = Number(v);
            const cls = n > 0.05 ? "axis-up" : n < -0.05 ? "axis-down" : "";
            return `<span class="tag ${cls}">${escapeHtml(k)} ${n >= 0 ? "+" : ""}${fmt(
              n,
              2
            )}</span>`;
          })
          .join(" ")}`
      : "";
  }

  // Role staples
  const roles = Object.keys(lab.role_staples || {});
  const pills = $("#meta-staple-roles");
  const box = $("#meta-staples");
  let active = roles[0] || "Support";
  const renderStaples = () => {
    const data = lab.role_staples?.[active] || {};
    const rows = data.staples || [];
    if (box) {
      box.innerHTML = rows.length
        ? `<table class="meta-table"><thead><tr><th>Item</th><th>Paths</th><th>%</th></tr></thead><tbody>${rows
            .map(
              (s) =>
                `<tr><td>${escapeHtml(s.name)}</td><td>${s.paths}</td><td>${s.pct}%</td></tr>`
            )
            .join("")}</tbody></table>
          <p class="muted">${data.path_count || 0} recommended paths in ${escapeHtml(active)}</p>`
        : `<p class="muted">No staple data.</p>`;
    }
  };
  if (pills) {
    pills.innerHTML = roles
      .map(
        (r) =>
          `<button type="button" class="role-pill ${r === active ? "active" : ""}" data-meta-role="${escapeAttr(
            r
          )}">${escapeHtml(r)}</button>`
      )
      .join("");
    pills.querySelectorAll("[data-meta-role]").forEach((btn) => {
      btn.addEventListener("click", () => {
        active = btn.getAttribute("data-meta-role");
        pills.querySelectorAll(".role-pill").forEach((b) =>
          b.classList.toggle("active", b.getAttribute("data-meta-role") === active)
        );
        renderStaples();
      });
    });
  }
  renderStaples();

  // Coverage
  const covEl = $("#meta-coverage");
  if (covEl) {
    const cov = lab.answer_coverage || {};
    covEl.innerHTML = Object.entries(cov)
      .map(([role, data]) => {
        const answers = data.answers || {};
        const bars = Object.entries(answers)
          .map(([key, a]) => {
            const pct = Number(a.pct || 0);
            const cls = pct >= 50 ? "ok" : pct >= 25 ? "mid" : "low";
            return `<div class="cov-row">
              <span class="cov-label">${escapeHtml(a.label || key)}</span>
              <span class="cov-bar"><span class="cov-fill cov-${cls}" style="width:${pct}%"></span></span>
              <span class="cov-pct">${pct}%</span>
            </div>`;
          })
          .join("");
        return `<div class="cov-role card"><h4>${escapeHtml(role)}</h4>${bars}</div>`;
      })
      .join("");
  }

  // Tank shred
  const shEl = $("#meta-shred");
  if (shEl) {
    const sh = lab.tank_shred || {};
    shEl.innerHTML = Object.entries(sh)
      .map(([role, data]) => {
        const leaders = (data.leaders || [])
          .slice(0, 5)
          .map(
            (s) =>
              `<li>${escapeHtml(s.god)} <span class="muted">${s.score}/${s.max}</span></li>`
          )
          .join("");
        return `<div class="shred-role">
          <strong>${escapeHtml(role)}</strong>
          <span class="muted"> — ${data.complete_paths || 0}/${data.total || 0} complete (${
            data.pct_complete || 0
          }%)</span>
          <ul class="momentum-list">${leaders || "<li class='muted'>—</li>"}</ul>
        </div>`;
      })
      .join("");
  }

  // Flex catalog
  const flexEl = $("#meta-flex-catalog");
  if (flexEl) {
    const rolesFlex = lab.flex_catalog?.roles || {};
    flexEl.innerHTML = Object.entries(rolesFlex)
      .map(([role, chips]) => {
        const chipsHtml = (chips || [])
          .map(
            (c) =>
              `<div class="flex-cat-chip">
                <strong>${escapeHtml(c.label)}</strong>
                <span class="muted">${escapeHtml((c.items || []).join(", "))}</span>
                <p class="muted">${escapeHtml(c.why || "")}</p>
              </div>`
          )
          .join("");
        return `<div class="flex-cat-role"><h4>${escapeHtml(role)}</h4><div class="flex-cat-grid">${chipsHtml}</div></div>`;
      })
      .join("");
  }

  // Items explained — simple English guide (featured OB48 block + full list)
  const guideRoot = lab.flex_item_guide || {};
  const guideItems = guideRoot.items || [];
  const featuredItems = guideRoot.featured || guideItems.filter((g) => g.featured);
  const tagSel = $("#meta-guide-tag");
  const searchIn = $("#meta-guide-search");
  const guideBox = $("#meta-item-guide");
  const featuredBox = $("#meta-guide-featured");
  const guideDisc = $("#meta-guide-disclaimer");
  if (guideDisc && guideRoot.disclaimer) guideDisc.textContent = guideRoot.disclaimer;
  if (featuredBox) {
    if (featuredItems.length) {
      featuredBox.hidden = false;
      featuredBox.innerHTML = `
        <h4>${escapeHtml(guideRoot.featured_title || "New / remade this patch")}</h4>
        <div class="meta-guide-featured-grid">
          ${featuredItems.map((g) => simpleGuideCardHtml(g)).join("")}
        </div>`;
    } else {
      featuredBox.hidden = true;
      featuredBox.innerHTML = "";
    }
  }
  if (tagSel && guideRoot.tag_labels) {
    const opts = ['<option value="">All types</option>'].concat(
      (guideRoot.tags || []).map((t) => {
        const lab = guideRoot.tag_labels[t] || t;
        return `<option value="${escapeAttr(t)}">${escapeHtml(lab)}</option>`;
      })
    );
    tagSel.innerHTML = opts.join("");
  }
  const renderGuide = () => {
    if (!guideBox) return;
    const q = (searchIn?.value || "").toLowerCase().trim();
    const tag = tagSel?.value || "";
    let list = [...guideItems];
    if (tag) list = list.filter((it) => (it.tags || []).includes(tag));
    if (q) {
      list = list.filter(
        (it) =>
          (it.name || "").toLowerCase().includes(q) ||
          (it.simple || "").toLowerCase().includes(q) ||
          (it.when || "").toLowerCase().includes(q)
      );
      if (featuredBox) featuredBox.hidden = true;
    } else if (featuredBox && featuredItems.length) {
      featuredBox.hidden = false;
    }
    guideBox.innerHTML = list.length
      ? list.map((g) => simpleGuideCardHtml(g)).join("")
      : `<p class="muted">No items match.</p>`;
  };
  searchIn?.addEventListener("input", renderGuide);
  tagSel?.addEventListener("change", renderGuide);
  renderGuide();
}

/* -------------------- About momentum lists -------------------- */
function setupAboutMomentum() {
  const fill = (sel, rows, nameKey, scoreKey) => {
    const el = $(sel);
    if (!el) return;
    el.innerHTML = rows.length
      ? rows
          .map((r) => {
            const sc = Number(r[scoreKey] || 0);
            const cls = sc > 0 ? "axis-up" : sc < 0 ? "axis-down" : "";
            return `<li><span class="tag ${cls}">${sc >= 0 ? "+" : ""}${fmt(sc, 1)}</span> ${escapeHtml(
              r[nameKey]
            )} <span class="muted">${escapeHtml(r.trajectory || "")}</span></li>`;
          })
          .join("")
      : `<li class="muted">—</li>`;
  };
  const gods = [...(state.gods || [])].filter((g) => g.recent_5_score != null);
  const items = [...(state.items || [])].filter((i) => i.recent_5_score != null);
  const gHot = [...gods].sort((a, b) => (b.recent_5_score || 0) - (a.recent_5_score || 0)).slice(0, 6);
  const gCold = [...gods].sort((a, b) => (a.recent_5_score || 0) - (b.recent_5_score || 0)).slice(0, 6);
  const iHot = [...items].sort((a, b) => (b.recent_5_score || 0) - (a.recent_5_score || 0)).slice(0, 6);
  const iCold = [...items].sort((a, b) => (a.recent_5_score || 0) - (b.recent_5_score || 0)).slice(0, 6);
  fill("#about-gods-hot", gHot, "name", "recent_5_score");
  fill("#about-gods-cold", gCold, "name", "recent_5_score");
  fill("#about-items-hot", iHot, "name", "recent_5_score");
  fill("#about-items-cold", iCold, "name", "recent_5_score");
}

/* -------------------- utils -------------------- */
function pill(text) {
  return `<span class="pill">${escapeHtml(text)}</span>`;
}
function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, "&#39;");
}
function safeJson(s) {
  if (!s) return null;
  if (typeof s !== "string") return s;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/* -------------------- Counter builds -------------------- */
const counterState = { enemies: [], allies: [], slotMode: "enemy", _ta: [], _taIdx: 0 };

/** Short aliases for draft typing (2–4 key presses). */
const GOD_ALIASES = {
  morr: "The Morrigan",
  morri: "The Morrigan",
  morrigan: "The Morrigan",
  cu: "Cu Chulainn",
  cuch: "Cu Chulainn",
  cuchu: "Cu Chulainn",
  swk: "Sun Wukong",
  wukong: "Sun Wukong",
  nuwa: "Nu Wa",
  "nu wa": "Nu Wa",
  nezha: "Ne Zha",
  "ne zha": "Ne Zha",
  houyi: "Hou Yi",
  "hou yi": "Hou Yi",
  mulan: "Hua Mulan",
  hua: "Hua Mulan",
  baron: "Baron Samedi",
  sami: "Baron Samedi",
  jing: "Jing Wei",
  xing: "Xing Tian",
  morgan: "Morgan Le Fay",
  lefay: "Morgan Le Fay",
  "le fay": "Morgan Le Fay",
  ahpuch: "Ah Puch",
  puch: "Ah Puch",
  guanyu: "Guan Yu",
  "guan yu": "Guan Yu",
  daji: "Da Ji",
  bari: "Princess Bari",
  hun: "Hun Batz",
  batz: "Hun Batz",
  ymir: "Ymir",
  sus: "Susano",
  susano: "Susano",
  agni: "Agni",
  zeus: "Zeus",
  ra: "Ra",
  sol: "Sol",
  fen: "Fenrir",
  fenrir: "Fenrir",
  thor: "Thor",
  odin: "Odin",
  geb: "Geb",
  sobek: "Sobek",
  khep: "Khepri",
  khepri: "Khepri",
  bacch: "Bacchus",
  bacchus: "Bacchus",
  athena: "Athena",
  ganesh: "Ganesha",
  ganesha: "Ganesha",
  yemoja: "Yemoja",
  charon: "Charon",
  art: "Artemis",
  artemis: "Artemis",
  ama: "Amaterasu",
  amaterasu: "Amaterasu",
  bell: "Bellona",
  bellona: "Bellona",
  chaac: "Chaac",
  herc: "Hercules",
  hercules: "Hercules",
  tyr: "Tyr",
  surt: "Surtr",
  surtr: "Surtr",
  cama: "Camazotz",
  pepe: "Pele",
  pele: "Pele",
  set: "Set",
  than: "Thanatos",
  thanatos: "Thanatos",
  kali: "Kali",
  bast: "Bastet",
  bastet: "Bastet",
  rat: "Ratatoskr",
  rata: "Ratatoskr",
  scylla: "Scylla",
  hades: "Hades",
  pose: "Poseidon",
  poseidon: "Poseidon",
  vulcan: "Vulcan",
  janus: "Janus",
  disc: "Discordia",
  discordia: "Discordia",
  aphro: "Aphrodite",
  aphrodite: "Aphrodite",
  hel: "Hel",
  change: "Chang'e",
  "chang'e": "Chang'e",
  changee: "Chang'e",
  thr: "Thoth",
  thoth: "Thoth",
  anubis: "Anubis",
  kuk: "Kukulkan",
  kuku: "Kukulkan",
  isis: "Isis",
  raijin: "Raijin",
  zhong: "Zhong Kui",
  "zhong kui": "Zhong Kui",
  baba: "Baba Yaga",
  yaga: "Baba Yaga",
  baron: "Baron Samedi",
  danza: "Danzaburou",
  danzaburou: "Danzaburou",
  ix: "Ix Chel",
  ixchel: "Ix Chel",
  "ix chel": "Ix Chel",
  alad: "Aladdin",
  aladdin: "Aladdin",
  bakasura: "Bakasura",
  baka: "Bakasura",
  arachne: "Arachne",
  serq: "Serqet",
  serqet: "Serqet",
  nem: "Nemesis",
  nemesis: "Nemesis",
  clio: "Cliodhna",
  cliodhna: "Cliodhna",
  loke: "Loki",
  loki: "Loki",
  merc: "Mercury",
  mercury: "Mercury",
  awilix: "Awilix",
  tsuku: "Tsukuyomi",
  tsukuyomi: "Tsukuyomi",
  gil: "Gilgamesh",
  gilgamesh: "Gilgamesh",
  mulan: "Hua Mulan",
  kinga: "King Arthur",
  arthur: "King Arthur",
  "king arthur": "King Arthur",
  cthu: "Cthulhu",
  cthulhu: "Cthulhu",
  atlas: "Atlas",
  jorm: "Jormungandr",
  jormungandr: "Jormungandr",
  cabra: "Cabrakan",
  cabrakan: "Cabrakan",
  terra: "Terra",
  syl: "Sylvanus",
  sylvanus: "Sylvanus",
  kumba: "Kumbhakarna",
  kumbha: "Kumbhakarna",
  ares: "Ares",
  faf: "Fafnir",
  fafnir: "Fafnir",
  cerb: "Cerberus",
  cerberus: "Cerberus",
  cern: "Cernunnos",
  cernunnos: "Cernunnos",
  chiron: "Chiron",
  hach: "Hachiman",
  hachiman: "Hachiman",
  rama: "Rama",
  ullr: "Ullr",
  skadi: "Skadi",
  medusa: "Medusa",
  neith: "Neith",
  ishi: "Izanami",
  izanami: "Izanami",
  chery: "Chernobog",
  chernobog: "Chernobog",
  heim: "Heimdallr",
  heimdallr: "Heimdallr",
  marti: "Martichoras",
  martichoras: "Martichoras",
  bari: "Princess Bari",
  princess: "Princess Bari",
};

function findGodByName(q) {
  const s = (q || "").trim().toLowerCase();
  if (!s) return null;
  const gods = state.gods || [];
  const alias = GOD_ALIASES[s];
  if (alias) {
    const g = gods.find((x) => (x.name || "").toLowerCase() === alias.toLowerCase());
    if (g) return g;
  }
  const exact = gods.find((g) => (g.name || "").toLowerCase() === s);
  if (exact) return exact;
  // Prefer prefix match so short queries ("ra", "nu") don't hit random substrings
  const pref = gods.find((g) => (g.name || "").toLowerCase().startsWith(s));
  if (pref) return pref;
  // Word-start: "le fay" / "muzen"
  const word = gods.find((g) =>
    (g.name || "")
      .toLowerCase()
      .split(/[\s']+/)
      .some((w) => w.startsWith(s))
  );
  if (word) return word;
  if (s.length >= 3) {
    return gods.find((g) => (g.name || "").toLowerCase().includes(s)) || null;
  }
  return null;
}

/** Typeahead matches for draft add-field (max 8). */
function matchGodsTypeahead(q, { limit = 8, exclude = [] } = {}) {
  const s = (q || "").trim().toLowerCase();
  if (s.length < 1) return [];
  const ex = new Set((exclude || []).map((n) => String(n).toLowerCase()));
  const gods = state.gods || [];
  const scored = [];
  const aliasHit = GOD_ALIASES[s];
  if (aliasHit && !ex.has(aliasHit.toLowerCase())) {
    const g = gods.find((x) => x.name === aliasHit);
    if (g) scored.push({ g, score: 0 });
  }
  for (const g of gods) {
    const n = (g.name || "").toLowerCase();
    if (!n || ex.has(n)) continue;
    let score = 99;
    if (n === s) score = 1;
    else if (n.startsWith(s)) score = 2;
    else if (n.split(/[\s']+/).some((w) => w.startsWith(s))) score = 3;
    else if (s.length >= 2 && n.includes(s)) score = 4;
    else continue;
    if (!scored.some((x) => x.g.name === g.name)) scored.push({ g, score });
  }
  scored.sort((a, b) => a.score - b.score || a.g.name.localeCompare(b.g.name));
  return scored.slice(0, limit).map((x) => x.g);
}

/** Longest-first god name list for space-separated lobby paste. */
let _godNamesLongFirst = null;
function godNamesLongFirst() {
  if (_godNamesLongFirst && _godNamesLongFirst.length === (state.gods || []).length) {
    return _godNamesLongFirst;
  }
  _godNamesLongFirst = [...(state.gods || [])]
    .map((g) => g.name)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length || a.localeCompare(b));
  return _godNamesLongFirst;
}

/**
 * Pull up to maxN god names from free text (handles multi-word gods + space lists).
 * Greedy longest-match left-to-right after normalizing separators.
 */
function extractGodsFromText(raw, { maxN = 5, skipName = null } = {}) {
  let text = String(raw || "")
    .replace(/[|/\\;]+/g, " ")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return { names: [], unknown: [], rest: "" };

  const names = [];
  const unknown = [];
  const skip = (skipName || "").toLowerCase();
  const catalog = godNamesLongFirst();
  let rest = text;
  let guard = 0;

  while (rest && names.length < maxN && guard++ < 40) {
    rest = rest.replace(/^\s+/, "");
    if (!rest) break;

    // Drop leading role words / filler
    const dropLead = rest.match(
      /^(?:vs\.?|versus|enemies?|allies?|with|and|team|role|me|you|i)\b\s*/i
    );
    if (dropLead) {
      rest = rest.slice(dropLead[0].length);
      continue;
    }
    const roleLead = rest.match(/^(?:support|solo|jungle|mid|carry)\b\s*/i);
    if (roleLead) {
      rest = rest.slice(roleLead[0].length);
      continue;
    }

    let hit = null;
    const low = rest.toLowerCase();
    for (const name of catalog) {
      const nl = name.toLowerCase();
      if (!low.startsWith(nl)) continue;
      const after = rest.slice(name.length);
      // boundary: end or non-letter
      if (after === "" || !/^[a-z]/i.test(after)) {
        hit = name;
        break;
      }
    }
    if (hit) {
      if (hit.toLowerCase() !== skip && !names.includes(hit)) names.push(hit);
      rest = rest.slice(hit.length).replace(/^[\s,]+/, "");
      continue;
    }

    // Unknown token — skip one word so multi-god paste keeps scanning
    const bad = rest.match(/^[^\s,]+/);
    if (bad) {
      unknown.push(bad[0]);
      rest = rest.slice(bad[0].length).replace(/^[\s,]+/, "");
    } else {
      break;
    }
  }
  return { names, unknown, rest };
}

function analyzeEnemyTeamJS(enemyGods) {
  let magical = 0;
  let physical = 0;
  const healers = [];
  const ccGods = [];
  const critGods = [];
  const divers = [];
  const mageNames = [];
  const physNames = [];

  for (const g of enemyGods) {
    const dtype = (g.primary_damage_type || "").toLowerCase();
    const tags = new Set(g.kit_tags || []);
    const scale = (g.primary_scaling || "").toLowerCase();
    const isMage = dtype === "magical" || scale === "intelligence";
    const isPhys = !isMage && (dtype === "physical" || scale === "strength");
    if (isMage) {
      magical += 1;
      mageNames.push(g.name);
    } else if (isPhys) {
      physical += 1;
      physNames.push(g.name);
    } else {
      magical += 0.5;
      physical += 0.5;
    }
    if (tags.has("heal") || tags.has("heavy_heal") || tags.has("self_sustain")) {
      healers.push(g.name);
    }
    if (tags.has("hard_cc") || tags.has("high_cc")) {
      ccGods.push(g.name);
    }
    const aa = Number(g.aa_score || 0);
    if (isPhys && (tags.has("aa") || tags.has("as_steroid") || tags.has("sustained") || aa >= 0.5)) {
      critGods.push(g.name);
    }
    if (
      isPhys &&
      (tags.has("gap_close") || tags.has("mobile") || tags.has("execute") || tags.has("heavy_shield"))
    ) {
      divers.push(g.name);
    }
  }

  const reasons = [];
  const need_mprot = magical >= 2 || magical > physical;
  const need_pprot = physical >= 2 || (physical >= 1 && magical <= 1);
  const need_anti_crit = critGods.length >= 1;
  const need_antiheal = healers.length >= 1;
  const need_magi = ccGods.length >= 2 || (ccGods.length >= 1 && magical >= 2);
  const need_anti_as = need_anti_crit;
  const need_dive_shell = divers.length >= 1 && physical >= 2;

  if (magical >= 3) reasons.push(`Heavy magic (${Math.floor(magical)}): Genji / Oni / mprot`);
  else if (magical >= 2) reasons.push(`Magic pressure (${Math.floor(magical)}): magical defense`);
  if (physical >= 2) reasons.push(`Physical front (${Math.floor(physical)}): Breastplate / Spectral`);
  if (need_dive_shell) {
    reasons.push(`Dive (${divers.join(", ")}): shell first before antiheal greed`);
  }
  if (critGods.length) reasons.push(`Crit/AA (${critGods.join(", ")}): Spectral`);
  if (healers.length) reasons.push(`Healing (${healers.join(", ")}): Contagion / Divine`);
  if (ccGods.length) reasons.push(`CC (${ccGods.join(", ")}): Magi's / Beads`);
  if (!reasons.length) reasons.push("Balanced lobby — light defense flex on kit path");

  return {
    magical_count: magical,
    physical_count: physical,
    healers,
    cc_gods: ccGods,
    crit_gods: critGods,
    divers,
    mage_names: mageNames,
    phys_names: physNames,
    need_mprot,
    need_pprot,
    need_anti_crit,
    need_antiheal,
    need_magi,
    need_anti_as,
    need_dive_shell,
    reasons,
    summary: reasons.slice(0, 4).join(" · "),
  };
}

function itemStat(it, key) {
  const st = it.stats || it.stats_parsed || {};
  if (st[key] != null) return Number(st[key]) || 0;
  // stats_text + passive — wiki style "Str: 45" / Adaptive Stat: +X Strength or +Y Intelligence
  const t = String(it.stats_text || "");
  const blob = `${t}\n${it.passive || ""}\n${it.active || ""}`;
  const map = {
    mprot: /m\s*prot[^\d\n]*(\d+(?:\.\d+)?)|mag(?:ical)?\s*prot[^\d\n]*(\d+(?:\.\d+)?)/i,
    pprot: /p\s*prot[^\d\n]*(\d+(?:\.\d+)?)|phys(?:ical)?\s*prot[^\d\n]*(\d+(?:\.\d+)?)/i,
    pen: /pen(?:etration)?[^\d\n]*(\d+(?:\.\d+)?)/i,
    hp: /(?:^|\n)\s*(?:max\s*)?(?:health|hp)\s*[:=]?\s*(\d+(?:\.\d+)?)/im,
    cdr: /(?:^|\n)\s*(?:cooldown(?:\s*rate)?|cdr)\s*[:=]?\s*(\d+(?:\.\d+)?)/im,
    str: /(?:^|\n)\s*str(?:ength)?\s*[:=]?\s*(\d+(?:\.\d+)?)/im,
    int: /(?:^|\n)\s*int(?:elligence)?\s*[:=]?\s*(\d+(?:\.\d+)?)/im,
    as: /(?:^|\n)\s*(?:attack\s*speed|as)\s*[:=]?\s*(\d+(?:\.\d+)?)/im,
    crit: /(?:^|\n)\s*crit(?:ical)?(?:\s*chance)?\s*[:=]?\s*(\d+(?:\.\d+)?)/im,
    ls: /(?:^|\n)\s*(?:lifesteal|ls)\s*[:=]?\s*(\d+(?:\.\d+)?)/im,
    mp: /(?:^|\n)\s*(?:mana|mp)\s*[:=]?\s*(\d+(?:\.\d+)?)/im,
  };
  const re = map[key];
  let flat = 0;
  if (re) {
    const m = t.match(re) || blob.match(re);
    flat = m ? Number(m[1] || m[2] || 0) : 0;
  }
  // Smite 2 Adaptive Stat: power often lives only in the passive, not Int:/Str: lines
  if (key === "int" || key === "str") {
    const adapt = parseAdaptivePower(blob);
    const adaptVal = key === "int" ? adapt.int : adapt.str;
    return Math.max(flat, adaptVal);
  }
  return flat;
}

/** Parse "Adaptive Stat: +60 Strength or +90 Intelligence" from item text. */
function parseAdaptivePower(blob) {
  const s = String(blob || "");
  let str = 0;
  let intv = 0;
  // Strength or Intelligence (most common)
  let m = s.match(
    /adaptive\s*stat\s*:\s*\+?\s*(\d+(?:\.\d+)?)\s*strength\s*or\s*\+?\s*(\d+(?:\.\d+)?)\s*intelligence/i
  );
  if (m) {
    str = Number(m[1]) || 0;
    intv = Number(m[2]) || 0;
    return { str, int: intv };
  }
  // Intelligence or Strength (rare order)
  m = s.match(
    /adaptive\s*stat\s*:\s*\+?\s*(\d+(?:\.\d+)?)\s*intelligence\s*or\s*\+?\s*(\d+(?:\.\d+)?)\s*strength/i
  );
  if (m) {
    intv = Number(m[1]) || 0;
    str = Number(m[2]) || 0;
    return { str, int: intv };
  }
  return { str: 0, int: 0 };
}

/** Mulberry32 — deterministic PRNG from a seed (new seed each "Roll" click). */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickRandomSeed() {
  return (Math.random() * 0xffffffff) >>> 0;
}

function itemCategoriesBlob(it) {
  const c = it?.categories;
  if (Array.isArray(c)) return c.join(" ").toLowerCase();
  return String(c || "").toLowerCase();
}

function isGodSpecificItem(it) {
  if (!it) return false;
  const tier = String(it.tier || "");
  const itype = String(it.item_type || "").toLowerCase();
  const cats = itemCategoriesBlob(it);
  const name = String(it.name || "").toLowerCase();
  // Ratatoskr acorns, Vulcan-style mods, Baron's Brew, Genie's Lamp, etc.
  if (
    tier === "God Specific" ||
    itype === "god specific" ||
    itype.includes("god specific") ||
    cats.includes("god specific") ||
    cats.includes("god-specific")
  )
    return true;
  if (name.includes("acorn")) return true;
  if (name.endsWith(" mod") || name.includes(" mod")) return true;
  if (name.includes("baron's brew") || name.includes("genie's lamp")) return true;
  if (name.includes("training grounds")) return true;
  return false;
}

/** Shared-shop gate: god-only items never on other gods. Acorns = Ratatoskr only. */
function itemAllowedForGod(it, godName) {
  if (!isGodSpecificItem(it)) return true;
  const name = String(it.name || "").toLowerCase();
  const god = String(godName || "").toLowerCase();
  if (name.includes("acorn") && god.includes("ratatoskr")) return true;
  return false;
}

function isRemovedOrUnavailableItem(it) {
  const n = String(it?.name || "").toLowerCase();
  // Eye of Providence (and similar) — not reliably in live shop
  if (n.includes("eye of providence") || n === "providence") return true;
  if (n.includes("providence") && n.includes("eye")) return true;
  // OB15: Serrated Edge → Barbed Carver (wiki/tracker still ghost the old name)
  if (n.includes("serrated")) return true;
  return false;
}

const TROLL_SUPPORT_POWER_BAN = [
  "tahuti",
  "soul reaver",
  "dreamer",
  "wish-granting",
  "parashu",
  "deathbringer",
  "doom orb",
  "book of thoth",
  "heartseeker",
  "bloodforge",
  "arondight",
  "soul gem",
  "obsidian shard",
  "titan's bane",
];
const TRUE_HEALER_NAMES = new Set(["aphrodite", "guan yu", "yemoja"]);

/** Troll/random pool: legal shop + owner lines; soft support power ban. */
function trollPoolItemOk(it, god, role, primaryAxis) {
  if (!it || isRemovedOrUnavailableItem(it)) return false;
  if (!itemAllowedForGod(it, god?.name)) return false;
  if (isGodSpecificItem(it)) {
    if (!itemAllowedForGod(it, god?.name)) return false;
  } else if (!isT3Item(it)) {
    return false;
  }
  const dtype = (god?.primary_damage_type || "").toLowerCase();
  const isMagical = dtype === "magical";
  const isPhysical = dtype === "physical";
  const str = itemStat(it, "str");
  const int = itemStat(it, "int");
  const n = (it.name || "").toLowerCase();
  // Stats when present + name cues (some catalog rows have empty stats)
  const mageNames = [
    "bancroft",
    "typhon",
    "soul gem",
    "soul reaver",
    "gluttonous",
    "tahuti",
    "obsidian shard",
    "spear of the magus",
    "spear of desolation",
    "book of thoth",
    "doom orb",
    "chronos' pendant",
    "gem of focus",
    "divine ruin",
    "jade scepter",
  ];
  const physNames = [
    "titan's bane",
    "bloodforge",
    "deathbringer",
    "demon blade",
    "riptalon",
    "musashi",
    "avenging blade",
    "executioner",
    "heartseeker",
    "jotunn",
    "hydra's",
    "tyrfing",
    "devourer",
    "qin's",
    "qin’s",
    "odysseus",
    "the crusher",
    "the reaper",
    "pendulum blade",
  ];
  const typeFlex =
    primaryAxis === "aa_clown" ||
    primaryAxis === "serrated_spin" ||
    primaryAxis === "heal_battery";
  if (isPhysical && !typeFlex) {
    if (int >= 40 && str < 20) return false;
    if (mageNames.some((k) => n.includes(k))) return false;
  }
  if (isMagical && !typeFlex) {
    if (str >= 40 && int < 20) return false;
    if (physNames.some((k) => n.includes(k))) return false;
  }
  if (
    role === "Support" &&
    primaryAxis !== "active_toybox" &&
    primaryAxis !== "aa_clown" &&
    primaryAxis !== "infinite_poke" &&
    primaryAxis !== "serrated_spin" &&
    primaryAxis !== "heal_battery"
  ) {
    if (TROLL_SUPPORT_POWER_BAN.some((k) => n.includes(k))) return false;
    const itype = (it.item_type || "").toLowerCase();
    if (itype === "offensive" && int + str >= 70 && itemStat(it, "hp") < 200) return false;
  }
  // Heal cores: true healers always; heal/enchanter meme axes also
  if (n.includes("asclepius") || n.includes("lifebinder")) {
    const healAxis =
      primaryAxis === "heal_battery" || primaryAxis === "enchanter_greed";
    if (!healAxis && !TRUE_HEALER_NAMES.has(String(god?.name || "").toLowerCase()))
      return false;
  }
  return true;
}

function shopPoolForGod(godName, opts = {}) {
  const god = typeof godName === "object" ? godName : findGodByName(godName);
  const name = god?.name || godName;
  const role = opts.role || "Support";
  const axis = opts.primaryAxis || null;
  return (state.items || []).filter((it) => {
    if (opts.troll) return trollPoolItemOk(it, god || { name }, role, axis);
    // Owner-only: Ratatoskr may use acorns in troll/random; nobody else may
    if (isGodSpecificItem(it)) {
      return itemAllowedForGod(it, name);
    }
    return isT3Item(it);
  });
}

function isT3Item(it) {
  const tier = String(it.tier || "").trim();
  const cost = Number(it.total_cost ?? it.cost ?? 0);
  const itype = String(it.item_type || "").toLowerCase();
  // Never treat god-only items as universal T3 (troll was picking acorns on everyone)
  if (isGodSpecificItem(it)) return false;
  if (tier === "Relic" || itype === "relic") return false;
  if (tier === "Curio" || tier === "Consumable" || itype === "consumable") return false;
  // Explicit non-T3 — do NOT promote T2 "Archmage's Gem" etc. via cost >= 2000
  if (
    tier === "1" ||
    tier === "2" ||
    tier === "T1" ||
    tier === "T2" ||
    tier === "Starter" ||
    tier === "God Specific" ||
    itype.includes("god specific")
  )
    return false;
  if (tier === "3" || tier === "T3") return true;
  // Cost fallback only when tier is missing/unknown — never for labeled T1/T2
  if (!tier && cost >= 2200) return true;
  return false;
}

function counterItemScore(it, threat, role) {
  const n = (it.name || "").toLowerCase();
  let s = 0;
  const why = [];
  const mprot = itemStat(it, "mprot");
  const pprot = itemStat(it, "pprot");
  const cats = String(it.categories || "").toLowerCase();
  const passive = `${it.passive || ""} ${it.active || ""}`.toLowerCase();

  if (threat.need_mprot) {
    if (n.includes("genji") || n.includes("oni hunter")) {
      s += 72;
      why.push("vs magic — Genji/Oni");
    } else if (mprot >= 40) {
      s += 45;
      why.push("high mprot");
    } else if (mprot >= 25) s += 22;
    if (threat.magical_count >= 3 && mprot >= 30) s += 18;
  }
  if (threat.need_pprot) {
    const boost = threat.need_dive_shell ? 70 : 55;
    if (n.includes("breastplate") || n.includes("valor")) {
      s += boost;
      why.push("vs physical — Breastplate");
    } else if (pprot >= 40) {
      s += 40 + (threat.need_dive_shell ? 15 : 0);
      why.push("high pprot");
    } else if (pprot >= 25) s += 18;
  }
  if (threat.need_anti_crit) {
    if (n.includes("spectral") || n.includes("nemean")) {
      s += 85;
      why.push("anti-crit vs ADC");
    }
    if (n.includes("midgardian")) {
      s += threat.need_dive_shell ? 62 : 48;
      why.push("cut enemy AS");
    }
  }
  if (threat.need_antiheal) {
    const ah =
      threat.need_dive_shell && (role === "Support" || role === "Solo") ? 52 : 78;
    if (
      n.includes("contagion") ||
      n.includes("divine ruin") ||
      n.includes("pestilence") ||
      n.includes("brawler")
    ) {
      s += ah;
      why.push("anti-heal");
    } else if (passive.includes("heal") && (passive.includes("reduc") || passive.includes("anti"))) {
      s += threat.need_dive_shell ? 28 : 50;
      why.push("healing reduction");
    }
  }
  if (threat.need_magi) {
    if (n.includes("magi") || n.includes("mantle of discord")) {
      s += 70;
      why.push("anti-CC");
    } else if (n.includes("mantle")) {
      s += 55;
      why.push("mantle / bulk CC");
    }
  }
  if (role === "Support" || role === "Solo") {
    if ((it.item_type || "").toLowerCase() === "defensive" || cats.includes("defensive")) s += 12;
    if (n.includes("dreamer") || n.includes("parashu") || n.includes("deathbringer")) s -= 50;
  } else {
    // Mid/Carry/Jungle: prefer offensive counters (Ruin/Toxic), punish pure shells
    const pen = itemStat(it, "pen");
    if (
      threat.need_antiheal &&
      (n.includes("divine ruin") || n.includes("brawler") || n.includes("toxic") || n.includes("pestilence"))
    ) {
      s += 35;
      if (!why.includes("anti-heal")) why.push("offensive anti-heal flex");
    }
    if (
      ((it.item_type || "").toLowerCase() === "defensive" || cats.includes("defensive")) &&
      pen < 5
    ) {
      s -= role === "Mid" || role === "Carry" ? 42 : 18;
    }
  }
  // Prefer full T3
  s += Math.min(15, (Number(it.total_cost || it.cost || 0) / 300) | 0);
  // Patch heat light bias
  s += (Number(it.recent_5_score) || 0) * 4;
  return { score: s, why };
}

function analyzeAllyTeamJS(allyGods) {
  const peelAdc = [];
  const peelMage = [];
  const allies = [];
  for (const g of allyGods || []) {
    if (!g) continue;
    allies.push(g.name);
    const dtype = (g.primary_damage_type || "").toLowerCase();
    const tags = new Set(g.kit_tags || []);
    const scale = (g.primary_scaling || "").toLowerCase();
    const isMage = dtype === "magical" || scale === "intelligence";
    const isPhys = !isMage && (dtype === "physical" || scale === "strength");
    const aa = Number(g.aa_score || 0);
    const aaish = tags.has("aa") || tags.has("as_steroid") || tags.has("sustained") || aa >= 0.45;
    if (isPhys && aaish) peelAdc.push(g.name);
    if (isMage) peelMage.push(g.name);
  }
  const reasons = [];
  if (peelAdc.length) reasons.push(`Peel for ADC (${peelAdc.join(", ")}): Spectral / Midgardian`);
  if (peelMage.length) reasons.push(`Peel for mage (${peelMage.join(", ")})`);
  return {
    allies,
    peel_adc: peelAdc,
    peel_mage: peelMage,
    need_peel_adc: peelAdc.length >= 1,
    need_peel_mage: peelMage.length >= 1,
    reasons,
    summary: reasons.slice(0, 3).join(" · "),
  };
}

function isDamageRoleOpenerJS(nlow) {
  return [
    "desolat",
    "jotunn",
    "thoth",
    "book of",
    "chronos",
    "pendant",
    "tyrfing",
    "devourer",
    "transcend",
    "hydra",
    "crusher",
    "cosmic",
    "spear of",
    "magus",
    "doom orb",
    "heartseeker",
    "odysseus",
    "executioner",
    "qin",
    "riptalon",
  ].some((k) => nlow.includes(k));
}

function injectCounterCores(baselineNames, threat, role) {
  // Support/Solo: shell + peel. Mid/Carry: offensive flex only (Ruin/Toxic) — never Genji piles.
  const wanted = [];
  const dive = !!threat.need_dive_shell;
  const peelAdc = !!threat.need_peel_adc;
  const damageRole = role === "Mid" || role === "Carry" || role === "Jungle";

  if (damageRole) {
    if (threat.need_antiheal) {
      wanted.push("divine ruin");
      if (role === "Carry" || role === "Jungle") {
        wanted.push("brawler");
        wanted.push("toxic");
      }
    }
    if (role === "Jungle" && dive && threat.need_pprot) wanted.push("breastplate");
  } else {
    if (threat.need_pprot && (role === "Support" || role === "Solo")) wanted.push("breastplate");
    if (threat.need_mprot && threat.magical_count >= 2) {
      wanted.push("genji");
      if (threat.magical_count >= 3) wanted.push("oni hunter");
    }
    if ((dive || peelAdc) && (role === "Support" || role === "Solo")) wanted.push("midgardian");
    if (threat.need_anti_crit || peelAdc) wanted.push("spectral");
    if (threat.need_anti_as && (role === "Support" || role === "Solo") && !wanted.includes("midgardian")) {
      wanted.push("midgardian");
    }
    if (threat.need_antiheal) wanted.push("contagion");
    if (threat.need_magi) wanted.push("magi");
  }

  const items = (state.items || []).filter(isT3Item);
  const byName = Object.fromEntries(items.map((it) => [it.name, it]));
  let path = baselineNames.map((n) => byName[n]).filter(Boolean);
  if (!path.length) path = [];
  const seen = new Set(path.map((p) => p.name));
  const maxInject =
    role === "Support" || role === "Solo" ? (dive ? 4 : 3) : 1; // Mid/Carry/Jungle: one flex
  let injected = 0;

  for (const key of wanted) {
    if (injected >= maxInject) break;
    if ([...seen].some((n) => n.toLowerCase().includes(key))) continue;
    let scored = items
      .filter((it) => it.name.toLowerCase().includes(key) && !seen.has(it.name))
      .map((it) => ({ it, ...counterItemScore(it, threat, role) }))
      .sort((a, b) => b.score - a.score);
    // Mid/Carry: never inject pure Defensive shells
    if (role === "Mid" || role === "Carry") {
      scored = scored.filter(
        (x) =>
          String(x.it.item_type || "").toLowerCase() !== "defensive" ||
          itemStat(x.it, "pen") >= 5
      );
    }
    if (!scored.length) continue;
    const pick = scored[0].it;
    if (path.length >= 6) {
      let drop = -1;
      let worst = Infinity;
      path.forEach((it, i) => {
        const n = it.name.toLowerCase();
        if (
          ["spectral", "genji", "contagion", "magi", "divine", "oni hunter", "brawler", "toxic"].some(
            (k) => n.includes(k)
          )
        ) {
          return;
        }
        if (isDamageRoleOpenerJS(n)) return;
        const sc = counterItemScore(it, threat, role).score;
        if (sc < worst) {
          worst = sc;
          drop = i;
        }
      });
      if (drop >= 0) {
        seen.delete(path[drop].name);
        path[drop] = pick;
        seen.add(pick.name);
        injected += 1;
      }
    } else {
      path.push(pick);
      seen.add(pick.name);
      injected += 1;
    }
  }

  // Fill to 6 — Support/Solo may use counter scores; damage roles prefer baseline kit scores
  if (path.length < 6) {
    const rest = items
      .filter((it) => !seen.has(it.name))
      .map((it) => ({ it, ...counterItemScore(it, threat, role) }))
      .filter((x) => {
        if (damageRole && role !== "Jungle") {
          const def =
            String(x.it.item_type || "").toLowerCase() === "defensive" ||
            String(x.it.categories || "")
              .toLowerCase()
              .includes("defensive");
          if (def && itemStat(x.it, "pen") < 5) return false;
        }
        return x.score > (damageRole ? 25 : 15);
      })
      .sort((a, b) => b.score - a.score);
    for (const r of rest) {
      if (path.length >= 6) break;
      path.push(r.it);
      seen.add(r.it.name);
    }
  }
  return path.slice(0, 6).map((it) => {
    const { score, why } = counterItemScore(it, threat, role);
    return {
      name: it.name,
      cost: it.total_cost ?? it.cost,
      why: why[0] || "kit / role fit",
      counter: score >= 40,
      score,
      is_active: String(it.categories || "").toLowerCase().includes("active"),
      pen: itemStat(it, "pen") || undefined,
      slot: score >= 40 ? "counter" : it.item_type || "",
    };
  });
}

function getBaselinePath(god, role) {
  return getBaselineItems(god, role).map((i) => i.name);
}

function getBaselineItems(god, role) {
  const byRole = god.conquest_by_role || {};
  if (byRole[role]?.items?.length) return byRole[role].items;
  const rec = state.builds?.roles?.[role]?.recommended_gods || [];
  const hit = rec.find((g) => g.god === god.name);
  if (hit?.items?.length) return hit.items;
  return [];
}

function getStarter(god, role) {
  const byRole = god.conquest_by_role || {};
  if (byRole[role]?.starter) return byRole[role].starter;
  const rec = state.builds?.roles?.[role]?.recommended_gods || [];
  const hit = rec.find((g) => g.god === god.name);
  return hit?.starter || null;
}

/** LS starters die into heavy CC (can't auto). Swap to shell when lobby locks hard. */
function pickCounterStarter(god, role, threat) {
  const base = getStarter(god, role);
  const heavyCc =
    !!threat?.need_magi || (threat?.cc_gods && threat.cc_gods.length >= 2);
  if (!heavyCc || !base) return base;
  const n = (base.name || "").toLowerCase();
  const isLsStart = ["death", "leather", "vampiric", "shroud", "gilded"].some((k) =>
    n.includes(k)
  );
  if (!isLsStart) return base;
  // Prefer role-safe shell starters from known names in items catalog
  const prefs =
    role === "Solo"
      ? ["warrior's axe", "warrior", "bluestone"]
      : role === "Mid"
        ? ["conduit", "sands of time", "sands"]
        : role === "Carry"
          ? ["gilded arrow", "bluestone", "leather"] // if gilded was LS path, bluestone
          : ["selflessness", "war flag", "warrior"];
  // If Carry was gilded (AS) not LS, keep it — only Death/Leather/Vamp swap
  if (role === "Carry" && n.includes("gilded") && !n.includes("death")) return base;
  const pool = (state.items || []).filter((it) => {
    const cost = Number(it.total_cost ?? it.cost ?? 0);
    const tier = String(it.tier || "");
    return cost > 0 && cost <= 700 && (tier === "1" || tier === "Starter" || cost <= 650);
  });
  for (const key of prefs) {
    const hit = pool.find((it) => it.name.toLowerCase().includes(key));
    if (hit) {
      return {
        name: hit.name,
        cost: hit.total_cost ?? hit.cost,
        why: "vs heavy CC — shell starter (LS starters get locked out)",
      };
    }
  }
  return {
    ...base,
    why: "⚠ LS starter is weak into this CC lobby",
  };
}

function markPathDiffs(baselineItems, counterItems) {
  const baseSet = new Set((baselineItems || []).map((i) => i.name));
  return (counterItems || []).map((it) => ({
    ...it,
    is_diff: !baseSet.has(it.name),
    counter: it.counter || !baseSet.has(it.name),
  }));
}

function pathCompareHtml(baselineItems, counterItems, kitStarter, lobbyStarter) {
  const base = baselineItems || [];
  const ctr = markPathDiffs(base, counterItems || []);
  const baseBuy = base.length
    ? base.map((it, i) => buyRow(it, i + 1)).join("")
    : `<li class="muted" style="list-style:none;padding:8px">No kit baseline for this role.</li>`;
  const ctrBuy = ctr.map((it, i) => buyRow(it, i + 1)).join("");
  const kitS = kitStarter || lobbyStarter;
  const lobS = lobbyStarter || kitStarter;
  const starterDiff =
    kitS?.name && lobS?.name && kitS.name !== lobS.name
      ? `<p class="muted" style="margin:6px 0 0">Starter swap: <strong>${escapeHtml(
          kitS.name
        )}</strong> → <strong>${escapeHtml(lobS.name)}</strong>${
          lobS.why ? ` — ${escapeHtml(lobS.why)}` : ""
        }</p>`
      : "";
  return `
    <div class="path-compare">
      <div class="path-col">
        <h4 class="path-col-title">Kit path</h4>
        <p class="muted path-col-sub">Default kit-fit buy order</p>
        <div class="starter-line"><span class="tag-start">Starter</span> ${escapeHtml(
          kitS?.name || "—"
        )}</div>
        ${base.length ? loadoutRail(base) : ""}
        <ol class="buy-list">${baseBuy}</ol>
      </div>
      <div class="path-col path-col-counter">
        <h4 class="path-col-title">Lobby path</h4>
        <p class="muted path-col-sub">Re-weighted vs enemy 5 · <span class="diff-legend">highlighted = swap</span></p>
        <div class="starter-line"><span class="tag-start">Starter</span> ${escapeHtml(
          lobS?.name || "—"
        )}</div>
        ${starterDiff}
        ${loadoutRail(ctr)}
        <ol class="buy-list">${ctrBuy}</ol>
      </div>
    </div>`;
}

function renderLobbySlots(boxSel, list, maxN, onRemove, { labels = null, meIndex = -1 } = {}) {
  const box = $(boxSel);
  if (!box) return;
  const slots = [];
  for (let i = 0; i < maxN; i++) {
    const n = list[i];
    const emptyLabel = (labels && labels[i]) || `Slot ${i + 1}`;
    if (n) {
      const isMe = i === meIndex;
      slots.push(
        `<button type="button" class="lobby-slot filled${isMe ? " is-me" : ""}" data-rm="${i}" title="${
          isMe ? "Clear Me" : "Remove"
        } ${escapeAttr(n)}">${
          isMe ? `<span class="slot-me-tag">ME</span>` : ""
        }${escapeHtml(n)}</button>`
      );
    } else {
      slots.push(
        `<div class="lobby-slot${i === meIndex ? " is-me-empty" : ""}">${escapeHtml(emptyLabel)}</div>`
      );
    }
  }
  box.innerHTML = slots.join("");
  box.querySelectorAll("[data-rm]").forEach((btn) => {
    btn.addEventListener("click", () => onRemove(Number(btn.getAttribute("data-rm"))));
  });
}

function getYouName() {
  return findGodByName($("#ctr-you")?.value)?.name || "";
}

function setYouName(name, { rebuild = true, save = true } = {}) {
  const g = name ? findGodByName(name) : null;
  const resolved = g?.name || "";
  if ($("#ctr-you")) $("#ctr-you").value = resolved;
  if (save) {
    try {
      if (resolved) localStorage.setItem("ctr_you", resolved);
      else localStorage.removeItem("ctr_you");
    } catch (_) {}
  }
  renderYourTeam();
  updateLobbyCount();
  if (rebuild && resolved && counterState.enemies.length) {
    runCounterFromForm({ updateHash: true });
  } else if (!routeState.suppressHash) {
    syncHashFromUi("counter");
  }
  return !!resolved;
}

/** Your team = Me (slot 0) + up to 4 allies */
function renderYourTeam() {
  const you = getYouName();
  const list = [you || null, ...counterState.allies].slice(0, 5);
  // Normalize: pad allies display — list length always 5 for slots
  while (list.length < 5) list.push(null);
  // If you empty, slot0 null; allies occupy 1-4 only in data (allies array)
  // Rebuild list carefully: [you, ally0, ally1, ally2, ally3]
  const team = [you || null];
  for (let i = 0; i < 4; i++) team.push(counterState.allies[i] || null);

  renderLobbySlots(
    "#ctr-your-picks",
    team,
    5,
    (i) => {
      if (i === 0) {
        setYouName("", { rebuild: false, save: true });
        if (counterState.enemies.length) {
          // still show empty me state
          const threat = $("#ctr-threat");
          const result = $("#ctr-result");
          if (threat) threat.innerHTML = "";
          if (result) {
            result.innerHTML = emptyHud("Me cleared", "Pick Me again, then enemies. Path needs your god.");
          }
        }
        if (!routeState.suppressHash) syncHashFromUi("counter");
        return;
      }
      // ally index = i - 1
      counterState.allies.splice(i - 1, 1);
      renderYourTeam();
      renderAllyPicks();
      updateLobbyCount();
      if (getYouName() && counterState.enemies.length) {
        runCounterFromForm({ updateHash: true });
      } else if (!routeState.suppressHash) {
        syncHashFromUi("counter");
      }
    },
    { labels: ["Me", "Ally 1", "Ally 2", "Ally 3", "Ally 4"], meIndex: 0 }
  );
  // Keep advanced ally strip in sync if present
  renderAllyPicks();
}

function renderEnemyPicks() {
  renderLobbySlots("#ctr-enemy-picks", counterState.enemies, 5, (i) => {
    counterState.enemies.splice(i, 1);
    renderEnemyPicks();
    updateLobbyCount();
    if (getYouName() && counterState.enemies.length) {
      runCounterFromForm({ updateHash: true });
    } else if (!routeState.suppressHash) {
      syncHashFromUi("counter");
    }
  });
}

function renderAllyPicks() {
  const box = $("#ctr-ally-picks");
  if (!box) return;
  renderLobbySlots("#ctr-ally-picks", counterState.allies, 4, (i) => {
    counterState.allies.splice(i, 1);
    renderYourTeam();
    updateLobbyCount();
    if (getYouName() && counterState.enemies.length) {
      runCounterFromForm({ updateHash: true });
    }
  });
}

function threatMetersHtml(threat) {
  const meters = [
    { key: "magic", label: "Magic", val: Math.min(1, (threat.magical_count || 0) / 5) },
    { key: "phys", label: "Physical", val: Math.min(1, (threat.physical_count || 0) / 5) },
    { key: "crit", label: "Crit", val: threat.need_anti_crit ? 0.85 : 0.15 },
    { key: "heal", label: "Heal", val: threat.need_antiheal ? 0.9 : 0.1 },
    { key: "cc", label: "CC", val: threat.need_magi ? 0.8 : 0.2 },
  ];
  return `<div class="threat-meters">${meters
    .map(
      (m) => `<div class="threat-meter">
      <span class="label">${m.label}</span>
      <div class="track"><div class="fill" style="width:${Math.round(m.val * 100)}%"></div></div>
      <span class="val">${Math.round(m.val * 100)}</span>
    </div>`
    )
    .join("")}</div>`;
}

/* -------------------- Troll builds (client) -------------------- */
/** Slot families — small key groups so each slot picks a distinct bit (not the same staple every roll). */
const TROLL_SLOT_FAMILIES = {
  bulk_sustain: ["shifter", "hussar", "freya", "phoenix", "pridwen", "gladiator", "alchemist", "heartwood", "draconic", "oni hunter", "berserker"],
  soft_sustain: ["bancroft", "typhon", "sanguine", "lifebinder", "asclepius", "yogi"],
  mitigate: ["spectral", "magi", "mantle of discord", "spirit robe", "nemean", "radiant bulwark", "dwarven", "resolute mantle", "sphere of negation"],
  cc_tax: ["isolation", "binding", "stygian", "pharaoh"],
  anti_hit: ["midgardian", "mystical mail", "erosion", "screeching", "void shield", "void stone"],
  bulk_peel: ["genji", "breastplate", "prophetic", "leviathan", "wyrmskin", "kinetic"],
  cdr_shell: ["breastplate", "genji", "chronos", "gem of focus", "shogun"],
  antiheal_core: ["contagion", "divine ruin", "brawler", "toxic"],
  antiheal_flex: ["desolat", "magus", "pestilence", "void shard", "obsidian"],
  poke_cdr: ["chronos", "gem of focus", "pendant", "myrddin", "scepter of dominion"],
  poke_zone: ["magus", "soul gem", "desolat", "doom orb", "thoth", "cosmic", "totem", "jade"],
  poke_shell: ["ethereal", "helm of radiance", "triton", "book of thoth", "doom orb"],
  aa_as: ["riptalon", "avenging", "ichival", "wind", "shogun", "golden blade", "nimble"],
  aa_crit: ["deathbringer", "demon", "rage", "musashi", "silverbranch"],
  aa_onhit: ["qin", "executioner", "bloodforge", "devourer", "odysseus", "fail-not", "atalanta"],
  aura_core: ["thebes", "chandra", "stampede", "prophetic"],
  aura_team: ["shogun", "heartwood", "amanita", "umbral", "xibalban"],
  aura_body: ["midgardian", "mystical mail", "spectral", "contagion"],
  toy_active: ["dreamer", "wish-granting", "parashu", "arondight", "erebus", "pendulum of the ages"],
  toy_spike: ["tahuti", "soul reaver", "totem", "cosmic", "pridwen", "helm of darkness"],
  enchanter_core: ["lotus sickle", "soul locket", "heartwood", "asclepius", "yogi", "chandra", "stampede"],
  heal_steroid: ["vital amp", "daybreak", "bancroft", "typhon", "sanguine", "lifebinder", "asclepius", "phoenix"],
  ls_cdr: ["barbed carver", "barbed", "chronos", "gem of focus", "bloodforge", "devourer", "typhon", "bancroft"],
  shell_wall: ["shell of rebuke", "phantom shell", "spectral", "magi", "mantle", "nemean", "pridwen", "breastplate"],
  antiheal_overkill: ["sundering", "divine ruin", "contagion", "brawler", "toxic", "pestilence", "desolat"],
};

/** Per-axis 6-slot recipes — primary identity baked into slots 0–3; flex later. */
const TROLL_AXIS_SLOTS = {
  unkillable: ["bulk_sustain", "mitigate", "soft_sustain", "bulk_sustain", "mitigate", "soft_sustain"],
  peel_prison: ["cc_tax", "anti_hit", "bulk_peel", "cdr_shell", "cc_tax", "anti_hit"],
  antiheal_tax: ["antiheal_core", "antiheal_flex", "bulk_peel", "mitigate", "antiheal_core", "cdr_shell"],
  infinite_poke: ["poke_cdr", "poke_zone", "poke_zone", "poke_shell", "poke_cdr", "cdr_shell"],
  aa_clown: ["aa_as", "aa_onhit", "aa_crit", "aa_as", "aa_onhit", "soft_sustain"],
  aura_tax: ["aura_core", "aura_team", "aura_body", "mitigate", "aura_core", "bulk_peel"],
  active_toybox: ["toy_active", "toy_spike", "toy_active", "poke_cdr", "toy_spike", "bulk_sustain"],
  enchanter_greed: ["enchanter_core", "aura_team", "enchanter_core", "aura_core", "soft_sustain", "bulk_peel"],
  heal_battery: ["heal_steroid", "soft_sustain", "heal_steroid", "bulk_sustain", "soft_sustain", "mitigate"],
  serrated_spin: ["ls_cdr", "poke_cdr", "ls_cdr", "soft_sustain", "poke_zone", "ls_cdr"],
  shell_copium: ["shell_wall", "mitigate", "shell_wall", "bulk_peel", "cdr_shell", "shell_wall"],
  antiheal_police: ["antiheal_overkill", "antiheal_core", "antiheal_overkill", "antiheal_flex", "bulk_peel", "mitigate"],
};

/** Flat key lists for fills / secondary flex (staples partitioned — Isolation peel-only, Thebes aura-only, etc.). */
const TROLL_AXIS_KEYS = {
  unkillable: [
    ...TROLL_SLOT_FAMILIES.bulk_sustain,
    ...TROLL_SLOT_FAMILIES.soft_sustain,
    ...TROLL_SLOT_FAMILIES.mitigate,
  ],
  peel_prison: [
    ...TROLL_SLOT_FAMILIES.cc_tax,
    ...TROLL_SLOT_FAMILIES.anti_hit,
    ...TROLL_SLOT_FAMILIES.bulk_peel,
    ...TROLL_SLOT_FAMILIES.cdr_shell,
  ],
  antiheal_tax: [
    ...TROLL_SLOT_FAMILIES.antiheal_core,
    ...TROLL_SLOT_FAMILIES.antiheal_flex,
    ...TROLL_SLOT_FAMILIES.bulk_peel,
    ...TROLL_SLOT_FAMILIES.mitigate,
  ],
  infinite_poke: [
    ...TROLL_SLOT_FAMILIES.poke_cdr,
    ...TROLL_SLOT_FAMILIES.poke_zone,
    ...TROLL_SLOT_FAMILIES.poke_shell,
    ...TROLL_SLOT_FAMILIES.cdr_shell,
  ],
  aa_clown: [
    ...TROLL_SLOT_FAMILIES.aa_as,
    ...TROLL_SLOT_FAMILIES.aa_crit,
    ...TROLL_SLOT_FAMILIES.aa_onhit,
    ...TROLL_SLOT_FAMILIES.soft_sustain,
  ],
  aura_tax: [
    ...TROLL_SLOT_FAMILIES.aura_core,
    ...TROLL_SLOT_FAMILIES.aura_team,
    ...TROLL_SLOT_FAMILIES.aura_body,
    ...TROLL_SLOT_FAMILIES.mitigate,
    ...TROLL_SLOT_FAMILIES.bulk_peel,
  ],
  active_toybox: [
    ...TROLL_SLOT_FAMILIES.toy_active,
    ...TROLL_SLOT_FAMILIES.toy_spike,
    ...TROLL_SLOT_FAMILIES.poke_cdr,
    ...TROLL_SLOT_FAMILIES.bulk_sustain,
  ],
  enchanter_greed: [
    ...TROLL_SLOT_FAMILIES.enchanter_core,
    ...TROLL_SLOT_FAMILIES.aura_team,
    ...TROLL_SLOT_FAMILIES.aura_core,
    ...TROLL_SLOT_FAMILIES.soft_sustain,
  ],
  heal_battery: [
    ...TROLL_SLOT_FAMILIES.heal_steroid,
    ...TROLL_SLOT_FAMILIES.soft_sustain,
    ...TROLL_SLOT_FAMILIES.bulk_sustain,
  ],
  serrated_spin: [
    ...TROLL_SLOT_FAMILIES.ls_cdr,
    ...TROLL_SLOT_FAMILIES.poke_cdr,
    ...TROLL_SLOT_FAMILIES.soft_sustain,
  ],
  shell_copium: [
    ...TROLL_SLOT_FAMILIES.shell_wall,
    ...TROLL_SLOT_FAMILIES.mitigate,
    ...TROLL_SLOT_FAMILIES.bulk_peel,
    ...TROLL_SLOT_FAMILIES.cdr_shell,
  ],
  antiheal_police: [
    ...TROLL_SLOT_FAMILIES.antiheal_overkill,
    ...TROLL_SLOT_FAMILIES.antiheal_core,
    ...TROLL_SLOT_FAMILIES.antiheal_flex,
    ...TROLL_SLOT_FAMILIES.bulk_peel,
  ],
};

const TROLL_AXIS_LABELS = {
  unkillable: "Unkillable",
  peel_prison: "Peel prison",
  antiheal_tax: "Antiheal tax",
  infinite_poke: "Infinite poke",
  aa_clown: "AA clown",
  aura_tax: "Aura tax",
  active_toybox: "Active toybox",
  enchanter_greed: "Enchanter greed",
  heal_battery: "Heal battery",
  serrated_spin: "Serrated spin",
  shell_copium: "Shell copium",
  antiheal_police: "Antiheal police",
};

/** Preferred key substrings per axis — first matchable shop item is THE BIT. */
const TROLL_AXIS_SIGNATURES = {
  unkillable: ["phoenix", "shifter", "pridwen", "hussar"],
  peel_prison: ["isolation", "binding", "stygian", "midgardian"],
  antiheal_tax: ["contagion", "divine ruin", "brawler", "toxic"],
  infinite_poke: ["chronos", "gem of focus", "magus", "soul gem"],
  aa_clown: ["riptalon", "deathbringer", "qin", "executioner"],
  aura_tax: ["thebes", "chandra", "stampede", "heartwood"],
  active_toybox: ["dreamer", "wish-granting", "parashu", "arondight"],
  enchanter_greed: ["lotus sickle", "soul locket", "heartwood", "chandra", "stampede"],
  heal_battery: ["vital amp", "daybreak", "bancroft", "typhon", "sanguine"],
  serrated_spin: ["barbed", "bloodforge", "devourer", "chronos"],
  // Prefer shop T3s first — Shell of Rebuke / Phantom Shell are relics, not path items
  shell_copium: ["spectral", "nemean", "pridwen", "breastplate", "mantle", "shell of rebuke", "phantom shell"],
  antiheal_police: ["divine ruin", "contagion", "brawler", "desolat", "sundering", "toxic"],
};

const TROLL_TITLES = {
  unkillable: ["Please Report Simulator", "Unkillable Clown Fiesta", "I Am A Raid Boss", "Your Ult Was A Suggestion"],
  peel_prison: ["Nobody Gets To Hit Anything", "Peel Prison Warden", "ADC Timeout Corner", "Crowd Control Tax Office"],
  antiheal_tax: ["Healing? In THIS Economy?", "Contagion Enjoyer", "Your Bancroft Is Decorative", "Anti-Fun Pharmacy"],
  infinite_poke: ["Death By A Thousand Ticks", "Cooldown Rate Menace", "Zone Tax Forever", "We Do Not Fight — We Annoy"],
  aa_clown: ["Basics Were A Mistake", "On-Hit Menace", "This God Shouldn't Auto Like This", "Crit Is A Lifestyle"],
  aura_tax: ["I Get Paid To Exist", "Aura Farmer Supreme", "Free Stats For Standing", "Thebes And Chill"],
  active_toybox: ["Button Mashing Menace", "On-Use Toybox", "Ultimate? We Have Actives At Home", "Cooldown For Chaos"],
  enchanter_greed: ["Support Diff But Make It Greedy", "Lotus Sickle Propaganda", "I Buff, Therefore I Am", "Enchanter Tax Bracket"],
  heal_battery: ["HP Go Up Forever", "Lifesteal PowerPoint", "Battery Not Included", "Your Burst Was A Snack"],
  serrated_spin: ["Barbed Carver Propaganda", "CDR Meets Wounds", "Spin To Win (Illegally)", "Edge Lord Speedrun"],
  shell_copium: ["Shell Of Rebuke Believer", "Phantom Copium", "I Live In My Shell Now", "Prot Shell Collection"],
  antiheal_police: ["Sundering Task Force", "Healing Is Illegal", "Antiheal Overtime", "Pharmacy Raid"],
};
const TROLL_BLURBS = {
  unkillable: "Maximize time-on-screen and soft sustain. Waste their cooldowns.",
  peel_prison: "Deny free hits. Slow, anti-crit, and bulk so their backline feels trapped.",
  antiheal_tax: "If they heal, they tilt. Stack reduction and sit on their face.",
  infinite_poke: "CDR + zone/tick pressure. Chip and leave — never a fair fight.",
  aa_clown: "Lean into basic-attack identity the ranked path ignores. Wrong, but sticky.",
  aura_tax: "Bodyblock, auras, and free team value for existing.",
  active_toybox: "Splashy On-Use chaos within the active budget.",
  enchanter_greed: "Team-buff toys and aura greed. You're not the carry — you're the reason they look good.",
  heal_battery: "Self-heal / lifesteal steroids stacked until the HP bar becomes a personality.",
  serrated_spin: "Barbed Carver fantasy: ability wounds + LS follow-ups. Ability spam that refuses to die.",
  shell_copium: "Every shell in the shop. Reflect, soak, and pretend you're fine.",
  antiheal_police: "Sundering + classic antiheal overkill. Healing in this lobby is a crime.",
};

/** Pure-greed max-stat modes — stack one number, ignore "good" builds. */
const MAX_STAT_MODES = {
  max_int: {
    label: "Magic power (INT)",
    unit: "INT",
    score: (it) => itemStat(it, "int"),
    titles: [
      "Big Brain Energy Only",
      "Intelligence Is My Personality",
      "Book Club With Extra Steps",
      "I Cast… Numbers",
    ],
    blurb:
      "Every slot chases Intelligence (flat Int + Adaptive Stat INT). Passives like Tahuti % not simulated.",
  },
  max_str: {
    label: "Physical power (STR)",
    unit: "STR",
    score: (it) => itemStat(it, "str"),
    titles: [
      "Gym Membership Build",
      "Strength Stacking Sim",
      "Punch The Meta In The Face",
      "Bench Press The Fire Giant",
    ],
    blurb:
      "All Strength (flat Str + Adaptive Stat STR). On-use % buffs not simulated.",
  },
  max_hp: {
    label: "Health",
    unit: "HP",
    score: (it) => itemStat(it, "hp"),
    titles: [
      "HP Bar Cosplay",
      "I Am A Walking Objective",
      "Health Pool Tourist",
      "Please Focus The Tank (It's Me)",
    ],
    blurb: "Greedy max Health. You are not a damage threat — you are a time tax.",
  },
  max_as: {
    label: "Attack speed",
    unit: "AS",
    score: (it) => itemStat(it, "as"),
    titles: [
      "Click Faster Than Thought",
      "Attack Speed Is A Personality",
      "Windmill Of Pain",
      "My Mouse Has PTSD",
    ],
    blurb: "Stack attack speed like it's a religion. Crit optional, vibes required.",
  },
  max_prots: {
    label: "Protections",
    unit: "prots",
    score: (it) => itemStat(it, "pprot") + itemStat(it, "mprot"),
    titles: [
      "Armor Fashion Week",
      "Prot Stacking Menace",
      "Your Pen Was A Suggestion",
      "Dual Prot Disco",
    ],
    blurb: "PProt + MProt greed. Damage can wait; surviving the report form cannot.",
  },
  max_pen: {
    label: "Penetration",
    unit: "pen",
    score: (it) => itemStat(it, "pen"),
    titles: [
      "Shred Everything Always",
      "Pen Over Personality",
      "Their Armor Is Decorative",
      "Math Class, But Mean",
    ],
    blurb: "Maximize pen numbers. Soft stats are for people who read patch notes.",
  },
  max_crit: {
    label: "Crit",
    unit: "crit",
    score: (it) => itemStat(it, "crit"),
    titles: [
      "Yellow Numbers Or Bust",
      "Crit Or AFK",
      "50/50 Trauma Build",
      "RNGesus Take The Wheel",
    ],
    blurb: "Crit chance stacking. Consistency is for ranked tryhards.",
  },
  max_cdr: {
    label: "Cooldown rate",
    unit: "CDR",
    score: (it) => itemStat(it, "cdr"),
    titles: [
      "Ultimate Every Fight",
      "CDR Tax Evasion",
      "Ability Spam Speedrun",
      "Cooldowns Are Optional",
    ],
    blurb: "Push cooldown rate as high as the shop allows. Fair fights are cancelled.",
  },
  max_ls: {
    label: "Lifesteal",
    unit: "LS",
    score: (it) => itemStat(it, "ls"),
    titles: [
      "Vampire Cosplay",
      "Lifesteal Is Self-Care",
      "Bite The Wave",
      "HP5 Who?",
    ],
    blurb: "Stack lifesteal like a cartoon villain. Supports will hate you.",
  },
};
const MAX_STAT_KEYS = Object.keys(MAX_STAT_MODES);

// Last roll — seed + bit so deep links / lock-axis re-rolls stay coherent
let trollRollState = {
  seed: 0,
  kind: "annoy",
  maxStatKey: null,
  primary: null,
  secondary: null,
  god: null,
  role: null,
  aspect: true,
  chaos: false,
  lockedAxis: null,
  party: false,
};

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function detectTrollAxesJS(god, role, useAspect, rng) {
  const tags = new Set(god.kit_tags || []);
  const aspect = useAspect && (god.aspects || [])[0] ? god.aspects[0] : null;
  const blob = ((aspect && aspect.description) || "").toLowerCase();
  const aa = Number(god.aa_score || 0);
  const scores = {
    unkillable: 0,
    peel_prison: 0,
    antiheal_tax: 0,
    infinite_poke: 0,
    aa_clown: 0,
    aura_tax: 0,
    active_toybox: 0,
    enchanter_greed: 0,
    heal_battery: 0,
    serrated_spin: 0,
    shell_copium: 0,
    antiheal_police: 0,
  };
  if (role === "Support" || role === "Solo") {
    scores.unkillable += 0.8;
    scores.peel_prison += 1.0;
    scores.aura_tax += 0.9;
    scores.aa_clown -= 1.2;
    scores.shell_copium += 0.55;
  }
  if (role === "Support") {
    scores.enchanter_greed += 0.85;
  }
  if (role === "Mid" || role === "Carry") {
    scores.infinite_poke += 0.9;
    scores.aa_clown += 0.4;
    scores.active_toybox += 0.35;
    scores.serrated_spin += 0.45;
  }
  if (role === "Jungle") {
    scores.aa_clown += 0.5;
    scores.antiheal_tax += 0.6;
    scores.antiheal_police += 0.4;
    scores.serrated_spin += 0.35;
  }
  if (tags.has("heal") || tags.has("heavy_heal") || tags.has("self_sustain")) scores.unkillable += 2.0;
  if (tags.has("hard_cc") || tags.has("high_cc")) scores.peel_prison += 2.2;
  if (tags.has("dot") || tags.has("heavy_dot") || tags.has("zone") || tags.has("pet_zone") || tags.has("channel"))
    scores.infinite_poke += 2.0;
  if (tags.has("mana_stack") || tags.has("spam")) scores.infinite_poke += 1.2;
  const aaReal = aa >= 0.6 || (tags.has("aa") && tags.has("as_steroid"));
  if (aaReal) scores.aa_clown += 2.4;
  else if (tags.has("aa")) scores.aa_clown += 0.5;
  if (tags.has("team_buff")) scores.aura_tax += 1.6;
  if (tags.has("shield") || tags.has("immobile")) scores.unkillable += 1.3;
  if (tags.has("burst") || tags.has("ult_nuke") || tags.has("execute")) scores.active_toybox += 1.0;

  // OB43 meme axes — kit / role bias
  if (tags.has("team_buff") || tags.has("heal") || role === "Support") {
    scores.enchanter_greed += tags.has("team_buff") ? 2.0 : 1.1;
  }
  if (tags.has("self_sustain") || tags.has("heal") || tags.has("heavy_heal") || tags.has("lifesteal")) {
    scores.heal_battery += 2.0;
  }
  if (tags.has("spam") || tags.has("channel") || tags.has("mana_stack")) {
    scores.serrated_spin += 1.8;
  }
  if (tags.has("shield") || role === "Support" || role === "Solo") {
    scores.shell_copium += tags.has("shield") ? 1.4 : 0.5;
  }
  if (tags.has("antiheal") || tags.has("dot") || tags.has("execute")) {
    scores.antiheal_police += 1.5;
  }
  // Mild sundering fantasy when antiheal_tax already wants to play
  scores.antiheal_police += scores.antiheal_tax * 0.25;

  if (aspect) {
    if (/no scaling|base damage with no scaling/i.test(blob)) {
      scores.unkillable += 1.5;
      scores.aura_tax += 1.0;
      scores.aa_clown -= 0.8;
      scores.shell_copium += 0.6;
    }
    if (/basics? are ranged|on-hit|crit|attack speed/i.test(blob)) scores.aa_clown += 2.0;
    if (/cooldown rate|reduced cooldown/i.test(blob)) {
      scores.infinite_poke += 1.3;
      scores.serrated_spin += 0.8;
    }
    if (/heal|lifesteal|sustain/i.test(blob)) scores.heal_battery += 1.0;
    if (/shield|protections|shell/i.test(blob)) scores.shell_copium += 0.9;
  }
  // Fresh roll noise so the same god isn't always the same axis (wider → more secondary axes win)
  for (const ax of Object.keys(scores)) {
    scores[ax] += (rng ? rng() : Math.random()) * 1.85;
    scores[ax] += (hashStr(god.name + ax) % 11) * 0.04;
  }
  return Object.entries(scores).sort((a, b) => b[1] - a[1]);
}

/** Skills + relics for meme paths — prefer ranked export, else jokey heuristics. */
function memeSkillBundle(god, role, primary, kind) {
  const ranked = (god?.conquest_by_role || {})[role] || null;
  const skillNames = {};
  for (const a of god?.abilities || []) {
    const slot = String(a.slot || "");
    const m = slot.match(/ability\s*([1-4])/i) || slot.match(/^([1-4])$/);
    if (m) skillNames[m[1]] = a.name;
    else if (/ultimate|ult/i.test(slot)) skillNames["4"] = a.name;
  }
  const fallbackNames = ranked?.skill_names || skillNames;

  let relics;
  if (ranked?.relics?.length) {
    relics = ranked.relics.map((r) => (typeof r === "string" ? { name: r } : r));
  } else {
    relics = memeRelicBias(primary, role).map((name) => ({ name }));
  }

  if (ranked?.skill_order) {
    const noteBase = ranked.skill_note || "Ranked skill order";
    return {
      skill_order: ranked.skill_order,
      skill_priority: ranked.skill_priority || null,
      skill_note: `${noteBase} — ranked skills on a meme build. You're welcome.`,
      skill_names: fallbackNames,
      relics,
    };
  }

  const abs = (god?.abilities || []).filter((a) => {
    const s = String(a.slot || "");
    return /ability|ultimate|ult|[1-4]/i.test(s) && !/passive|basic/i.test(s);
  });
  const byPower = [...abs].sort((a, b) => Number(b.power_score || 0) - Number(a.power_score || 0));
  const nameOf = (n) => fallbackNames[String(n)] || `Ability ${n}`;
  let priority = "4 > 1 > 2 > 3";
  let note = "Meme leveling — not coached, just chaotic.";

  if (primary === "infinite_poke" || primary === "serrated_spin" || kind === "maxstat") {
    const top = byPower.find((a) => !/ult/i.test(String(a.slot || ""))) || byPower[0];
    const slotGuess = guessAbilitySlot(top, fallbackNames) || "1";
    priority = `4 > ${slotGuess} > ${slotGuess === "1" ? "2" : "1"} > ${slotGuess === "3" ? "2" : "3"}`;
    note = `Spam the high power_score button (${top?.name || nameOf(slotGuess)}) — poke tax.`;
  } else if (primary === "aa_clown") {
    const steroid = abs.find((a) => /attack speed|steroid|haste|fury|rage/i.test(String(a.name || "")));
    const sSlot = guessAbilitySlot(steroid, fallbackNames) || "2";
    priority = `${sSlot} > 4 > 1 > 3`;
    note = "AA clown: level the AS steroid first, ask questions never.";
  } else if (primary === "unkillable" || primary === "shell_copium") {
    const shield = abs.find((a) => /shield|wall|protect|bulwark|aegis|shell/i.test(String(a.name || "")));
    const sSlot = guessAbilitySlot(shield, fallbackNames) || "1";
    priority = `${sSlot} > 4 > 2 > 3`;
    note = "Live forever: max the shield / soak ability, then ult.";
  } else if (primary === "enchanter_greed" || primary === "aura_tax") {
    const team = abs.find((a) => /bless|inspire|aura|heal|grace|song|charm/i.test(String(a.name || "")));
    const sSlot = guessAbilitySlot(team, fallbackNames) || "1";
    priority = `${sSlot} > 4 > 2 > 3`;
    note = "Enchanter brain: team ability first, ego second.";
  } else if (primary === "heal_battery") {
    const heal = abs.find((a) => /heal|mend|restore|blood|life/i.test(String(a.name || "")));
    const sSlot = guessAbilitySlot(heal, fallbackNames) || "1";
    priority = `${sSlot} > 4 > 2 > 3`;
    note = "Battery mode: max the heal, ignore the report button.";
  }

  const order = skillOrderFromPriority(priority);
  return {
    skill_order: order,
    skill_priority: priority,
    skill_note: note,
    skill_names: fallbackNames,
    relics,
  };
}

function guessAbilitySlot(ability, names) {
  if (!ability) return null;
  const slot = String(ability.slot || "");
  const m = slot.match(/([1-4])/);
  if (m) return m[1];
  if (/ult/i.test(slot)) return "4";
  for (const [k, v] of Object.entries(names || {})) {
    if (v && ability.name && String(v).toLowerCase() === String(ability.name).toLowerCase()) return k;
  }
  return null;
}

function skillOrderFromPriority(priority) {
  // Build a plausible 20-level string from "4 > 1 > 2 > 3"
  const parts = String(priority || "4 > 1 > 2 > 3")
    .split(/>|,/)
    .map((s) => s.trim().replace(/[^1-4]/g, ""))
    .filter((s) => /^[1-4]$/.test(s));
  const uniq = [...new Set(parts)];
  while (uniq.length < 4) {
    for (const n of ["1", "2", "3", "4"]) {
      if (!uniq.includes(n)) uniq.push(n);
      if (uniq.length >= 4) break;
    }
  }
  const maxFirst = uniq.find((n) => n !== "4") || "1";
  const rest = uniq.filter((n) => n !== "4" && n !== maxFirst);
  const seq = [];
  // Classic: max ability early, ult on 5/9/13/17/20
  const ultLevels = new Set([5, 9, 13, 17, 20]);
  let m = 0;
  let r0 = 0;
  let r1 = 0;
  for (let lv = 1; lv <= 20; lv++) {
    if (ultLevels.has(lv)) {
      seq.push("4");
      continue;
    }
    if (m < 5) {
      seq.push(maxFirst);
      m++;
    } else if (r0 < 5) {
      seq.push(rest[0] || "2");
      r0++;
    } else if (r1 < 5) {
      seq.push(rest[1] || "3");
      r1++;
    } else {
      seq.push(maxFirst);
    }
  }
  return seq.join("/");
}

function memeRelicBias(primary, role) {
  if (primary === "unkillable" || primary === "shell_copium")
    return ["Shell of Rebuke", "Aegis of Acceleration"];
  if (primary === "peel_prison" || role === "Support")
    return ["Purification Beads", "Phantom Shell"];
  if (primary === "aa_clown" || primary === "serrated_spin")
    return ["Purification Beads", "Blink Rune"];
  if (primary === "antiheal_tax" || primary === "antiheal_police")
    return ["Purification Beads", "Aegis of Acceleration"];
  if (role === "Jungle") return ["Blink Rune", "Purification Beads"];
  return ["Purification Beads", "Aegis of Acceleration"];
}

function attachMemeSkills(path, god, role) {
  if (!path) return path;
  const bundle = memeSkillBundle(god, role, path.primary, path.kind);
  path.skill_order = bundle.skill_order;
  path.skill_priority = bundle.skill_priority;
  path.skill_note = bundle.skill_note;
  path.skill_names = bundle.skill_names;
  path.relics = bundle.relics;
  return path;
}

function sumPathStat(items, modeKey) {
  const mode = MAX_STAT_MODES[modeKey];
  if (!mode) return 0;
  return items.reduce((s, it) => s + mode.score(it), 0);
}

function buildMaxStatPathJS(god, role, useAspect, modeKey, rng) {
  const mode = MAX_STAT_MODES[modeKey];
  if (!mode) return null;
  // Shared shop + owner lines; removed/cross-type filtered
  const pool = shopPoolForGod(god, { troll: true, role, primaryAxis: null });
  const dtype = (god.primary_damage_type || "").toLowerCase();
  const isMagical = dtype === "magical";
  const isPhysical = dtype === "physical";
  const isRat = String(god?.name || "")
    .toLowerCase()
    .includes("ratatoskr");

  // Pure greed: only items that actually grant the target stat (no Chandra/Binding fillers).
  // HP/prots modes may use shells; power modes must have real Str/Int/etc.
  const powerGreed = new Set([
    "max_int",
    "max_str",
    "max_pen",
    "max_crit",
    "max_ls",
    "max_as",
    "max_cdr",
  ]);
  const typed = pool.filter((it) => {
    if (!itemAllowedForGod(it, god?.name)) return false;
    if (isRemovedOrUnavailableItem(it)) return false;
    const str = itemStat(it, "str");
    const int = itemStat(it, "int");
    if (modeKey === "max_int" && isPhysical && int < 15 && str >= 30) return false;
    if (modeKey === "max_str" && isMagical && str < 15 && int >= 30) return false;
    if (modeKey === "max_hp" || modeKey === "max_prots") return mode.score(it) > 0;
    // AS/crit/pen/cdr/ls/int/str — require the actual stat; never pad with 0-stat shells
    if (powerGreed.has(modeKey)) return mode.score(it) > 0;
    return mode.score(it) > 0;
  });

  const scored = typed
    .map((it) => {
      const raw = mode.score(it);
      if (raw <= 0) return { it, s: -1e9 };
      let s = raw;
      // Tiny noise so re-rolls aren't identical when ties exist (never enough to promote 0-stat items)
      s += (rng() - 0.5) * 1.5;
      // Prefer denser stacks (stat per gold-ish)
      const cost = Number(it.total_cost || it.cost || 2500) || 2500;
      s += (raw / Math.max(cost / 1000, 1)) * 0.15;
      // Ratatoskr acorns are the bit when they carry the stat
      if (isRat && String(it.name || "").toLowerCase().includes("acorn") && raw > 0) {
        s += 8;
      }
      return { it, s };
    })
    .filter((x) => mode.score(x.it) > 0)
    .sort((a, b) => b.s - a.s);

  const picked = [];
  const seen = new Set();
  let actives = 0;
  const maxAct = 2;
  // Greedy top by score with light diversify among near-ties
  for (let pass = 0; pass < 2 && picked.length < 6; pass++) {
    const cands = scored.filter((x) => !seen.has(x.it.name));
    for (const { it, s } of cands) {
      if (picked.length >= 6) break;
      if (it.is_active_item || String(it.categories || "").toLowerCase().includes("active")) {
        if (actives >= maxAct) continue;
      }
      // Among top cluster, sometimes skip to diversify re-rolls
      if (pass === 0 && picked.length >= 2 && rng() < 0.22) continue;
      picked.push(it);
      seen.add(it.name);
      if (it.is_active_item || String(it.categories || "").toLowerCase().includes("active")) actives++;
      it._trollWhy = `😈 max ${mode.unit}: +${fmt(mode.score(it), 0)}`;
    }
  }

  // If still short, fill highest remaining stat
  for (const { it } of scored) {
    if (picked.length >= 6) break;
    if (seen.has(it.name)) continue;
    it._trollWhy = `😈 max ${mode.unit} fill`;
    picked.push(it);
    seen.add(it.name);
  }

  // Sort buy order: cheaper high-stat cores first, luxury last
  picked.sort((a, b) => {
    const ca = Number(a.total_cost || a.cost || 0);
    const cb = Number(b.total_cost || b.cost || 0);
    const sa = mode.score(a);
    const sb = mode.score(b);
    // High density early
    const da = sa / Math.max(ca, 1);
    const db = sb / Math.max(cb, 1);
    if (Math.abs(db - da) > 0.002) return db - da;
    return ca - cb;
  });

  // Flavor swap among other positive-stat leftovers (never shells) — higher odds for variety
  if (picked.length >= 3 && scored.length > 8 && rng() < 0.55) {
    const swaps = rng() < 0.4 ? 2 : 1;
    for (let s = 0; s < swaps; s++) {
      const fi = Math.floor(rng() * picked.length);
      const alts = scored
        .filter((x) => !seen.has(x.it.name) && mode.score(x.it) > 0)
        .slice(0, 10);
      if (!alts.length) break;
      const alt = alts[Math.floor(rng() * Math.min(alts.length, 5))].it;
      seen.delete(picked[fi].name);
      alt._trollWhy = `😈 max ${mode.unit} chaos swap`;
      picked[fi] = alt;
      seen.add(alt.name);
    }
  }

  const total = sumPathStat(picked.slice(0, 6), modeKey);
  const titles = mode.titles;
  const title = titles[Math.floor(rng() * titles.length)];
  const aspect = useAspect && (god.aspects || [])[0] ? god.aspects[0] : null;
  const starter = useAspect
    ? god.conquest_by_role_aspect?.[role]?.starter || getStarter(god, role)
    : getStarter(god, role);
  const baselineNames = useAspect
    ? (god.conquest_by_role_aspect?.[role]?.items || []).map((i) => i.name)
    : getBaselinePath(god, role);

  const legal = picked
    .filter((it) => itemAllowedForGod(it, god?.name))
    .slice(0, 6);
  // Refill if god-only items were stripped
  if (legal.length < 6) {
    for (const { it } of scored) {
      if (legal.length >= 6) break;
      if (legal.some((x) => x.name === it.name)) continue;
      if (!itemAllowedForGod(it, god?.name)) continue;
      it._trollWhy = it._trollWhy || `😈 max ${mode.unit} fill`;
      legal.push(it);
    }
  }
  const items = legal.map((it) => ({
    name: it.name,
    cost: it.total_cost ?? it.cost,
    why: it._trollWhy || `😈 max ${mode.unit}`,
    troll: true,
    slot: "troll",
    is_active: String(it.categories || "").toLowerCase().includes("active"),
    stat_value: mode.score(it),
  }));
  const totalLegal = sumPathStat(legal, modeKey);

  let monologue = `${title}. ${mode.blurb} Pure greed: maximize ${mode.label} (path total ≈ ${fmt(totalLegal, 0)} ${mode.unit}). ${god.name} did not ask for this.`;
  if (aspect) monologue += ` Aspect: ${aspect.name} for extra nonsense.`;

  return {
    title,
    primary: modeKey,
    secondary: "max_stat",
    kind: "maxstat",
    monologue,
    disclaimer: "TROLL / MEME — max-stat greed. Not ranked advice. Legal items, illegal vibes.",
    aspect,
    starter,
    items,
    baseline: baselineNames,
    stat_total: totalLegal,
    stat_unit: mode.unit,
    stat_label: mode.label,
  };
}

function buildAnnoyPathJS(god, role, useAspect, chaos, rng, opts = {}) {
  let ranked = detectTrollAxesJS(god, role, useAspect, rng);
  const best = ranked[0][1];
  const axisPool = ranked.filter(([, s], i) => i === 0 || s >= best - 1.15).slice(0, 4);
  let primary = axisPool[Math.floor(rng() * axisPool.length)][0];
  let secondary = ranked.find(([a]) => a !== primary)?.[0] || primary;
  if (rng() < 0.35) {
    const rest = ranked.filter(([a]) => a !== primary);
    if (rest.length) secondary = rest[Math.floor(rng() * Math.min(rest.length, 5))][0];
  }
  // Lock bit: force primary axis (still allow secondary / chaos slot lean)
  const lockAxis = opts.lockAxis && TROLL_AXIS_LABELS[opts.lockAxis] ? opts.lockAxis : null;
  if (lockAxis) {
    primary = lockAxis;
    secondary = ranked.find(([a]) => a !== primary)?.[0] || primary;
    if (rng() < 0.35) {
      const rest = ranked.filter(([a]) => a !== primary);
      if (rest.length) secondary = rest[Math.floor(rng() * Math.min(rest.length, 5))][0];
    }
  } else if (chaos && secondary !== primary && rng() < 0.55) {
    const t = primary;
    primary = secondary;
    secondary = t;
  }

  const titles = TROLL_TITLES[primary] || ["Certified Troll Path"];
  const title = titles[Math.floor(rng() * titles.length)];
  const aspect = useAspect && (god.aspects || [])[0] ? god.aspects[0] : null;
  const baselineNames = useAspect
    ? (god.conquest_by_role_aspect?.[role]?.items || []).map((i) => i.name)
    : getBaselinePath(god, role);
  const pool = shopPoolForGod(god, { troll: true, role, primaryAxis: primary });
  const axisLabel = TROLL_AXIS_LABELS[primary] || primary.replace(/_/g, " ");

  // Kit flavor keys — reinforce primary (Isolation peel-only, etc.)
  const tagKeys = {
    hard_cc: ["isolation", "binding", "stygian"],
    high_cc: ["isolation", "binding"],
    dot: ["magus", "desolat", "contagion"],
    heavy_dot: ["magus", "desolat"],
    pet_zone: ["magus", "soul gem", "desolat"],
    mana_stack: ["thoth", "doom orb", "book of"],
    spam: ["chronos", "gem of focus", "genji"],
    channel: ["chronos", "gem of focus", "myrddin"],
    shield: ["phoenix", "pridwen", "shifter"],
    team_buff: ["thebes", "chandra", "stampede"],
    aa: ["riptalon", "avenging", "demon"],
    as_steroid: ["riptalon", "ichival", "shogun"],
    heal: ["asclepius", "lifebinder", "chandra"],
    self_sustain: ["bancroft", "typhon", "shifter"],
  };
  const axisKeySet = new Set((TROLL_AXIS_KEYS[primary] || []).map((k) => k.toLowerCase()));
  const tags = god.kit_tags || [];
  let kitKeys = [];
  for (const t of tags) {
    for (const k of tagKeys[t] || []) {
      if (!kitKeys.includes(k) && (axisKeySet.has(k) || [...axisKeySet].some((a) => k.includes(a) || a.includes(k)))) {
        kitKeys.push(k);
      }
    }
  }
  if (String(god.name || "").toLowerCase().includes("ratatoskr")) {
    kitKeys.unshift("acorn");
  }
  for (let i = kitKeys.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [kitKeys[i], kitKeys[j]] = [kitKeys[j], kitKeys[i]];
  }

  let picked = [];
  const seen = new Set();
  const usedFamilies = new Set();
  let signatureName = null;

  const typeFlexAxes = new Set(["aa_clown", "serrated_spin", "heal_battery"]);

  function candidatesForKeys(keys) {
    const hits = [];
    const dtype = (god.primary_damage_type || "").toLowerCase();
    for (const it of pool) {
      if (seen.has(it.name)) continue;
      if (!trollPoolItemOk(it, god, role, primary)) continue;
      const n = it.name.toLowerCase();
      if (!keys.some((k) => n.includes(k.toLowerCase()))) continue;
      const str = itemStat(it, "str");
      const int = itemStat(it, "int");
      if (dtype === "physical" && int >= 35 && str < 15 && !typeFlexAxes.has(primary)) continue;
      if (dtype === "magical" && str >= 35 && int < 15 && !typeFlexAxes.has(primary)) continue;
      hits.push(it);
    }
    hits.sort((a, b) => (b.total_cost || 0) - (a.total_cost || 0));
    return hits;
  }

  function pickWeighted(hits, topN = 6) {
    if (!hits.length) return null;
    const slice = hits.slice(0, Math.min(topN, hits.length));
    const weights = slice.map((it, i) => Math.max(0.35, 1.2 - i * 0.12) + rng() * 0.8);
    let total = weights.reduce((a, b) => a + b, 0);
    let r = rng() * total;
    for (let i = 0; i < slice.length; i++) {
      r -= weights[i];
      if (r <= 0) return slice[i];
    }
    return slice[0];
  }

  function injectFromKeys(keys, why, { avoidUsedKeys = true, asSignature = false } = {}) {
    let keysUse = keys.slice();
    if (avoidUsedKeys) {
      keysUse = keysUse.filter((k) => !usedFamilies.has(k.toLowerCase()));
      if (!keysUse.length) keysUse = keys.slice();
    }
    for (let i = keysUse.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [keysUse[i], keysUse[j]] = [keysUse[j], keysUse[i]];
    }
    const hits = candidatesForKeys(keysUse);
    const fresh = hits.filter((it) => {
      const n = it.name.toLowerCase();
      const matched = keysUse.filter((k) => n.includes(k.toLowerCase()));
      return matched.some((k) => !usedFamilies.has(k.toLowerCase()));
    });
    // Signature: first matchable preferred key (stable bit), else weighted
    const it = asSignature
      ? hits[0] || null
      : pickWeighted(fresh.length ? fresh : hits, chaos ? 8 : 6);
    if (!it) return false;
    const n = it.name.toLowerCase();
    for (const k of keysUse) {
      if (n.includes(k.toLowerCase())) usedFamilies.add(k.toLowerCase());
    }
    it._trollWhy = why;
    if (asSignature) {
      it._signature = true;
      signatureName = it.name;
    }
    picked.push(it);
    seen.add(it.name);
    return true;
  }

  // 1) THE BIT — axis signature item (protected from chaos/flavor swaps)
  const sigPrefs = TROLL_AXIS_SIGNATURES[primary] || [];
  for (const k of sigPrefs) {
    if (signatureName) break;
    injectFromKeys([k], `😈 THE BIT · ${axisLabel}`, { avoidUsedKeys: false, asSignature: true });
  }

  // 2) Optional kit flavor inject (not the protected signature)
  let kitN = 0;
  for (const k of kitKeys) {
    if (kitN >= 1 || picked.length >= 6) break;
    if (injectFromKeys([k], `😈 kit bit · ${k}`, { avoidUsedKeys: false })) kitN++;
  }

  // 3) Slot recipe for primary (chaos: lean some slots to secondary)
  let slots = [...(TROLL_AXIS_SLOTS[primary] || [])];
  const secSlots = TROLL_AXIS_SLOTS[secondary] || [];
  if (secondary !== primary && secSlots.length) {
    const flipIdx = chaos ? [2, 3, 4, 5] : [4, 5];
    for (const idx of flipIdx) {
      if (idx < slots.length && rng() < (chaos ? 0.75 : 0.85)) {
        slots[idx] = secSlots[idx % secSlots.length];
      }
    }
  }
  for (const famName of slots) {
    if (picked.length >= 6) break;
    const famKeys = TROLL_SLOT_FAMILIES[famName] || [];
    if (!famKeys.length) continue;
    const bit = famName.replace(/_/g, " ");
    injectFromKeys(famKeys, `😈 ${axisLabel.toLowerCase()} · ${bit}`);
  }

  // 4) Axis-key fill
  if (picked.length < 6) {
    const fillKeys = [...(TROLL_AXIS_KEYS[primary] || [])];
    for (const k of TROLL_AXIS_KEYS[secondary] || []) {
      if (!fillKeys.includes(k)) fillKeys.push(k);
    }
    for (let i = fillKeys.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [fillKeys[i], fillKeys[j]] = [fillKeys[j], fillKeys[i]];
    }
    for (const k of fillKeys) {
      if (picked.length >= 6) break;
      injectFromKeys([k], `😈 ${axisLabel.toLowerCase()} · fill`);
    }
  }

  // 5) Last-resort legal pool fill
  if (picked.length < 6) {
    const rest = pool
      .filter((it) => !seen.has(it.name) && trollPoolItemOk(it, god, role, primary))
      .sort(() => rng() - 0.5);
    const axisKeys = TROLL_AXIS_KEYS[primary] || [];
    for (const it of rest) {
      if (picked.length >= 6) break;
      const n = it.name.toLowerCase();
      if (
        primary !== "aa_clown" &&
        primary !== "active_toybox" &&
        primary !== "serrated_spin" &&
        primary !== "heal_battery" &&
        (role === "Support" || role === "Solo")
      ) {
        if ((it.item_type || "").toLowerCase() === "offensive" && !axisKeys.some((k) => n.includes(k)))
          continue;
      }
      it._trollWhy = `😈 ${axisLabel.toLowerCase()} · flex`;
      picked.push(it);
      seen.add(it.name);
    }
  }

  // 6) Flavor swap — never replace THE BIT signature
  const swaps = chaos ? 2 : 1;
  const swapKeys = [...(TROLL_AXIS_KEYS[primary] || []), ...(TROLL_AXIS_KEYS[secondary] || [])];
  for (let s = 0; s < swaps && picked.length >= 3; s++) {
    const fi = Math.floor(rng() * picked.length);
    if (picked[fi]._signature || (signatureName && picked[fi].name === signatureName)) continue;
    const alts = candidatesForKeys(swapKeys).filter((it) => !seen.has(it.name));
    if (!alts.length) break;
    const alt = pickWeighted(alts, 8);
    if (!alt) break;
    seen.delete(picked[fi].name);
    alt._trollWhy = `😈 ${axisLabel.toLowerCase()} · chaos swap`;
    picked[fi] = alt;
    seen.add(alt.name);
  }

  // Cheap-first buy order — keep signature flag on the correct item
  picked.sort((a, b) => (a.total_cost || 0) - (b.total_cost || 0));

  const starter = useAspect
    ? god.conquest_by_role_aspect?.[role]?.starter || getStarter(god, role)
    : getStarter(god, role);
  picked = picked.filter(
    (it) => itemAllowedForGod(it, god?.name) && !isRemovedOrUnavailableItem(it)
  );
  if (picked.length < 6) {
    for (const it of pool) {
      if (picked.length >= 6) break;
      if (seen.has(it.name) || !trollPoolItemOk(it, god, role, primary)) continue;
      it._trollWhy = it._trollWhy || `😈 ${axisLabel.toLowerCase()} · fill`;
      picked.push(it);
      seen.add(it.name);
    }
  }

  const items = picked.slice(0, 6).map((it) => ({
    name: it.name,
    cost: it.total_cost ?? it.cost,
    why: it._trollWhy || `😈 ${axisLabel.toLowerCase()}`,
    troll: true,
    slot: "troll",
    is_active: String(it.categories || "").toLowerCase().includes("active"),
    signature: !!(it._signature || (signatureName && it.name === signatureName)),
  }));

  const secLabel = TROLL_AXIS_LABELS[secondary] || secondary.replace(/_/g, " ");
  let monologue = `${title}. The bit: ${TROLL_BLURBS[primary] || "Be annoying on purpose."} Primary: ${axisLabel}; backup: ${secLabel}. Kit-aware troll for ${god.name} — not a ranked path with lipstick.`;
  if (signatureName) monologue += ` Signature item: ${signatureName}.`;
  if (aspect) monologue += ` Running ${aspect.name} because the bit is better.`;
  if (chaos) monologue += " Chaos mode: secondary axis stole some slots.";
  if (lockAxis) monologue += ` Bit locked: ${axisLabel}.`;

  return {
    title,
    primary,
    secondary,
    kind: "annoy",
    monologue,
    bit: TROLL_BLURBS[primary] || "",
    disclaimer: "TROLL / MEME — not ranked advice. Legal items, illegal vibes.",
    aspect,
    starter,
    items,
    baseline: baselineNames,
    signature_item: signatureName,
  };
}

const RANDOM_TROLL_TITLES = [
  "Legal Items, Illegal Vibes",
  "I Pressed Random And Hit Send",
  "Shop Lottery Winner",
  "This Was A Conscious Choice",
  "Ranked Dodge Simulator",
  "My Support Main Is Crying",
];

function buildTrueRandomPathJS(god, role, useAspect, rng) {
  // Shop lottery with hard gates only
  const pool = shopPoolForGod(god, { troll: true, role, primaryAxis: "active_toybox" }).filter(
    (it) => {
      const dtype = (god.primary_damage_type || "").toLowerCase();
      const str = itemStat(it, "str");
      const int = itemStat(it, "int");
      const itype = (it.item_type || "").toLowerCase();
      if (dtype === "physical" && int > str + 25 && itype === "offensive") return false;
      if (dtype === "magical" && str > int + 25 && itype === "offensive") return false;
      return true;
    }
  );
  // Shuffle
  const shuffled = pool.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const picked = [];
  const seen = new Set();
  let actives = 0;
  // God-salted order so same seed ≠ identical lottery for every magical god
  const gHash = hashStr(god.name || "x");
  shuffled.sort(
    (a, b) =>
      rng() -
      0.5 +
      ((hashStr(a.name) + gHash) % 97) * 0.01 -
      ((hashStr(b.name) + gHash) % 97) * 0.01 +
      ((b.total_cost || 0) - (a.total_cost || 0)) * 0.0001
  );
  for (const it of shuffled) {
    if (picked.length >= 6) break;
    if (seen.has(it.name)) continue;
    const isAct =
      it.is_active_item || String(it.categories || "").toLowerCase().includes("active");
    if (isAct && actives >= 2) continue;
    it._trollWhy = "😈 shop lottery";
    picked.push(it);
    seen.add(it.name);
    if (isAct) actives++;
  }
  // Cheap-first order so it still reads as a buy path
  picked.sort((a, b) => (a.total_cost || 0) - (b.total_cost || 0));
  const title = RANDOM_TROLL_TITLES[Math.floor(rng() * RANDOM_TROLL_TITLES.length)];
  const aspect = useAspect && (god.aspects || [])[0] ? god.aspects[0] : null;
  const starter = useAspect
    ? god.conquest_by_role_aspect?.[role]?.starter || getStarter(god, role)
    : getStarter(god, role);
  const baselineNames = useAspect
    ? (god.conquest_by_role_aspect?.[role]?.items || []).map((i) => i.name)
    : getBaselinePath(god, role);
  const items = picked.slice(0, 6).map((it) => ({
    name: it.name,
    cost: it.total_cost ?? it.cost,
    why: it._trollWhy || "😈 shop lottery",
    troll: true,
    slot: "troll",
    is_active: String(it.categories || "").toLowerCase().includes("active"),
  }));
  let monologue = `${title}. Six legal shop items, zero tryhard intent. Gates still apply (no removed shop, no stolen acorns, no pure cross-type cores). ${god.name} · ${role}.`;
  if (aspect) monologue += ` Aspect: ${aspect.name} for style points.`;
  return {
    title,
    primary: "true_random",
    secondary: "lottery",
    kind: "random",
    monologue,
    disclaimer: "TROLL / MEME — true random shop lottery. Not ranked advice.",
    aspect,
    starter,
    items,
    baseline: baselineNames,
  };
}

function buildTrollPathJS(god, role, useAspect, chaos, opts = {}) {
  const seed = opts.seed != null ? opts.seed : pickRandomSeed();
  const rng = mulberry32(seed);
  let kind = opts.kind || "annoy"; // annoy | maxstat | random | surprise
  let maxStatKey = opts.maxStatKey || null;

  if (kind === "lottery") kind = "random";
  if (kind === "surprise") {
    const r = rng();
    // ~40% annoy / 35% maxstat / 25% random — all modes show up with purpose
    kind = r < 0.4 ? "annoy" : r < 0.75 ? "maxstat" : "random";
  }
  if (kind === "random") {
    const path = buildTrueRandomPathJS(god, role, useAspect, rng);
    path.seed = seed;
    path.kind = "random";
    return attachMemeSkills(path, god, role);
  }
  if (kind === "maxstat") {
    if (!maxStatKey || maxStatKey === "random" || !MAX_STAT_MODES[maxStatKey]) {
      maxStatKey = MAX_STAT_KEYS[Math.floor(rng() * MAX_STAT_KEYS.length)];
    }
    const path = buildMaxStatPathJS(god, role, useAspect, maxStatKey, rng);
    if (path) {
      path.seed = seed;
      path.kind = "maxstat";
      return attachMemeSkills(path, god, role);
    }
    kind = "annoy";
  }
  const path = buildAnnoyPathJS(god, role, useAspect, chaos, rng, {
    lockAxis: opts.lockAxis || null,
  });
  path.seed = seed;
  path.kind = "annoy";
  return attachMemeSkills(path, god, role);
}

function randomGodFromPool() {
  const gods = state.gods || [];
  if (!gods.length) return null;
  return gods[Math.floor(Math.random() * gods.length)];
}

function randomRole() {
  const roles = ["Support", "Solo", "Jungle", "Mid", "Carry"];
  return roles[Math.floor(Math.random() * roles.length)];
}

function syncTrollModeUi() {
  const mode = $("#troll-mode")?.value || "annoy";
  const wrap = $("#troll-maxstat-wrap");
  if (wrap) wrap.hidden = mode !== "maxstat";
  const chaosWrap = $("#troll-chaos-wrap");
  // Chaos is for kit-annoy; lottery/maxstat ignore it
  if (chaosWrap) chaosWrap.hidden = mode === "random" || mode === "maxstat";
}

function trollSkillLineHtml(t) {
  if (!t?.skill_order) return "";
  return `<div class="skill-order-line" title="${escapeAttr(
    [
      t.skill_note || "",
      t.skill_names
        ? `1=${t.skill_names["1"] || "?"} · 2=${t.skill_names["2"] || "?"} · 3=${
            t.skill_names["3"] || "?"
          } · 4=${t.skill_names["4"] || "Ult"}`
        : "",
    ]
      .filter(Boolean)
      .join(" — ")
  )}">
    <span class="tag-skill">Skills</span>
    <code class="skill-order-seq">${escapeHtml(t.skill_order)}</code>
    ${
      t.skill_priority
        ? `<span class="muted skill-priority">max ${escapeHtml(t.skill_priority)}</span>`
        : ""
    }
  </div>`;
}

function trollRelicsLineHtml(t) {
  const names = (t?.relics || []).map((r) => (typeof r === "string" ? r : r?.name)).filter(Boolean);
  if (!names.length) return "";
  return `<div class="muted gbc-relics">Relics: ${names.map(escapeHtml).join(", ")}</div>`;
}

function setTrollHeroCtasVisible(show) {
  const hero = $("#troll-hero-ctas");
  if (hero) hero.hidden = !show;
}

function runTrollFromForm({ updateHash = true, seed = null, lockAxis = null } = {}) {
  const god = findGodByName($("#troll-god")?.value);
  const role = $("#troll-role")?.value || "Support";
  const useAspect = !!$("#troll-aspect")?.checked;
  const chaos = !!$("#troll-chaos")?.checked;
  let kind = $("#troll-mode")?.value || "annoy";
  let maxStatKey = $("#troll-maxstat")?.value || "random";
  const box = $("#troll-result");
  if (!box) return;
  if (!god) {
    setTrollHeroCtasVisible(true);
    box.innerHTML = emptyHud(
      "Pick a god",
      "Surprise me · Full random · Draft a troll team — or type a god and Generate."
    );
    return;
  }

  // Lock bit on re-roll: new seed, same primary axis (annoy only)
  let locked =
    lockAxis && TROLL_AXIS_LABELS[lockAxis]
      ? lockAxis
      : null;
  if (
    !locked &&
    $("#troll-lock-axis")?.checked &&
    trollRollState?.primary &&
    TROLL_AXIS_LABELS[trollRollState.primary] &&
    (kind === "annoy" || kind === "surprise")
  ) {
    locked = trollRollState.primary;
  }

  const rollSeed = seed != null ? seed : pickRandomSeed();
  const t = buildTrollPathJS(god, role, useAspect, chaos, {
    seed: rollSeed,
    kind,
    maxStatKey,
    lockAxis: locked,
  });

  const resolvedKind = t.kind || kind;
  const resolvedMax =
    resolvedKind === "maxstat" ? t.primary : maxStatKey !== "random" ? maxStatKey : null;

  trollRollState = {
    seed: rollSeed,
    kind: resolvedKind,
    maxStatKey: resolvedMax,
    primary: t.primary,
    secondary: t.secondary,
    god: god.name,
    role,
    aspect: useAspect,
    chaos,
    lockedAxis: locked || null,
    party: false,
  };

  const kindLabel =
    t.kind === "maxstat" ? "max stat" : t.kind === "random" ? "true random" : "annoy";
  const primaryPretty =
    t.kind === "maxstat"
      ? `Max ${t.stat_label || t.primary}`
      : t.kind === "random"
        ? "Shop lottery"
        : TROLL_AXIS_LABELS[t.primary] || String(t.primary || "").replace(/_/g, " ");
  const secondaryPretty =
    t.secondary && t.secondary !== "max_stat" && t.secondary !== "lottery"
      ? TROLL_AXIS_LABELS[t.secondary] || String(t.secondary).replace(/_/g, " ")
      : null;
  const bitLine =
    t.kind === "annoy"
      ? t.bit || TROLL_BLURBS[t.primary] || ""
      : t.kind === "maxstat"
        ? MAX_STAT_MODES[t.primary]?.blurb || "Pure greed — stack one number."
        : "Six legal shop items, zero tryhard intent.";
  const sigItem = t.signature_item || (t.items || []).find((it) => it.signature)?.name || null;
  const seedHex = (rollSeed >>> 0).toString(16);
  const flags = buildTrollFlags({
    aspect: useAspect,
    chaos,
    kind: resolvedKind,
    maxStatKey: resolvedKind === "maxstat" ? t.primary : null,
    seed: rollSeed,
    lockedAxis: locked,
  });
  const deeplink = `#troll/${encodeURIComponent(god.name)}/${encodeURIComponent(role)}/${
    flags.join(",") || "base"
  }`;
  const shareData = {
    mode: "troll",
    god: god.name,
    role,
    title: t.title,
    subtitle: `${god.name} · ${role}${t.aspect ? ` · ${t.aspect.name}` : ""} · troll`,
    why: t.monologue || t.disclaimer || "",
    starter: t.starter?.name || "",
    items: itemsForShare(t.items),
    tags: ["TROLL", kindLabel.toUpperCase(), primaryPretty, secondaryPretty].filter(Boolean),
    footerLeft: "TROLL / MEME — NOT RANKED",
    aspect: useAspect,
    chaos,
    kind: resolvedKind,
    maxStatKey: resolvedKind === "maxstat" ? t.primary : null,
    seed: rollSeed,
    lockedAxis: locked,
    primary: t.primary,
    deeplink,
  };
  const statLine =
    t.kind === "maxstat" && t.stat_total != null
      ? `<div class="troll-stat-total">Greed total: <strong>${escapeHtml(fmt(t.stat_total, 0))} ${escapeHtml(
          t.stat_unit || ""
        )}</strong> <span class="muted">(${escapeHtml(t.stat_label || "")})</span></div>`
      : "";
  const baselineNote =
    t.baseline?.length
      ? `<details class="troll-baseline"><summary class="muted">What tryhards build vs this nonsense</summary><p class="muted">${t.baseline
          .map(escapeHtml)
          .join(" → ")}</p></details>`
      : "";
  const axisClass =
    t.kind === "annoy" ? `troll-axis-${t.primary || "unkillable"}` : `troll-kind-${t.kind}`;

  setTrollHeroCtasVisible(false);
  box.innerHTML = `
    <article class="card build-card god-build-card is-troll troll-wanted ${roleClass(role)} ${axisClass}">
      <span class="hud-br bl" aria-hidden="true"></span><span class="hud-br br" aria-hidden="true"></span>
      <div class="troll-wanted-banner">WANTED — MEME PATH</div>
      <header class="gbc-head troll-wanted-head">
        <h3 class="troll-wanted-title">😈 ${escapeHtml(t.title)}</h3>
        <div class="muted gbc-meta">${escapeHtml(god.name)} · ${escapeHtml(role)}</div>
      </header>
      <div class="troll-seed-row">
        <button type="button" class="troll-seed-chip" data-seed-copy="${escapeAttr(seedHex)}" title="Copy seed">
          seed <code>r${escapeHtml(seedHex)}</code>
        </button>
        ${
          locked
            ? `<span class="pill troll-lock-pill" title="Bit locked on re-roll">🔒 ${escapeHtml(
                TROLL_AXIS_LABELS[locked] || locked
              )}</span>`
            : ""
        }
      </div>
      <div class="build-meta troll-meta troll-axis-stripe ${axisClass}">
        <span class="pill troll-pill">TROLL</span>
        <span class="pill hot troll-kind-pill">${escapeHtml(kindLabel)}</span>
        <span class="pill troll-axis-pill" title="Primary bit">${escapeHtml(primaryPretty)}</span>
        ${
          secondaryPretty
            ? `<span class="pill troll-axis-pill is-secondary" title="Backup bit">${escapeHtml(
                secondaryPretty
              )}</span>`
            : ""
        }
        ${t.aspect ? `<span class="pill aspect">${escapeHtml(t.aspect.name)}</span>` : ""}
      </div>
      <p class="troll-bit troll-bit-prominent"><span class="troll-bit-label">The bit</span> ${escapeHtml(
        bitLine
      )}${
        sigItem
          ? ` <span class="troll-sig-item">· signature: <strong>${escapeHtml(sigItem)}</strong></span>`
          : ""
      }</p>
      <p class="aspect-blurb troll-blurb">${escapeHtml(t.disclaimer)}</p>
      <p class="why">${escapeHtml(t.monologue)}</p>
      ${statLine}
      <div class="starter-line"><span class="tag-start">Starter</span> ${escapeHtml(
        t.starter?.name || "—"
      )}</div>
      ${trollSkillLineHtml(t)}
      ${loadoutRail(t.items)}
      <ol class="buy-list">
        ${t.items.map((it, i) => buyRow(it, i + 1)).join("")}
      </ol>
      ${trollRelicsLineHtml(t)}
      ${baselineNote}
      <div class="troll-reroll-row">
        <button type="button" class="btn-secondary" id="troll-reroll">🎲 Re-roll bit</button>
        <span class="muted">${
          locked ? "New seed, same bit" : "Same god/role/mode — new random path"
        }</span>
      </div>
      ${trustLine("meme only — not ranked advice")}
      ${shareBar(shareData)}
    </article>
  `;
  $("#troll-reroll")?.addEventListener("click", () =>
    runTrollFromForm({
      updateHash: true,
      lockAxis: $("#troll-lock-axis")?.checked ? trollRollState.primary : null,
    })
  );
  if (updateHash) syncHashFromUi("troll");
}

function runTrollParty({ seed = null, updateHash = true } = {}) {
  const box = $("#troll-result");
  if (!box) return;
  const gods = state.gods || [];
  if (gods.length < 5) {
    box.innerHTML = emptyHud("Need more gods", "Load data first, then draft a troll team.");
    return;
  }
  const partySeed = seed != null ? seed >>> 0 : pickRandomSeed();
  const rng = mulberry32(partySeed);
  const roles = ["Support", "Solo", "Jungle", "Mid", "Carry"];
  const used = new Set();
  const members = [];
  const useAspect = !!$("#troll-aspect")?.checked;
  const chaos = !!$("#troll-chaos")?.checked;

  for (const role of roles) {
    let god = null;
    for (let tries = 0; tries < 40; tries++) {
      const g = gods[Math.floor(rng() * gods.length)];
      if (g && !used.has(g.name)) {
        god = g;
        break;
      }
    }
    if (!god) {
      god = gods.find((g) => !used.has(g.name)) || gods[0];
    }
    used.add(god.name);
    const memberSeed = (partySeed ^ hashStr(role + god.name)) >>> 0;
    const path = buildTrollPathJS(god, role, useAspect, chaos, {
      seed: memberSeed,
      kind: "annoy",
    });
    members.push({ god, role, path, seed: memberSeed });
  }

  trollRollState = {
    seed: partySeed,
    kind: "annoy",
    maxStatKey: null,
    primary: null,
    secondary: null,
    god: null,
    role: null,
    aspect: useAspect,
    chaos,
    lockedAxis: null,
    party: true,
  };

  const seedHex = (partySeed >>> 0).toString(16);
  const deeplink = `#troll/party/r${seedHex}`;
  const shareData = {
    mode: "troll",
    party: true,
    seed: partySeed,
    title: "Troll team draft",
    subtitle: `5-man meme lobby · seed r${seedHex}`,
    why: "One seed, five roles of chaos. Not ranked advice.",
    items: [],
    tags: ["TROLL", "PARTY", `r${seedHex}`],
    footerLeft: "TROLL / MEME — NOT RANKED",
    deeplink,
  };

  const cards = members
    .map(({ god, role, path }) => {
      const axis =
        TROLL_AXIS_LABELS[path.primary] || String(path.primary || "").replace(/_/g, " ");
      const axisClass = `troll-axis-${path.primary || "unkillable"}`;
      const items = (path.items || [])
        .slice(0, 6)
        .map((it) => escapeHtml(it.name))
        .join(" · ");
      const skillShort = path.skill_priority || path.skill_order?.split("/").slice(0, 6).join("/") || "";
      return `<article class="troll-party-card card ${roleClass(role)} ${axisClass}">
        <header>
          <h4>${escapeHtml(god.name)} <span class="muted">· ${escapeHtml(role)}</span></h4>
          <div class="pill troll-axis-pill">${escapeHtml(axis)}</div>
        </header>
        <p class="troll-party-title">${escapeHtml(path.title)}</p>
        <div class="starter-line"><span class="tag-start">Start</span> ${escapeHtml(
          path.starter?.name || "—"
        )}</div>
        <p class="troll-party-items muted">${items}</p>
        ${
          skillShort
            ? `<div class="skill-order-line"><span class="tag-skill">Skills</span><code class="skill-order-seq">${escapeHtml(
                skillShort
              )}</code></div>`
            : ""
        }
      </article>`;
    })
    .join("");

  setTrollHeroCtasVisible(false);
  box.innerHTML = `
    <div class="troll-party-wrap">
      <header class="troll-party-head">
        <h3>👥 Troll team draft</h3>
        <button type="button" class="troll-seed-chip" data-seed-copy="${escapeAttr(
          seedHex
        )}" title="Copy party seed">seed <code>r${escapeHtml(seedHex)}</code></button>
      </header>
      <p class="muted">Shared seed · distinct gods · annoy paths. Share the link so the lobby matches.</p>
      <div class="troll-party-grid">${cards}</div>
      <div class="troll-reroll-row">
        <button type="button" class="btn-secondary" id="troll-party-reroll">🎲 Re-draft team</button>
      </div>
      ${trustLine("meme only — not ranked advice")}
      ${shareBar(shareData)}
    </div>
  `;
  $("#troll-party-reroll")?.addEventListener("click", () =>
    runTrollParty({ updateHash: true })
  );
  if (updateHash) syncHashFromUi("troll");
}

function runTrollFullRandom() {
  const g = randomGodFromPool();
  if (!g) return;
  if ($("#troll-god")) $("#troll-god").value = g.name;
  if ($("#troll-role")) $("#troll-role").value = randomRole();
  const modes = ["annoy", "maxstat", "random", "surprise"];
  if ($("#troll-mode")) {
    $("#troll-mode").value = modes[Math.floor(Math.random() * modes.length)];
    syncTrollModeUi();
  }
  if ($("#troll-maxstat")) $("#troll-maxstat").value = "random";
  if ($("#troll-chaos")) $("#troll-chaos").checked = Math.random() < 0.35;
  if ($("#troll-aspect")) $("#troll-aspect").checked = Math.random() < 0.7;
  runTrollFromForm({ updateHash: true });
}

function runTrollSurpriseCta() {
  if ($("#troll-mode")) {
    $("#troll-mode").value = "surprise";
    syncTrollModeUi();
  }
  if (!findGodByName($("#troll-god")?.value)) {
    const g = randomGodFromPool();
    if (g && $("#troll-god")) $("#troll-god").value = g.name;
  }
  if ($("#troll-role") && !$("#troll-role").value) $("#troll-role").value = randomRole();
  runTrollFromForm({ updateHash: true });
}

function setupTroll() {
  const box = $("#troll-result");
  if (box && !box.innerHTML.trim()) {
    setTrollHeroCtasVisible(true);
    box.innerHTML = emptyHud(
      "Troll path standby",
      "Surprise me · Full random · Draft a troll team — or pick a god and Generate. Shared links replay the same seed."
    );
  }
  syncTrollModeUi();
  $("#troll-mode")?.addEventListener("change", syncTrollModeUi);
  $("#troll-run")?.addEventListener("click", () => runTrollFromForm({ updateHash: true }));
  $("#troll-rand-god")?.addEventListener("click", () => {
    const g = randomGodFromPool();
    if (g && $("#troll-god")) {
      $("#troll-god").value = g.name;
      runTrollFromForm({ updateHash: true });
    }
  });
  $("#troll-rand-role")?.addEventListener("click", () => {
    if ($("#troll-role")) {
      $("#troll-role").value = randomRole();
      if (findGodByName($("#troll-god")?.value)) runTrollFromForm({ updateHash: true });
    }
  });
  $("#troll-full-random")?.addEventListener("click", () => runTrollFullRandom());
  $("#troll-full-random-cta")?.addEventListener("click", () => runTrollFullRandom());
  $("#troll-surprise-cta")?.addEventListener("click", () => runTrollSurpriseCta());
  $("#troll-party")?.addEventListener("click", () => runTrollParty({ updateHash: true }));
  $("#troll-party-cta")?.addEventListener("click", () => runTrollParty({ updateHash: true }));

  document.addEventListener("click", (e) => {
    const chip = e.target.closest?.("[data-seed-copy]");
    if (!chip) return;
    e.preventDefault();
    const hex = chip.getAttribute("data-seed-copy") || "";
    copyText(`r${hex}`, "Seed copied");
  });
}

function runCounterFromForm({ updateHash = true } = {}) {
  const you = findGodByName($("#ctr-you")?.value);
  const role = $("#ctr-role")?.value || "Support";
  const threatEl = $("#ctr-threat");
  const resultEl = $("#ctr-result");
  if (!threatEl || !resultEl) return;

  if (!you) {
    threatEl.innerHTML = "";
    resultEl.innerHTML = emptyHud("Set your god", "Type your god above, tap role, then add enemies (2 letters + Enter).");
    return;
  }
  if (!counterState.enemies.length) {
    threatEl.innerHTML = "";
    resultEl.innerHTML = emptyHud(
      "Add enemies",
      "Type 2 letters → tap a match · Enter · or Ctrl+V a full lobby. Path builds after 1 enemy."
    );
    return;
  }

  const enemyGods = counterState.enemies.map(findGodByName).filter(Boolean);
  const allyGods = counterState.allies.map(findGodByName).filter(Boolean);
  const threat = analyzeEnemyTeamJS(enemyGods);
  const allies = analyzeAllyTeamJS(allyGods);
  if (allies.need_peel_adc && (role === "Support" || role === "Solo")) {
    threat.need_anti_crit = true;
    threat.need_anti_as = true;
    threat.need_peel_adc = true;
  }
  if (allies.need_peel_mage) threat.need_peel_mage = true;
  const allReasons = [...(threat.reasons || []), ...(allies.reasons || [])];
  threat.reasons = allReasons;
  threat.summary = allReasons.slice(0, 3).join(" · ");

  // Compact threat strip (no tall meters during draft)
  const tags = [];
  if (threat.need_anti_crit) tags.push("anti-crit");
  if (threat.need_mprot) tags.push("mprot");
  if (threat.need_pprot) tags.push("pprot");
  if (threat.need_antiheal) tags.push("antiheal");
  if (threat.need_magi) tags.push("anti-CC");
  if (allies.need_peel_adc) tags.push("peel ADC");
  threatEl.innerHTML = `
    <div class="ctr-threat-compact">
      <span class="ctr-threat-sum">${escapeHtml(threat.summary || "Lobby read")}</span>
      <span class="ctr-threat-tags">${tags.map((t) => `<span class="pill">${escapeHtml(t)}</span>`).join("")}</span>
      <span class="muted ctr-threat-mix">M${fmt(threat.magical_count, 0)} · P${fmt(threat.physical_count, 0)}</span>
    </div>
  `;

  const baselineItems = getBaselineItems(you, role);
  const baselineNames = baselineItems.map((i) => i.name);
  const path = markPathDiffs(baselineItems, injectCounterCores(baselineNames, threat, role));
  const kitStarter = getStarter(you, role);
  const lobbyStarter = pickCounterStarter(you, role, threat);

  const vsList = enemyGods.map((g) => g.name);
  const allyList = allyGods.map((g) => g.name);
  const vs = vsList.join(", ");
  const shareData = {
    mode: "counter",
    god: you.name,
    role,
    enemies: vsList,
    allies: allyList,
    title: `${you.name} · ${role} · counter`,
    subtitle: `vs ${vs}${allyList.length ? ` · with ${allyList.join(", ")}` : ""}`,
    why: threat.summary || "",
    starter: lobbyStarter?.name || "",
    items: itemsForShare(path),
    tags: [
      "counter",
      threat.need_anti_crit ? "anti-crit" : null,
      threat.need_mprot ? "mprot" : null,
      threat.need_antiheal ? "antiheal" : null,
      threat.need_magi ? "anti-CC" : null,
      allies.need_peel_adc ? "peel ADC" : null,
    ].filter(Boolean),
    footerLeft: "COUNTER PATH · LOBBY INTEL",
    deeplink: deeplinkForShare({
      mode: "counter",
      god: you.name,
      role,
      enemies: vsList,
      allies: allyList,
    }),
  };

  const copyTxt = copyPathText(lobbyStarter?.name, path, you.name, `${role} counter`);
  const swapNames = path.filter((p) => p.is_diff).map((p) => p.name);
  // Draft-first: big buy list only; kit compare buried
  resultEl.innerHTML = `
    <article class="card build-card god-build-card simple-build ctr-buy-now ${roleClass(role)}">
      <header class="gbc-head ctr-buy-head">
        <h3>BUY NOW · ${escapeHtml(you.name)} ${escapeHtml(role)}</h3>
        <div class="muted gbc-meta">vs ${vsList.map(escapeHtml).join(" · ")}</div>
      </header>
      <div class="starter-line ctr-starter-big">
        <span class="tag-start">Starter</span>
        <strong>${escapeHtml(lobbyStarter?.name || "—")}</strong>
        ${
          kitStarter?.name && lobbyStarter?.name && kitStarter.name !== lobbyStarter.name
            ? `<span class="muted"> (was ${escapeHtml(kitStarter.name)})</span>`
            : ""
        }
      </div>
      ${loadoutRail(path)}
      <ol class="buy-list ctr-buy-list">
        ${path.map((it, i) => buyRow(it, i + 1)).join("")}
      </ol>
      ${
        swapNames.length
          ? `<p class="ctr-swaps muted">Lobby swaps: <strong>${swapNames.map(escapeHtml).join(", ")}</strong></p>`
          : ""
      }
      <div class="card-actions ctr-actions-tight">
        <button type="button" class="btn-primary btn-copy-path" data-copy-path="${escapeAttr(copyTxt)}">Copy list</button>
        ${shareBar(shareData)}
      </div>
      <details class="ctr-compare-details">
        <summary class="muted">Kit path vs lobby (full compare)</summary>
        ${pathCompareHtml(baselineItems, path, kitStarter, lobbyStarter)}
        ${trustLine("kit path — not pure WR copy")}
      </details>
    </article>
  `;
  if (updateHash) syncHashFromUi("counter");
}

const ROLE_NAMES = ["Support", "Solo", "Jungle", "Mid", "Carry"];

/**
 * Parse free-text lobby into you / role / enemies / allies.
 * Draft-speed formats (all work):
 *   "Ymir Support vs Zeus Agni Susano Charon Ra"
 *   "Ymir Support vs Zeus, Agni, Susano, Charon, Ra"
 *   "Zeus Agni Susano Charon Ra"          (enemies only — uses saved You/Role)
 *   "me: Ymir role: Support | Zeus Agni"
 * Multi-word gods (The Morrigan, Cu Chulainn, Ah Puch) match longest-first.
 */
function parseLobbyPaste(raw) {
  let text = String(raw || "").trim();
  if (!text) return { you: null, role: null, enemies: [], allies: [], unknown: [] };

  let you = null;
  let role = null;
  let allyPart = "";
  let enemyPart = text;
  let leftOfVs = "";

  // Collapse newlines to spaces for one-shot paste from notes
  text = text.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();

  // Strip me:/you:/i am prefixes
  text = text.replace(/^(?:me|i(?:'?m)?|you|my\s*god)\s*[:\-]?\s*/i, "");

  // Explicit role: Support
  const roleEx = text.match(/\brole\s*[:\-]?\s*(support|solo|jungle|mid|carry)\b/i);
  if (roleEx) {
    role = ROLE_NAMES.find((r) => r.toLowerCase() === roleEx[1].toLowerCase()) || null;
    text = text.replace(roleEx[0], " ");
  }

  const vsIdx = text.search(/\bvs\.?\b|\bversus\b|\benemies?\b\s*[:\-]/i);
  const withIdx = text.search(/\b(?:with|allies?)\b\s*[:\-]/i);

  if (vsIdx >= 0) {
    leftOfVs = text.slice(0, vsIdx).trim();
    enemyPart = text.slice(vsIdx).replace(/^\s*(?:vs\.?|versus|enemies?)\b\s*[:\-]?\s*/i, "");
    if (withIdx > vsIdx) {
      const w = enemyPart.search(/\b(?:with|allies?)\b\s*[:\-]?\s*/i);
      if (w >= 0) {
        allyPart = enemyPart.slice(w).replace(/^\s*(?:with|allies?)\b\s*[:\-]?\s*/i, "");
        enemyPart = enemyPart.slice(0, w);
      }
    }
  } else if (withIdx >= 0) {
    allyPart = text.slice(withIdx).replace(/^\s*(?:with|allies?)\b\s*[:\-]?\s*/i, "");
    enemyPart = text.slice(0, withIdx);
  } else {
    enemyPart = text;
  }

  // Left of vs: "Ymir Support" / "Support Ymir" / "The Morrigan Mid"
  if (leftOfVs) {
    const roleWord = leftOfVs.match(/\b(support|solo|jungle|mid|carry)\b/i);
    if (roleWord) {
      role = role || ROLE_NAMES.find((r) => r.toLowerCase() === roleWord[1].toLowerCase()) || null;
    }
    const leftClean = leftOfVs.replace(/\b(support|solo|jungle|mid|carry)\b/gi, " ").trim();
    const y = extractGodsFromText(leftClean, { maxN: 1 });
    if (y.names[0]) you = y.names[0];
  }

  // Role word near vs without explicit left parse
  if (!role) {
    const m = text.match(/\b(support|solo|jungle|mid|carry)\b/i);
    if (m && vsIdx >= 0) {
      role = ROLE_NAMES.find((r) => r.toLowerCase() === m[1].toLowerCase()) || null;
    }
  }

  // Enemies-only paste (no vs): all tokens are enemies
  if (vsIdx < 0 && withIdx < 0) {
    const e = extractGodsFromText(text, { maxN: 5, skipName: you });
    return { you, role, enemies: e.names, allies: [], unknown: e.unknown };
  }

  const e = extractGodsFromText(enemyPart, { maxN: 5, skipName: you });
  const a = extractGodsFromText(allyPart, { maxN: 4, skipName: you });
  return {
    you,
    role,
    enemies: e.names,
    allies: a.names,
    unknown: [...e.unknown, ...a.unknown],
  };
}

function updateEnemyCount() {
  updateLobbyCount();
}

function updateLobbyCount() {
  const you = getYouName();
  const e = counterState.enemies.length;
  const a = counterState.allies.length;
  const el = $("#ctr-enemy-count");
  if (el) el.textContent = `(${e}/5)`;
  const line = $("#ctr-lobby-count");
  if (line) {
    line.textContent = `${you ? `Me: ${you}` : "Me empty"} · ${a}/4 allies · ${e}/5 enemies`;
  }
}

function applyLobbyParsed(parsed, { autoRun = true, toast = true } = {}) {
  if (parsed.you) {
    setYouName(parsed.you, { rebuild: false, save: true });
  }
  if (parsed.role && $("#ctr-role")) {
    $("#ctr-role").value = parsed.role;
    syncCtrRolePills(parsed.role);
    try {
      localStorage.setItem("ctr_role", parsed.role);
    } catch (_) {}
  }
  if (parsed.enemies?.length) {
    counterState.enemies = parsed.enemies.slice(0, 5);
  }
  if (parsed.allies?.length) {
    // Don't put "you" into allies
    const youN = (parsed.you || getYouName() || "").toLowerCase();
    counterState.allies = parsed.allies
      .filter((n) => n.toLowerCase() !== youN)
      .slice(0, 4);
  }
  renderYourTeam();
  renderEnemyPicks();
  updateLobbyCount();

  if (toast) {
    const note = [];
    if (parsed.you) note.push(`Me ${parsed.you}`);
    if (parsed.role) note.push(parsed.role);
    if (parsed.enemies?.length) note.push(`${parsed.enemies.length} enemies`);
    if (parsed.allies?.length) note.push(`${parsed.allies.length} allies`);
    if (parsed.unknown?.length) note.push(`? ${parsed.unknown.slice(0, 3).join(", ")}`);
    if (note.length) showToast(note.join(" · "));
  }

  const youOk = getYouName();
  if (autoRun && youOk && counterState.enemies.length) {
    runCounterFromForm({ updateHash: true });
    return true;
  }
  if (!routeState.suppressHash) syncHashFromUi("counter");
  if (autoRun && youOk && !counterState.enemies.length) {
    showToast("Add enemies (Me is set — fill enemy slots)");
  } else if (autoRun && !youOk && counterState.enemies.length) {
    showToast("Set Me (tap Me mode + type your god)");
  }
  return false;
}

/** Live chip preview under quick-paste while typing (no full rebuild). */
function updateQuickPreview(raw) {
  const el = $("#ctr-quick-preview");
  if (!el) return;
  const text = String(raw || "").trim();
  if (!text) {
    el.innerHTML = "";
    el.hidden = true;
    return;
  }
  const p = parseLobbyPaste(text);
  const you = p.you || $("#ctr-you")?.value || "";
  const role = p.role || $("#ctr-role")?.value || "";
  const bits = [];
  if (you) bits.push(`<span class="qp-you">${escapeHtml(you)}</span>`);
  if (role) bits.push(`<span class="qp-role">${escapeHtml(role)}</span>`);
  if (p.enemies.length) {
    bits.push(
      `<span class="qp-vs">vs</span> ` +
        p.enemies.map((n) => `<span class="qp-enemy">${escapeHtml(n)}</span>`).join(" ")
    );
  }
  if (p.unknown.length) {
    bits.push(
      `<span class="qp-unk" title="unmatched">? ${escapeHtml(p.unknown.slice(0, 4).join(" "))}</span>`
    );
  }
  if (!bits.length) {
    el.innerHTML = "";
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.innerHTML = bits.join(" ");
}

function syncCtrRolePills(role) {
  const active = role || $("#ctr-role")?.value || "Support";
  $$("#ctr-role-pills .role-pill").forEach((b) => {
    b.classList.toggle("active", b.dataset.role === active);
  });
  if ($("#ctr-role") && ROLE_NAMES.includes(active)) $("#ctr-role").value = active;
}

function getSlotMode() {
  return counterState.slotMode || "enemy";
}

function setSlotMode(mode) {
  const m = mode === "me" || mode === "ally" || mode === "enemy" ? mode : "enemy";
  counterState.slotMode = m;
  $$("#ctr-slot-mode .ctr-mode-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === m);
  });
  const addIn = $("#ctr-enemy-add");
  if (addIn) {
    addIn.placeholder =
      m === "me"
        ? "Type YOUR god → Enter (fills Me slot)"
        : m === "ally"
          ? "Type ally → Enter (fills Your team)"
          : "Type enemy → Enter (fills Enemy team)";
  }
}

/**
 * Place a god into Me / Ally / Enemy based on mode.
 * Auto: if Me empty and mode is enemy, still allow explicit enemy — user picks Me mode for self.
 * Smart default: if Me empty on first add with mode enemy, offer... no — use Me button.
 */
function placeGod(name, { mode = null, rebuild = true, toast = false } = {}) {
  const g = typeof name === "object" ? name : findGodByName(name);
  if (!g) return false;
  const slot = mode || getSlotMode();

  if (slot === "me") {
    setYouName(g.name, { rebuild, save: true });
    // After Me is set, auto-switch to enemy for draft speed
    setSlotMode("enemy");
    if (toast) showToast(`Me: ${g.name}`);
    return true;
  }

  if (slot === "ally") {
    if (g.name === getYouName()) {
      if (toast) showToast("That's you — already in Me");
      return false;
    }
    if (counterState.allies.includes(g.name)) return false;
    if (counterState.allies.length >= 4) {
      if (toast) showToast("Allies full (4)");
      return false;
    }
    if (counterState.enemies.includes(g.name)) {
      if (toast) showToast("Already on enemy team");
      return false;
    }
    counterState.allies.push(g.name);
    renderYourTeam();
    updateLobbyCount();
    if (rebuild && getYouName() && counterState.enemies.length) {
      runCounterFromForm({ updateHash: true });
    } else if (!routeState.suppressHash) {
      syncHashFromUi("counter");
    }
    return true;
  }

  // enemy
  if (g.name === getYouName()) {
    if (toast) showToast("That's Me — switch to Enemy for foes");
    return false;
  }
  if (counterState.enemies.includes(g.name)) return false;
  if (counterState.enemies.length >= 5) {
    if (toast) showToast("Enemy lobby full (5)");
    return false;
  }
  if (counterState.allies.includes(g.name)) {
    if (toast) showToast("Already an ally");
    return false;
  }
  counterState.enemies.push(g.name);
  renderEnemyPicks();
  updateLobbyCount();
  if (rebuild && getYouName() && counterState.enemies.length) {
    runCounterFromForm({ updateHash: true });
  } else if (!routeState.suppressHash) {
    syncHashFromUi("counter");
  }
  return true;
}

function addEnemyGod(name, opts = {}) {
  return placeGod(name, { ...opts, mode: opts.mode || "enemy" });
}

function hideTypeahead() {
  const box = $("#ctr-typeahead");
  if (box) {
    box.hidden = true;
    box.innerHTML = "";
  }
  counterState._ta = [];
  counterState._taIdx = 0;
}

function renderTypeahead(query) {
  const box = $("#ctr-typeahead");
  if (!box) return;
  const q = (query || "").trim();
  if (q.length < 1) {
    hideTypeahead();
    return;
  }
  // If it looks like multi-god paste, don't show typeahead
  if (/[,\n]|\bvs\b/i.test(q) || q.split(/\s+/).length > 3) {
    hideTypeahead();
    return;
  }
  const exclude = [
    ...counterState.enemies,
    ...counterState.allies,
    getYouName(),
  ].filter(Boolean);
  // Me mode: can re-pick any god for yourself
  const matches = matchGodsTypeahead(q, {
    limit: 8,
    exclude: getSlotMode() === "me" ? [] : exclude,
  });
  counterState._ta = matches;
  counterState._taIdx = 0;
  if (!matches.length) {
    hideTypeahead();
    return;
  }
  box.hidden = false;
  box.innerHTML = matches
    .map(
      (g, i) =>
        `<button type="button" class="ctr-ta-item${i === 0 ? " is-active" : ""}" data-god="${escapeAttr(
          g.name
        )}" role="option">${escapeHtml(g.name)}<span class="muted">${escapeHtml(
          (g.roles || []).slice(0, 2).join(" · ")
        )}</span></button>`
    )
    .join("");
  box.querySelectorAll(".ctr-ta-item").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault(); // keep focus on input
      placeGod(btn.dataset.god, { rebuild: true, toast: true });
      const addIn = $("#ctr-enemy-add");
      if (addIn) {
        addIn.value = "";
        addIn.focus();
      }
      hideTypeahead();
    });
  });
}

function setupCounter() {
  const list = $("#ctr-god-list");
  if (!list) return;
  _godNamesLongFirst = null;
  const names = [...(state.gods || [])].map((g) => g.name).sort();
  list.innerHTML = names.map((n) => `<option value="${escapeAttr(n)}"></option>`).join("");

  const pills = $("#ctr-role-pills");
  if (pills) {
    let saved = "Support";
    try {
      saved =
        localStorage.getItem("shared_role") ||
        localStorage.getItem("ctr_role") ||
        "Support";
    } catch (_) {}
    if (!ROLE_NAMES.includes(saved)) saved = "Support";
    pills.innerHTML = ROLE_NAMES.map(
      (r) =>
        `<button type="button" class="role-pill ${r === saved ? "active" : ""}" data-role="${r}">${r}</button>`
    ).join("");
    if ($("#ctr-role")) $("#ctr-role").value = saved;
    pills.querySelectorAll(".role-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const r = btn.dataset.role;
        syncCtrRolePills(r);
        syncSharedRole(r);
        // Also keep Builds role in sync when possible
        routeState.build?.setRole?.(r, { updateHash: false });
        if (findGodByName($("#ctr-you")?.value) && counterState.enemies.length) {
          runCounterFromForm({ updateHash: true });
        }
        updateBreadcrumbs("counter");
        $("#ctr-enemy-add")?.focus();
      });
    });
  }

  try {
    const savedYou = localStorage.getItem("ctr_you");
    if (savedYou && $("#ctr-you") && !$("#ctr-you").value) {
      const g = findGodByName(savedYou);
      if (g) $("#ctr-you").value = g.name;
    }
  } catch (_) {}

  // Slot mode: Me / Enemy / Ally — default Me if empty so first pick fills Your team
  counterState.slotMode = getYouName() ? "enemy" : "me";
  $$("#ctr-slot-mode .ctr-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      setSlotMode(btn.dataset.mode);
      $("#ctr-enemy-add")?.focus();
    });
  });
  setSlotMode(counterState.slotMode);

  renderYourTeam();
  renderEnemyPicks();
  updateLobbyCount();

  const resultEl = $("#ctr-result");
  if (resultEl && !resultEl.innerHTML.trim()) {
    resultEl.innerHTML = emptyHud(
      "Fill Me, then enemies",
      "Tap Me → type your god → Enter (fills Your team). Then Enemy mode for the other 5. Or paste: Ymir Support vs Zeus Agni…"
    );
  }

  const tryRebuild = () => {
    if (getYouName() && counterState.enemies.length) {
      runCounterFromForm({ updateHash: true });
    }
  };

  const consumeAddField = (raw) => {
    let text = String(raw || "").trim();
    if (!text) return false;

    // "me ymir" / "me: Ymir" quick force to Me slot
    const mePref = text.match(/^(?:me|i|you)\s*[:\-]?\s+(.+)$/i);
    if (mePref) {
      const g = findGodByName(mePref[1].trim()) || matchGodsTypeahead(mePref[1].trim(), { limit: 1 })[0];
      if (g) {
        placeGod(g, { mode: "me", rebuild: true, toast: true });
        return true;
      }
    }

    // Full lobby paste into add field
    if (/\bvs\b/i.test(text) || text.split(/[\s,]+/).filter(Boolean).length >= 3) {
      const parsed = parseLobbyPaste(text);
      if (parsed.enemies.length || parsed.you) {
        applyLobbyParsed(parsed, { autoRun: true, toast: true });
        setSlotMode(getYouName() ? "enemy" : "me");
        return true;
      }
    }
    const multi = extractGodsFromText(text, { maxN: 5 });
    if (multi.names.length > 1) {
      // Multi without "vs": if Me empty, first god = Me, rest = enemies
      let names = multi.names.slice();
      if (!getYouName() && names.length) {
        placeGod(names[0], { mode: "me", rebuild: false, toast: false });
        names = names.slice(1);
      }
      for (const n of names) placeGod(n, { mode: "enemy", rebuild: false });
      tryRebuild();
      updateLobbyCount();
      return true;
    }
    // Typeahead top pick or direct match → current slot mode
    const ta = counterState._ta || [];
    if (ta.length) {
      placeGod(ta[counterState._taIdx || 0], { rebuild: true, toast: true });
      return true;
    }
    const g = findGodByName(text);
    if (g) {
      // Smart: Me empty + mode enemy → still fill Me first so slot isn't stuck empty
      const mode = !getYouName() && getSlotMode() === "enemy" ? "me" : getSlotMode();
      placeGod(g, { mode, rebuild: true, toast: true });
      return true;
    }
    return false;
  };

  const addIn = $("#ctr-enemy-add");
  addIn?.addEventListener("input", () => {
    renderTypeahead(addIn.value);
  });
  addIn?.addEventListener("keydown", (e) => {
    const ta = counterState._ta || [];
    if (e.key === "ArrowDown" && ta.length) {
      e.preventDefault();
      counterState._taIdx = Math.min(ta.length - 1, (counterState._taIdx || 0) + 1);
      $$("#ctr-typeahead .ctr-ta-item").forEach((b, i) =>
        b.classList.toggle("is-active", i === counterState._taIdx)
      );
      return;
    }
    if (e.key === "ArrowUp" && ta.length) {
      e.preventDefault();
      counterState._taIdx = Math.max(0, (counterState._taIdx || 0) - 1);
      $$("#ctr-typeahead .ctr-ta-item").forEach((b, i) =>
        b.classList.toggle("is-active", i === counterState._taIdx)
      );
      return;
    }
    if (e.key === "Escape") {
      hideTypeahead();
      return;
    }
    if (e.key === "Enter" || e.key === "Tab") {
      if (!addIn.value.trim() && e.key === "Tab") return;
      e.preventDefault();
      if (consumeAddField(addIn.value)) {
        addIn.value = "";
        hideTypeahead();
      }
      return;
    }
    // Digit 1-8 picks typeahead row
    if (e.key >= "1" && e.key <= "8" && ta.length && !e.metaKey && !e.ctrlKey) {
      const idx = Number(e.key) - 1;
      if (ta[idx] && addIn.value.length > 0 && addIn.value.length <= 4) {
        e.preventDefault();
        placeGod(ta[idx], { rebuild: true, toast: true });
        addIn.value = "";
        hideTypeahead();
      }
    }
  });
  addIn?.addEventListener("paste", () => {
    setTimeout(() => {
      const raw = addIn.value.trim();
      if (!raw) return;
      if (consumeAddField(raw)) {
        addIn.value = "";
        hideTypeahead();
      }
    }, 0);
  });
  addIn?.addEventListener("blur", () => {
    setTimeout(hideTypeahead, 120);
  });

  // Ally add (advanced strip)
  $("#ctr-ally-add")?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const el = $("#ctr-ally-add");
    if (placeGod(el?.value, { mode: "ally", rebuild: true, toast: true })) {
      el.value = "";
    }
  });

  const runQuick = ({ quiet = false } = {}) => {
    const raw = ($("#ctr-quick")?.value || "").trim();
    updateQuickPreview(raw);
    if (!raw) {
      if (!quiet) showToast("Paste: You Role vs E1 E2 …");
      return;
    }
    const parsed = parseLobbyPaste(raw);
    if (!parsed.enemies.length && !parsed.you) {
      if (!quiet) showToast("Could not read lobby");
      return;
    }
    applyLobbyParsed(parsed, { autoRun: true, toast: !quiet });
  };
  $("#ctr-quick-go")?.addEventListener("click", () => runQuick({ quiet: false }));
  $("#ctr-quick")?.addEventListener("paste", () => setTimeout(() => runQuick({ quiet: false }), 0));
  $("#ctr-quick")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      runQuick({ quiet: false });
    }
  });

  $("#ctr-quick-clear")?.addEventListener("click", () => {
    if ($("#ctr-quick")) $("#ctr-quick").value = "";
    updateQuickPreview("");
    counterState.enemies = [];
    counterState.allies = [];
    // Keep Me + role for next lobby; only clear teams
    renderYourTeam();
    renderEnemyPicks();
    updateLobbyCount();
    hideTypeahead();
    setSlotMode(getYouName() ? "enemy" : "me");
    const threat = $("#ctr-threat");
    const result = $("#ctr-result");
    if (threat) threat.innerHTML = "";
    if (result) {
      result.innerHTML = emptyHud(
        "Lobby cleared",
        getYouName()
          ? `Me kept (${getYouName()}). Add enemies.`
          : "Tap Me → pick your god, then fill Enemy team."
      );
    }
    $("#ctr-enemy-add")?.focus();
  });

  $("#ctr-run")?.addEventListener("click", () => runCounterFromForm({ updateHash: true }));
  renderAllyPicks();
  updateEnemyCount();

  // Global paste while Counter tab is active (draft: copy from Discord/notes)
  if (!window.__ctrPasteBound) {
    window.__ctrPasteBound = true;
    document.addEventListener("paste", (e) => {
      const panel = $("#panel-counter");
      if (!panel || !panel.classList.contains("active")) return;
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return; // field handlers own it
      const text = e.clipboardData?.getData("text") || "";
      if (!text.trim() || text.trim().length < 2) return;
      e.preventDefault();
      const parsed = parseLobbyPaste(text);
      if (parsed.enemies.length || parsed.you) {
        applyLobbyParsed(parsed, { autoRun: true, toast: true });
        showToast("Lobby pasted");
      }
    });
  }
}

// Focus enemy-add when opening Counter
const _activateTabCounterFocus = activateTab;
activateTab = function (tab, opts) {
  const t = _activateTabCounterFocus(tab, opts);
  if (t === "counter") {
    queueMicrotask(() => {
      const you = $("#ctr-you");
      const add = $("#ctr-enemy-add");
      const focusEl = you && !you.value ? you : add;
      if (focusEl) {
        try {
          focusEl.focus({ preventScroll: true });
        } catch {
          focusEl.focus();
        }
      }
    });
  }
  return t;
};

async function main() {
  setupTabs();
  setupShareUi();
  setupHelp();
  const loading = $("#loading");
  try {
    await loadData();
    loading.style.display = "none";
    $("#app-main").style.display = "block";
    setupFeaturedBuilds();

    // Prefer the newest of meta / HTML shell / scraped (bundle.meta can lag a stamp-only push)
    const shellExported = $("#site-updated")?.getAttribute("data-exported-at") || "";
    const candidates = [
      state.meta?.exported_at,
      shellExported,
      state.meta?.scraped_at,
    ].filter(Boolean);
    const exported = candidates.sort().at(-1) || "";
    const fmtStamp = (iso) => {
      if (!iso) return "";
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso).slice(0, 19).replace("T", " ");
      // Local date + time so you know when your browser last got a refresh
      try {
        return d.toLocaleString(undefined, {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });
      } catch {
        return d.toISOString().replace("T", " ").slice(0, 19) + " UTC";
      }
    };
    const stamp = fmtStamp(exported);
    const patchLabel = (
      state.meta?.latest_patch ||
      $("#site-updated")?.getAttribute("data-latest-patch") ||
      ""
    ).replace(/^SMITE 2\s+/i, "");
    const patchDate = state.meta?.latest_patch_date || "";
    const patchBit = patchLabel
      ? ` · Patch data: <strong>${escapeHtml(patchLabel)}</strong>${
          patchDate ? ` (${escapeHtml(patchDate)})` : ""
        }`
      : "";
    const upd = $("#site-updated");
    if (upd) {
      upd.innerHTML = stamp
        ? `Last updated: <strong>${escapeHtml(stamp)}</strong>${patchBit}`
        : "Last updated: <strong>unknown</strong>";
      if (exported) {
        upd.title = `Export timestamp (UTC): ${String(exported)}`;
        upd.setAttribute("data-exported-at", String(exported));
      }
    }
    const cal = state.meta?.blend_calibration;
    const algoVer = state.meta?.build_algorithm?.version || "1.6.0";
    const calBit =
      cal?.holdout_mean_hit_rate != null
        ? `holdout ${(Number(cal.holdout_mean_hit_rate) * 100).toFixed(0)}%`
        : null;
    $("#meta-line").textContent = [
      `${(state.gods || []).length} gods`,
      `${(state.items || []).length} items`,
      stamp ? `updated ${stamp}` : "live data",
      `algo ${algoVer}`,
      calBit,
      "kit + patch + ranked WR",
    ]
      .filter(Boolean)
      .join(" · ");

    setupBuilds();
    setupCounter();
    setupTroll();
    setupGods();
    setupTiers();
    setupItems();
    setupMetaLab();
    setupAboutMomentum();
    renderEnemyPicks();
    setupRouting();
  } catch (err) {
    loading.innerHTML = `<div class="err"><strong>Failed to load data.</strong><br>${escapeHtml(
      err.message || err
    )}<br><br>
    <strong>Do not use jsDelivr for .html</strong> — it serves HTML as plain text.<br>
    Use the <code>standalone.html</code> link (raw.githack), desktop GUI, or
    <code>python -m http.server</code> in the docs folder.</div>`;
  }
}

main();
