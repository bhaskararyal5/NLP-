(() => {
  const API_URL = "http://127.0.0.1:5000"; // change if your API runs elsewhere
  const COLORS = {
    joy: "#f2b01e", surprise: "#1fb5a6", sadness: "#4b7bd1",
    anger: "#e0483c", fear: "#8466d6", love: "#e4639b",
  };
  const $ = (id) => document.getElementById(id);
  const input = $("input"), count = $("count"), clear = $("clear");
  const empty = $("empty"), output = $("output"), errorBox = $("error");
  const max = Number(document.body.dataset.max);

  let timer = null, seq = 0;

  const pct = (p) => (p * 100 < 1 && p > 0 ? "<1%" : Math.round(p * 100) + "%");

  function show(state) {
    empty.hidden = state !== "empty";
    output.hidden = state !== "result";
    errorBox.hidden = state !== "error";
    if (state !== "result") document.body.dataset.emotion = "none";
  }

  function render(r) {
    document.body.dataset.emotion = r.emotion;
    $("emotion").textContent = r.emotion;
    $("confidence").textContent = pct(r.confidence) + " confident";
    $("unsure").hidden = !r.uncertain;
    $("cleaned").textContent = r.cleaned;

    const spread = $("spread"), list = $("scores");
    spread.innerHTML = ""; list.innerHTML = "";
    r.scores.forEach((s, i) => {
      const seg = document.createElement("div");
      seg.className = "seg";
      seg.style.flexGrow = Math.max(s.score, 0.004);
      seg.style.background = COLORS[s.label] || "#8a93aa";
      seg.title = `${s.label}: ${pct(s.score)}`;
      spread.appendChild(seg);

      const li = document.createElement("li");
      if (i === 0) li.className = "top";
      li.innerHTML =
        `<span class="dot"></span><span class="name"></span>` +
        `<span class="track"><span class="fill"></span></span><span class="pct"></span>`;
      li.querySelector(".dot").style.background = COLORS[s.label] || "#8a93aa";
      li.querySelector(".name").textContent = s.label;
      li.querySelector(".fill").style.background = COLORS[s.label] || "#8a93aa";
      li.querySelector(".pct").textContent = pct(s.score);
      list.appendChild(li);
      requestAnimationFrame(() => (li.querySelector(".fill").style.width = s.score * 100 + "%"));
    });
    show("result");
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
        return show("error");
      }
      render(data);
    } catch {
      if (mine !== seq) return;
      errorBox.textContent = "Can't reach the server. Check that the app is still running, then try again.";
      show("error");
    }
  }

  function onChange() {
    count.textContent = `${input.value.length} / ${max}`;
    clear.hidden = !input.value;
    clearTimeout(timer);
    if (!input.value.trim()) { seq++; return show("empty"); }
    timer = setTimeout(analyze, 350);
  }

  input.addEventListener("input", onChange);
  clear.addEventListener("click", () => { input.value = ""; onChange(); input.focus(); });
  $("examples").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-text]");
    if (!b) return;
    input.value = b.dataset.text;
    onChange(); clearTimeout(timer); analyze(); input.focus();
  });
})();
