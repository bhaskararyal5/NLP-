(() => {
  // When served by Flask we call the same origin; when index.html is opened as a file we use localhost.
  const API_URL = location.protocol.startsWith("http") ? "/predict" : "http://127.0.0.1:5000/predict";

  const ORDER = ["joy", "love", "surprise", "sadness", "fear", "anger"];
  const COLORS = {
    joy: "#f2b01e", surprise: "#1fb5a6", sadness: "#4b7bd1",
    anger: "#e0483c", fear: "#8466d6", love: "#e4639b", none: "#8a93aa",
  };
  const EXAMPLES = [
    "I feel so happy and grateful for everything today",
    "I feel so angry and irritated about this",
    "I feel terrified walking home alone at night",
    "I miss her so much and feel completely hopeless",
    "I feel so loved and cared for by my family",
    "I was shocked and amazed by the sudden news",
    "I feel nervous and anxious about tomorrow",
    "I feel so lonely and miserable tonight",
    "I feel delighted and cheerful this morning",
    "I feel tender and affectionate toward my friends",
    "I feel bitter and resentful about how they treated me",
    "I was stunned and astonished by what I saw",
  ];

  const $ = (id) => document.getElementById(id);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rgbOf = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgba = (hex, a) => `rgba(${rgbOf(hex).join(",")},${a})`;
  const pct = (p) => (p > 0 && p * 100 < 1 ? "<1%" : Math.round(p * 100) + "%");

  const input = $("input"), count = $("count"), clear = $("clear");
  const empty = $("empty"), output = $("output"), errorBox = $("error");
  const spread = $("spread"), list = $("scores"), wordsEl = $("words");
  const max = Number(document.body.dataset.max);

  let timer = null, histTimer = null, seq = 0;
  let last = null;      // latest API result
  let pinned = null;    // emotion the user selected to inspect

  /* ---------- animated numbers ---------- */
  function tween(el, to, fmt) {
    const from = el._v ?? 0;
    el._v = to;
    cancelAnimationFrame(el._raf);
    if (reduce || from === to) { el.textContent = fmt(to); return; }
    const t0 = performance.now(), ms = 550;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) el._raf = requestAnimationFrame(step);
    };
    el._raf = requestAnimationFrame(step);
  }

  /* ---------- build the six rows and segments once ---------- */
  const rows = {}, segs = {};
  ORDER.forEach((label) => {
    const seg = document.createElement("button");
    seg.type = "button"; seg.className = "seg";
    seg.style.background = COLORS[label];
    seg.style.flexGrow = 1;
    seg.addEventListener("click", () => pin(label));
    spread.appendChild(seg);
    segs[label] = seg;

    const li = document.createElement("li");
    li.innerHTML =
      `<button type="button" class="row"><span class="dot"></span><span class="name"></span>` +
      `<span class="track"><span class="fill"></span></span><span class="pct"></span></button>`;
    const btn = li.querySelector(".row");
    btn.style.setProperty("--row-color", COLORS[label]);
    li.querySelector(".dot").style.background = COLORS[label];
    li.querySelector(".name").textContent = label;
    li.querySelector(".fill").style.background = COLORS[label];
    btn.addEventListener("click", () => pin(label));
    list.appendChild(li);
    rows[label] = li;
  });

  function pin(label) {
    pinned = pinned === label ? null : label;
    updateFocus();
  }

  function updateFocus() {
    if (!last) return;
    const f = pinned || last.emotion;
    spread.classList.toggle("has-focus", !!pinned);
    ORDER.forEach((l) => {
      const on = pinned === l;
      segs[l].setAttribute("aria-pressed", on);
      segs[l].setAttribute("aria-label", `${l}: ${pct(last.map[l])}. Select to see the words pointing to it.`);
      rows[l].querySelector(".row").setAttribute("aria-pressed", on);
    });
    $("focusName").textContent = f;
    renderWords(f);
  }

  /* ---------- word highlighting ---------- */
  function renderWords(f) {
    const vals = last.words.filter((w) => w.contrib).map((w) => Math.abs(w.contrib[f]));
    const top = Math.max(...vals, 1e-6);
    wordsEl.innerHTML = "";
    last.words.forEach((w) => {
      const s = document.createElement("span");
      s.className = "w"; s.tabIndex = 0; s.textContent = w.word;
      if (!w.contrib) {
        s.classList.add(w.kind);
        s.dataset.tip = w.kind === "skipped" ? "Common word, ignored" : "Not in the model's vocabulary";
      } else {
        const c = w.contrib[f], strength = Math.abs(c) / top;
        if (c >= 0) {
          s.style.background = rgba(COLORS[f], 0.1 + 0.5 * strength);
          s.dataset.tip = `Points to ${f} (+${c.toFixed(2)})`;
        } else {
          s.classList.add("neg");
          s.dataset.tip = `Points away from ${f} (${c.toFixed(2)})`;
        }
      }
      wordsEl.appendChild(s);
      wordsEl.appendChild(document.createTextNode(" "));
    });
  }

  /* ---------- smooth reordering of rows ---------- */
  function reorder(sorted) {
    const before = new Map(ORDER.map((l) => [l, rows[l].getBoundingClientRect().top]));
    sorted.forEach((l, i) => { rows[l].style.order = i; });
    if (reduce) return;
    ORDER.forEach((l) => {
      const dy = before.get(l) - rows[l].getBoundingClientRect().top;
      if (dy) rows[l].animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }],
        { duration: 450, easing: "cubic-bezier(.2,.7,.2,1)" });
    });
  }

  /* ---------- render ---------- */
  function show(state) {
    empty.hidden = state !== "empty";
    output.hidden = state !== "result";
    errorBox.hidden = state !== "error";
    if (state !== "result") { document.body.dataset.emotion = "none"; mood.set("none"); }
  }

  function render(r) {
    r.map = Object.fromEntries(r.scores.map((s) => [s.label, s.score]));
    const changed = !last || last.emotion !== r.emotion;
    last = r;
    show("result");
    document.body.dataset.emotion = r.emotion;
    mood.set(r.emotion);

    const em = $("emotion");
    em.textContent = r.emotion;
    if (changed && !reduce) { em.classList.remove("swap"); void em.offsetWidth; em.classList.add("swap"); }
    tween($("confidence"), r.confidence, (v) => pct(v) + " confident");
    $("unsure").hidden = !r.uncertain;

    ORDER.forEach((l) => {
      const p = r.map[l];
      segs[l].style.flexGrow = Math.max(p, 0.004);
      rows[l].querySelector(".fill").style.width = p * 100 + "%";
      tween(rows[l].querySelector(".pct"), p, pct);
      rows[l].classList.toggle("top", l === r.emotion);
    });
    reorder(r.scores.map((s) => s.label));
    updateFocus();

    clearTimeout(histTimer);
    const snapshot = input.value.trim();
    histTimer = setTimeout(() => { if (input.value.trim() === snapshot) pushHistory(snapshot, r); }, 1500);
  }

  async function analyze() {
    const text = input.value.trim();
    if (!text) return show("empty");
    const mine = ++seq;
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (mine !== seq) return; // a newer request superseded this one
      if (!res.ok) {
        errorBox.textContent = data.error || "Something went wrong. Try again.";
        last = null;
        return show("error");
      }
      render(data);
    } catch {
      if (mine !== seq) return;
      errorBox.textContent = "Can't reach the server. Check that the app is still running, then try again.";
      last = null;
      show("error");
    }
  }

  /* ---------- history (kept in this browser) ---------- */
  const recentWrap = $("recentWrap"), recentList = $("recent");
  const loadHist = () => { try { return JSON.parse(localStorage.getItem("emotionHistory")) || []; } catch { return []; } };
  const saveHist = (h) => { try { localStorage.setItem("emotionHistory", JSON.stringify(h)); } catch {} };

  function pushHistory(text, r) {
    const h = loadHist().filter((x) => x.text !== text);
    h.unshift({ text, emotion: r.emotion, confidence: r.confidence });
    saveHist(h.slice(0, 6));
    renderHistory();
  }

  function renderHistory() {
    const h = loadHist();
    recentWrap.hidden = !h.length;
    recentList.innerHTML = "";
    h.forEach((item) => {
      const li = document.createElement("li");
      li.innerHTML = `<button type="button"><span class="dot"></span><span class="rt"></span><span class="re"></span></button>`;
      li.querySelector(".dot").style.background = COLORS[item.emotion] || COLORS.none;
      li.querySelector(".rt").textContent = item.text;
      li.querySelector(".re").textContent = `${item.emotion} · ${pct(item.confidence)}`;
      li.querySelector("button").addEventListener("click", () => setText(item.text));
      recentList.appendChild(li);
    });
  }

  $("clearRecent").addEventListener("click", () => { saveHist([]); renderHistory(); });

  /* ---------- input handling ---------- */
  function autosize() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight + 4, 320) + "px";
  }

  function onChange() {
    count.textContent = `${input.value.length} / ${max}`;
    clear.hidden = !input.value;
    autosize();
    clearTimeout(timer);
    if (!input.value.trim()) { seq++; last = null; pinned = null; return show("empty"); }
    timer = setTimeout(analyze, 350);
  }

  function setText(text) {
    input.value = text;
    onChange(); clearTimeout(timer); analyze(); input.focus();
  }

  input.addEventListener("input", onChange);
  clear.addEventListener("click", () => { input.value = ""; pinned = null; onChange(); input.focus(); });
  $("examples").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-text]");
    if (b) setText(b.dataset.text);
  });
  $("random").addEventListener("click", () => {
    let t; do { t = EXAMPLES[Math.floor(Math.random() * EXAMPLES.length)]; } while (t === input.value && EXAMPLES.length > 1);
    setText(t);
  });

  /* ---------- ambient mood canvas ---------- */
  const mood = (() => {
    const cv = $("mood"), ctx = cv.getContext("2d");
    // How the particles behave for each emotion.
    const BEHAVIOUR = {
      none:     { vy: -0.12, jit: 0.04, sway: 0.25, shape: "circle", size: [4, 10] },
      joy:      { vy: -0.95, jit: 0.15, sway: 0.7,  shape: "circle", size: [6, 15] },
      sadness:  { vy:  0.7,  jit: 0.02, sway: 0.12, shape: "drop",   size: [5, 11] },
      anger:    { vy: -0.3,  jit: 1.2,  sway: 0,    shape: "tri",    size: [6, 15] },
      fear:     { vy:  0,    jit: 0.9,  sway: 0,    shape: "circle", size: [2, 6], flicker: true },
      love:     { vy: -0.5,  jit: 0.05, sway: 0.9,  shape: "heart",  size: [8, 17] },
      surprise: { vy:  0,    jit: 0,    sway: 0,    shape: "ring",   size: [4, 14], radial: true },
    };
    let W = 0, H = 0, parts = [], target = "none", cur = rgbOf(COLORS.none);
    let mouse = { x: -999, y: -999 }, prev = 0;

    function resize() {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      W = innerWidth; H = innerHeight;
      cv.width = W * dpr; cv.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = W < 600 ? 26 : 48;
      while (parts.length < n) parts.push({ x: Math.random() * W, y: Math.random() * H, r: Math.random(), ph: Math.random() * 6.28, ix: 0, iy: 0 });
      parts.length = n;
    }

    function heart(x, y, s) {
      ctx.beginPath();
      ctx.moveTo(x, y + s * 0.4);
      ctx.bezierCurveTo(x - s * 1.1, y - s * 0.2, x - s * 0.6, y - s * 0.95, x, y - s * 0.4);
      ctx.bezierCurveTo(x + s * 0.6, y - s * 0.95, x + s * 1.1, y - s * 0.2, x, y + s * 0.4);
      ctx.fill();
    }

    function draw(p, b, s, t) {
      switch (b.shape) {
        case "drop": ctx.beginPath(); ctx.ellipse(p.x, p.y, s * 0.55, s * 1.1, 0, 0, 6.283); ctx.fill(); break;
        case "tri": {
          const a = p.ph + t * 0.003;
          ctx.beginPath();
          for (let i = 0; i < 3; i++) { const an = a + i * 2.094; ctx[i ? "lineTo" : "moveTo"](p.x + Math.cos(an) * s, p.y + Math.sin(an) * s); }
          ctx.fill(); break;
        }
        case "heart": heart(p.x, p.y, s); break;
        case "ring": ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, 6.283); ctx.stroke(); break;
        default: ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, 6.283); ctx.fill();
      }
    }

    function frame(now) {
      const k = Math.min(now - prev, 50) / 16.7; prev = now;
      const tc = rgbOf(COLORS[target]);
      for (let i = 0; i < 3; i++) cur[i] += (tc[i] - cur[i]) * 0.06 * k;
      const b = BEHAVIOUR[target];
      ctx.clearRect(0, 0, W, H);
      const col = `${cur[0] | 0},${cur[1] | 0},${cur[2] | 0}`;
      ctx.lineWidth = 2;
      parts.forEach((p) => {
        let vx = Math.sin(now * 0.0008 + p.ph) * b.sway, vy = b.vy * (0.6 + p.r * 0.8);
        if (b.radial) { const dx = p.x - W / 2, dy = p.y - H / 2, d = Math.hypot(dx, dy) || 1; vx = (dx / d) * 0.9; vy = (dy / d) * 0.9; }
        p.x += (vx + (Math.random() - 0.5) * b.jit) * k + p.ix;
        p.y += (vy + (Math.random() - 0.5) * b.jit) * k + p.iy;
        p.ix *= 0.93; p.iy *= 0.93;
        // push away from the cursor
        const mx = p.x - mouse.x, my = p.y - mouse.y, md = Math.hypot(mx, my);
        if (md < 130) { p.x += (mx / (md || 1)) * (130 - md) * 0.04; p.y += (my / (md || 1)) * (130 - md) * 0.04; }
        // wrap around the edges
        if (p.x < -30) p.x = W + 30; if (p.x > W + 30) p.x = -30;
        if (p.y < -30) p.y = H + 30; if (p.y > H + 30) p.y = -30;
        if (b.radial && Math.hypot(p.x - W / 2, p.y - H / 2) > Math.hypot(W, H) / 2) { p.x = W / 2 + (Math.random() - 0.5) * 60; p.y = H / 2 + (Math.random() - 0.5) * 60; }
        const alpha = (b.flicker ? 0.12 + Math.random() * 0.2 : 0.26) * (0.6 + p.r * 0.4);
        ctx.fillStyle = `rgba(${col},${alpha})`; ctx.strokeStyle = `rgba(${col},${alpha * 1.6})`;
        draw(p, b, b.size[0] + (b.size[1] - b.size[0]) * p.r, now);
      });
      requestAnimationFrame(frame);
    }

    resize();
    addEventListener("resize", resize);
    addEventListener("pointermove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
    addEventListener("pointerleave", () => { mouse.x = mouse.y = -999; });
    if (reduce) cv.hidden = true; else requestAnimationFrame((t) => { prev = t; frame(t); });

    return {
      set(emotion) {
        if (emotion === target) return;
        target = BEHAVIOUR[emotion] ? emotion : "none";
        parts.forEach((p) => { const a = Math.random() * 6.283, f = 2 + Math.random() * 4; p.ix = Math.cos(a) * f; p.iy = Math.sin(a) * f; }); // a little burst
      },
    };
  })();

  renderHistory();
  autosize();
})();
