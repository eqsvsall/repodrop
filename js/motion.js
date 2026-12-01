/* motion.js: gsap + scrolltrigger + lenis. kalau salah satu gagal dimuat, halaman tampil biasa. */
(function () {
  "use strict";
  const root = document.documentElement;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const bail = () => root.classList.remove("js");

  if (reduce || !window.gsap || !window.ScrollTrigger) return bail();

  try {
    const { gsap, ScrollTrigger } = window;
    gsap.registerPlugin(ScrollTrigger);

    /* ----- lenis ----- */
    let lenis = null;
    if (window.Lenis) {
      lenis = new window.Lenis({ lerp: 0.09, smoothWheel: true });
      lenis.on("scroll", ScrollTrigger.update);
      gsap.ticker.add((t) => lenis.raf(t * 1000));
      gsap.ticker.lagSmoothing(0);
    }
    const goTo = (sel) => {
      const t = document.querySelector(sel);
      if (!t) return;
      if (lenis) lenis.scrollTo(t, { offset: -8, duration: 1.2 });
      else t.scrollIntoView({ behavior: "smooth" });
    };
    document.querySelectorAll('a[href^="#"]').forEach((a) => {
      a.addEventListener("click", (e) => {
        const id = a.getAttribute("href");
        if (id.length > 1 && document.querySelector(id)) { e.preventDefault(); goTo(id); }
      });
    });
    const start = document.getElementById("start");
    if (start) start.addEventListener("click", () => setTimeout(() => goTo(start.dataset.scrollTo), 450));

    /* ----- judul muncul per kata ----- */
    function splitWords(h) {
      const label = h.textContent.replace(/\s+/g, " ").trim();
      h.setAttribute("aria-label", label);
      const frag = document.createDocumentFragment();
      const wrap = (node) => {
        const w = document.createElement("span");
        w.className = "w";
        w.setAttribute("aria-hidden", "true");
        const inner = document.createElement("span");
        inner.className = "wi";
        inner.appendChild(node);
        w.appendChild(inner);
        return w;
      };
      Array.from(h.childNodes).forEach((n) => {
        if (n.nodeType === 3) {
          n.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) frag.appendChild(document.createTextNode(" "));
            else frag.appendChild(wrap(document.createTextNode(part)));
          });
        } else {
          frag.appendChild(wrap(n.cloneNode(true)));
        }
      });
      h.textContent = "";
      h.appendChild(frag);
    }

    document.querySelectorAll(".split").forEach((h) => {
      splitWords(h);
      const words = h.querySelectorAll(".wi");
      const tl = gsap.timeline({
        scrollTrigger: { trigger: h, start: "top 88%", once: true },
      });
      tl.fromTo(words, { yPercent: 115, rotate: 5 }, { yPercent: 0, rotate: 0, duration: 0.9, ease: "power4.out", stagger: 0.09 });
      const mk = h.querySelector(".marker");
      if (mk) tl.to(mk, { "--mk": 1, duration: 0.7, ease: "power3.out" }, "-=0.2");
    });

    /* ----- parallax ----- */
    document.querySelectorAll("[data-parallax]").forEach((sec) => {
      sec.querySelectorAll("[data-speed]").forEach((n) => {
        const speed = parseFloat(n.dataset.speed) || 0;
        gsap.to(n, {
          yPercent: speed,
          ease: "none",
          scrollTrigger: { trigger: sec, start: "top bottom", end: "bottom top", scrub: true },
        });
      });
    });

    /* ----- kartu: masuk + hover ----- */
    const cards = gsap.utils.toArray(".card");
    if (cards.length) {
      gsap.fromTo(
        cards,
        { y: 70, opacity: 0, rotate: (i) => (i % 2 ? 3 : -3) },
        {
          y: 0, opacity: 1, rotate: 0, duration: 0.9, ease: "back.out(1.5)", stagger: 0.14,
          scrollTrigger: { trigger: ".cards", start: "top 82%", once: true },
        }
      );
    }
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (fine) {
      cards.forEach((c, i) => {
        const tilt = i % 2 ? 1.6 : -1.6;
        c.addEventListener("pointerenter", () => gsap.to(c, { y: -10, rotate: tilt, "--o": "14px", duration: 0.35, ease: "back.out(2.2)", overwrite: "auto" }));
        c.addEventListener("pointerleave", () => gsap.to(c, { y: 0, rotate: 0, "--o": "6px", duration: 0.5, ease: "power3.out", overwrite: "auto" }));
      });
    }

    /* ----- panel alat ----- */
    const panel = document.getElementById("panel");
    if (panel) {
      gsap.fromTo(panel, { y: 50, opacity: 0 }, { y: 0, opacity: 1, duration: 0.9, ease: "power3.out", scrollTrigger: { trigger: panel, start: "top 88%", once: true } });
    }

    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => ScrollTrigger.refresh());
  } catch (e) {
    console.error("motion gagal, halaman ditampilkan tanpa animasi", e);
    bail();
  }
})();
