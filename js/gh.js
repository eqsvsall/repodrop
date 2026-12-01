/* gh.js: logika zip -> satu commit lewat GitHub REST API. tanpa DOM, bisa dites di node. */
(function (root) {
  "use strict";

  const API = "https://api.github.com";
  const WARN_FILE = 50 * 1024 * 1024; // github memperingatkan di 50 mb
  const MAX_FILE = 100 * 1024 * 1024; // github menolak di atas 100 mb

  class GHError extends Error {
    constructor(message, status, data) {
      super(message);
      this.name = "GHError";
      this.status = status || 0;
      this.data = data || null;
    }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const seg = (s) => s.split("/").map(encodeURIComponent).join("/");

  /* ---------- rencana file ---------- */

  function cleanPrefix(p) {
    return String(p || "")
      .replace(/\\/g, "/")
      .split("/")
      .map((s) => s.trim())
      .filter((s) => s && s !== ".")
      .join("/");
  }

  /**
   * entries: [{ name, dir, size }]
   * opts: { stripTop: boolean, prefix: string }
   * hasil: { files: [{ src, path, size }], skipped: [{ name, why }], stripped: string|null }
   */
  function planFiles(entries, opts) {
    const o = Object.assign({ stripTop: true, prefix: "" }, opts || {});
    const skipped = [];
    let list = [];

    for (const e of entries) {
      if (e.dir) continue;
      const name = String(e.name).replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
      const parts = name.split("/").filter(Boolean);
      if (!parts.length) continue;
      if (parts.includes("..")) {
        skipped.push({ name, why: "path tidak aman" });
        continue;
      }
      if (parts[0] === "__MACOSX" || parts.includes(".git")) {
        skipped.push({ name, why: parts.includes(".git") ? "folder .git" : "sampah macos" });
        continue;
      }
      const base = parts[parts.length - 1];
      if (base === ".DS_Store" || base === "Thumbs.db") {
        skipped.push({ name, why: "file sistem" });
        continue;
      }
      list.push({ src: e.name, parts, size: e.size || 0 });
    }

    let stripped = null;
    if (o.stripTop && list.length && list.every((f) => f.parts.length > 1 && f.parts[0] === list[0].parts[0])) {
      stripped = list[0].parts[0];
      list = list.map((f) => Object.assign({}, f, { parts: f.parts.slice(1) }));
    }

    const prefix = cleanPrefix(o.prefix);
    const seen = new Set();
    const files = [];
    for (const f of list) {
      const path = (prefix ? prefix + "/" : "") + f.parts.join("/");
      if (seen.has(path)) {
        skipped.push({ name: path, why: "nama ganda" });
        continue;
      }
      seen.add(path);
      files.push({ src: f.src, path, size: f.size });
    }
    return { files, skipped, stripped };
  }

  function parseRepo(input) {
    let s = String(input || "").trim();
    s = s.replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    const m = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/.exec(s);
    return m ? { owner: m[1], repo: m[2] } : null;
  }

  /* ---------- base64 ---------- */

  function toBase64(u8) {
    if (typeof Buffer !== "undefined" && typeof window === "undefined") return Buffer.from(u8).toString("base64");
    let bin = "";
    const CH = 0x8000;
    for (let i = 0; i < u8.length; i += CH) bin += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(bin);
  }

  /* ---------- http ---------- */

  function makeClient(token, fetchImpl) {
    const f = fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
    if (!f) throw new Error("fetch tidak tersedia");

    async function call(method, path, body, { okStatuses = [] } = {}) {
      let attempt = 0;
      for (;;) {
        let res;
        try {
          res = await f(API + path, {
            method,
            headers: {
              Accept: "application/vnd.github+json",
              Authorization: "Bearer " + token,
              "X-GitHub-Api-Version": "2022-11-28",
              ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
          });
        } catch (err) {
          if (attempt++ < 3) {
            await sleep(800 * attempt);
            continue;
          }
          throw new GHError("tidak bisa menghubungi github, cek koneksi", 0);
        }

        if (res.ok || okStatuses.includes(res.status)) {
          if (res.status === 204) return { status: 204, data: null };
          return { status: res.status, data: await res.json().catch(() => null) };
        }

        let data = null;
        try { data = await res.json(); } catch (_) {}
        const msg = (data && data.message) || res.statusText || "error";

        const retryAfter = Number(res.headers && res.headers.get && res.headers.get("retry-after"));
        const limited =
          res.status === 429 ||
          (res.status === 403 && /rate limit|abuse|secondary/i.test(msg));
        if ((limited || res.status >= 500) && attempt < 4) {
          attempt++;
          await sleep((retryAfter > 0 ? retryAfter * 1000 : 1500 * attempt) + 200);
          continue;
        }
        throw new GHError(humanError(res.status, msg), res.status, data);
      }
    }
    return call;
  }

  function humanError(status, msg) {
    if (status === 401) return "token ditolak github (salah, kedaluwarsa, atau dicabut)";
    if (status === 403 && /workflow/i.test(msg)) return "token belum punya izin workflows, padahal zip berisi .github/workflows";
    if (status === 403) return "token tidak punya izin untuk repo ini (" + msg + ")";
    if (status === 404) return "repo atau branch tidak ketemu, atau token tidak punya akses";
    if (status === 422) return "github menolak data: " + msg;
    return "github error " + status + ": " + msg;
  }

  /* ---------- commit ---------- */

  async function pool(items, limit, worker) {
    let i = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        await worker(items[idx], idx);
      }
    });
    await Promise.all(runners);
  }

  async function whoAmI(token, fetchImpl) {
    const call = makeClient(token, fetchImpl);
    const { data } = await call("GET", "/user");
    return {
      login: data.login,
      id: data.id,
      name: data.name || data.login,
      email: data.id + "+" + data.login + "@users.noreply.github.com",
    };
  }

  /**
   * opts: {
   *  token, owner, repo, branch?, mode: 'replace'|'add', message, author:{name,email},
   *  createRepo: boolean, files: [{ path, read: () => Promise<Uint8Array> }],
   *  onProgress?: ({phase, done, total, note}) => void, fetch?
   * }
   */
  async function commitFiles(opts) {
    const { token, owner, repo, mode = "replace", message, files, createRepo = false } = opts;
    const onProgress = opts.onProgress || (() => {});
    if (!files || !files.length) throw new GHError("tidak ada file untuk di-commit");
    const call = makeClient(token, opts.fetch);
    const R = "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo);

    // 1. repo
    onProgress({ phase: "repo", done: 0, total: 1, note: "cek repo" });
    let repoInfo;
    const found = await call("GET", R, undefined, { okStatuses: [404] });
    if (found.status === 404) {
      if (!createRepo) throw new GHError("repo " + owner + "/" + repo + " belum ada. centang opsi buat repo baru.", 404);
      const me = await call("GET", "/user");
      const own = me.data.login.toLowerCase() === owner.toLowerCase();
      const created = await call("POST", own ? "/user/repos" : "/orgs/" + encodeURIComponent(owner) + "/repos", {
        name: repo,
        private: true,
        auto_init: true,
      });
      repoInfo = created.data;
      await sleep(1200); // beri waktu github menyiapkan branch awal
    } else {
      repoInfo = found.data;
    }
    const branch = (opts.branch || repoInfo.default_branch || "main").trim();

    // 2. ujung branch
    let head = null;
    let isNewBranch = false;
    let ref = await call("GET", R + "/git/ref/heads/" + seg(branch), undefined, { okStatuses: [404, 409] });
    if (ref.status === 409) {
      // repo kosong: buat commit awal supaya git data api bisa dipakai
      await call("PUT", R + "/contents/.gitkeep", {
        message: "init",
        content: "",
        branch,
        ...(opts.author ? { author: opts.author, committer: opts.author } : {}),
      });
      ref = await call("GET", R + "/git/ref/heads/" + seg(branch));
    }
    if (ref.status === 404) {
      const def = repoInfo.default_branch;
      const base = await call("GET", R + "/git/ref/heads/" + seg(def));
      head = base.data.object.sha;
      isNewBranch = true;
    } else {
      head = ref.data.object.sha;
    }

    // 3. blob
    const total = files.length;
    let done = 0;
    const entries = new Array(total);
    onProgress({ phase: "blob", done: 0, total, note: "mengirim file" });
    await pool(files, 4, async (f, i) => {
      const bytes = await f.read();
      const { data } = await call("POST", R + "/git/blobs", { content: toBase64(bytes), encoding: "base64" });
      entries[i] = { path: f.path, mode: "100644", type: "blob", sha: data.sha };
      done++;
      onProgress({ phase: "blob", done, total, note: f.path });
    });

    // 4. tree
    onProgress({ phase: "tree", done: total, total, note: "menyusun tree" });
    const treeBody = { tree: entries };
    if (mode === "add") {
      const c = await call("GET", R + "/git/commits/" + head);
      treeBody.base_tree = c.data.tree.sha;
    }
    const tree = await call("POST", R + "/git/trees", treeBody);

    // 5. commit
    onProgress({ phase: "commit", done: total, total, note: "membuat commit" });
    const now = new Date().toISOString();
    const author = opts.author ? { ...opts.author, date: now } : undefined;
    const commit = await call("POST", R + "/git/commits", {
      message: message || "upload dari zip",
      tree: tree.data.sha,
      parents: [head],
      ...(author ? { author, committer: author } : {}),
    });

    // 6. ref
    if (isNewBranch) {
      await call("POST", R + "/git/refs", { ref: "refs/heads/" + branch, sha: commit.data.sha });
    } else {
      await call("PATCH", R + "/git/refs/heads/" + seg(branch), { sha: commit.data.sha });
    }
    onProgress({ phase: "done", done: total, total, note: "selesai" });

    return {
      sha: commit.data.sha,
      commitUrl: commit.data.html_url || "https://github.com/" + owner + "/" + repo + "/commit/" + commit.data.sha,
      repoUrl: "https://github.com/" + owner + "/" + repo,
      branch,
      count: total,
    };
  }

  const api = { planFiles, parseRepo, commitFiles, whoAmI, toBase64, GHError, WARN_FILE, MAX_FILE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GH = api;
})(typeof window !== "undefined" ? window : globalThis);
