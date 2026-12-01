/* app.js: antarmuka. zip dibuka di browser, commit lewat gh.js */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const el = {
    drop: $("drop"), zip: $("zip"), title: $("dropTitle"), summary: $("summary"),
    token: $("token"), remember: $("remember"), repo: $("repo"), branch: $("branch"),
    folder: $("folder"), msg: $("msg"), strip: $("strip"), replace: $("replace"), create: $("create"),
    commit: $("commit"), prog: $("prog"), status: $("status"), result: $("result"), toast: $("toast"),
  };
  const GH = window.GH;

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
    del(k) { try { localStorage.removeItem(k); } catch (_) {} },
  };
  const checked = (e) => (e && typeof e.checked === "boolean" ? e.checked : !!(e && e.hasAttribute("checked")));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => (n < 1024 ? n + " b" : n < 1048576 ? (n / 1024).toFixed(1) + " kb" : (n / 1048576).toFixed(1) + " mb");

  let zip = null;
  let zipName = "";
  let busy = false;

  /* ---------- nilai tersimpan ---------- */
  const savedToken = store.get("bongkar.token");
  if (savedToken) {
    el.token.value = savedToken;
    if (el.remember) el.remember.checked = true;
  }
  ["repo", "branch", "folder"].forEach((k) => { const v = store.get("bongkar." + k); if (v) el[k].value = v; });

  /* ---------- status ---------- */
  function say(text, kind) {
    el.status.textContent = text || "";
    el.status.className = "status" + (kind ? " " + kind : "");
  }

  /* ---------- zip ---------- */
  async function loadZip(file) {
    say("");
    el.result.hidden = true;
    if (!file) return;
    if (!/\.zip$/i.test(file.name) && file.type.indexOf("zip") < 0) return say("file itu bukan zip", "err");
    try {
      el.title.textContent = "membuka zip...";
      zip = await window.JSZip.loadAsync(file);
      zipName = file.name;
      el.title.textContent = file.name;
      el.drop.classList.add("has");
      refreshPlan();
    } catch (e) {
      zip = null;
      el.drop.classList.remove("has");
      el.title.textContent = "taruh zip di sini";
      el.summary.hidden = true;
      say("zip tidak bisa dibuka, mungkin rusak atau berpassword", "err");
    }
  }

  function currentPlan() {
    if (!zip) return null;
    const entries = Object.values(zip.files).map((f) => ({
      name: f.name,
      dir: f.dir,
      size: (f._data && f._data.uncompressedSize) || 0,
    }));
    return GH.planFiles(entries, { stripTop: checked(el.strip), prefix: el.folder.value });
  }

  function refreshPlan() {
    const plan = currentPlan();
    if (!plan) return;
    const total = plan.files.reduce((a, f) => a + f.size, 0);
    const big = plan.files.filter((f) => f.size > GH.MAX_FILE);
    const mid = plan.files.filter((f) => f.size > GH.WARN_FILE && f.size <= GH.MAX_FILE);
    const preview = plan.files.slice(0, 6).map((f) => "<li>" + esc(f.path) + "</li>").join("");
    let html = "<div><b>" + plan.files.length + "</b> file" + (total ? " · " + fmt(total) : "") + "</div>";
    if (plan.stripped) html += "<div>folder luar <b>" + esc(plan.stripped) + "</b> dibuang</div>";
    if (plan.skipped.length) html += "<div>" + plan.skipped.length + " file dilewati (sampah, .git, atau tidak aman)</div>";
    if (big.length) html += '<div class="warn">' + big.length + " file lebih dari 100 mb, github akan menolak</div>";
    else if (mid.length) html += '<div class="warn">' + mid.length + " file lebih dari 50 mb, github memberi peringatan</div>";
    if (!plan.files.length) html += '<div class="warn">zip ini tidak berisi file yang bisa di-commit</div>';
    html += "<ul>" + preview + (plan.files.length > 6 ? "<li>dan " + (plan.files.length - 6) + " lainnya</li>" : "") + "</ul>";
    el.summary.innerHTML = html;
    el.summary.hidden = false;
  }

  el.zip.addEventListener("change", () => loadZip(el.zip.files[0]));
  ["dragenter", "dragover"].forEach((t) => el.drop.addEventListener(t, (e) => { e.preventDefault(); el.drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((t) => el.drop.addEventListener(t, (e) => { e.preventDefault(); el.drop.classList.remove("over"); }));
  el.drop.addEventListener("drop", (e) => loadZip(e.dataTransfer.files && e.dataTransfer.files[0]));
  el.folder.addEventListener("input", refreshPlan);
  if (el.strip) el.strip.addEventListener("change", refreshPlan);

  /* ---------- commit ---------- */
  function lock(v) {
    busy = v;
    el.commit.disabled = v;
  }

  async function run() {
    if (busy) return;
    el.result.hidden = true;
    const token = el.token.value.trim();
    const repo = GH.parseRepo(el.repo.value);
    if (!zip) return say("pilih zip dulu", "err");
    if (!token) return say("isi token github dulu", "err");
    if (!repo) return say("tulis repo dalam bentuk user/nama-repo", "err");
    const plan = currentPlan();
    if (!plan.files.length) return say("zip ini tidak berisi file yang bisa di-commit", "err");
    if (plan.files.some((f) => f.size > GH.MAX_FILE)) return say("ada file lebih dari 100 mb, github menolaknya", "err");

    // simpan pilihan
    if (checked(el.remember)) store.set("bongkar.token", token); else store.del("bongkar.token");
    store.set("bongkar.repo", el.repo.value.trim());
    store.set("bongkar.branch", el.branch.value.trim());
    store.set("bongkar.folder", el.folder.value.trim());

    lock(true);
    if (el.prog.reset) el.prog.reset();
    try {
      say("mengecek token...");
      const me = await GH.whoAmI(token);
      const author = { name: me.name, email: me.email };

      const files = plan.files.map((f) => ({
        path: f.path,
        read: async () => {
          const bytes = await zip.file(f.src).async("uint8array");
          if (bytes.length > GH.MAX_FILE) throw new GH.GHError(f.path + " lebih dari 100 mb, github menolaknya");
          return bytes;
        },
      }));

      const out = await GH.commitFiles({
        token,
        owner: repo.owner,
        repo: repo.repo,
        branch: el.branch.value.trim() || undefined,
        mode: checked(el.replace) ? "replace" : "add",
        message: el.msg.value.trim() || "upload dari zip",
        author,
        createRepo: checked(el.create),
        files,
        onProgress: (p) => {
          const v = p.phase === "blob" ? (p.done / p.total) * 0.88 : p.phase === "tree" ? 0.92 : p.phase === "commit" ? 0.96 : p.phase === "done" ? 1 : 0.02;
          if (el.prog.set) el.prog.set(v);
          if (p.phase === "blob") say("mengirim " + p.done + " dari " + p.total + " file");
          else if (p.phase !== "done") say(p.note);
        },
      });

      say("beres, " + out.count + " file masuk ke " + out.branch, "ok");
      el.result.href = out.commitUrl;
      el.result.hidden = false;
      if (el.commit.done) el.commit.done();
      if (el.toast && el.toast.show) el.toast.show("commit masuk");
    } catch (e) {
      if (el.prog.reset) el.prog.reset();
      say(e && e.message ? e.message : "gagal, coba lagi", "err");
    } finally {
      lock(false);
    }
  }

  el.commit.addEventListener("click", run);
  window.__bongkar = { run, loadZip, currentPlan }; // untuk pengujian
})();
