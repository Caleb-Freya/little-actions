/**
 * Little Actions — 私聊小动作前端引擎（零依赖，原生 DOM + Web Animations API）
 * 用法：const la = LittleActions.init({ logEl, headerEl, composerEl, getSelfAvatar, getPeerAvatar, getPeerName, onSend, onToast });
 */
window.LittleActions = (() => {
  function init(opts = {}) {
    const logEl = opts.logEl || document.body;
    const composerEl = opts.composerEl || null;
    const headerEl = opts.headerEl || null;
    const isActive = opts.isActive || (() => true);
    const getPeerName = opts.getPeerName || (() => "对方");
    const getSelfAvatar = opts.getSelfAvatar || (() => "");
    const getPeerAvatar = opts.getPeerAvatar || (() => "");
    const onSend = opts.onSend || (async () => {});
    const onToast = opts.onToast || (() => {});

    const badge = document.createElement("button");
    badge.type = "button";
    badge.className = "la-badge";
    badge.hidden = true;
    if (headerEl) headerEl.prepend(badge);

    const menu = document.createElement("div");
    menu.className = "la-menu";
    menu.hidden = true;
    menu.setAttribute("role", "menu");
    document.body.append(menu);

    let handState = null;
    let combo = null;
    let lastTap = null;
    let holdTimer = 0;
    let down = null;
    let _ovSrc = null;
    let _ovDst = null;

    function tap() {
      try { navigator.vibrate?.(12); } catch (_) {}
    }

    function bump(el, cls) {
      if (!el) return;
      el.classList.remove(cls);
      void el.offsetWidth;
      el.classList.add(cls);
      el.addEventListener("animationend", () => el.classList.remove(cls), { once: true });
    }

    function visible(el) {
      if (!el) return false;
      const b = el.getBoundingClientRect();
      const top = headerEl ? headerEl.getBoundingClientRect().bottom : 0;
      const bottom = composerEl ? composerEl.getBoundingClientRect().top : innerHeight;
      return b.bottom > top + 4 && b.top < bottom - 4;
    }

    function lastAv(self) {
      const sel = self ? ".message.self:not(.is-typing) .bubble-avatar" : ".message:not(.self):not(.is-typing) .bubble-avatar";
      const all = logEl.querySelectorAll(sel);
      for (let i = all.length - 1; i >= 0; i--) {
        if (visible(all[i])) return all[i];
      }
      return all.length ? all[all.length - 1] : null;
    }

    function ghost(self, show) {
      const g = document.createElement("div");
      g.className = "la-ghost" + (show ? " la-ghost-show" : "");
      const img = document.createElement("img");
      img.src = self ? getSelfAvatar() : getPeerAvatar();
      g.append(img);
      const y = (composerEl ? composerEl.getBoundingClientRect().top : innerHeight) - 56;
      g.style.top = y + "px";
      g.style[self ? "right" : "left"] = "14px";
      document.body.append(g);
      setTimeout(() => g.remove(), 2500);
      return g;
    }

    const avOf = (self, show) => (_ovSrc || _ovDst)
      ? ((self ? _ovSrc : _ovDst) || ghost(self, show))
      : (lastAv(self) || ghost(self, show));

    function emoji(ch, x, y, cls = "") {
      const e = document.createElement("div");
      e.className = "la-emoji " + cls;
      e.textContent = ch;
      e.style.left = x + "px";
      e.style.top = y + "px";
      document.body.append(e);
      return e;
    }

    function heart(x, y) {
      const h = document.createElement("div");
      h.className = "la-float-heart";
      h.textContent = "❤️";
      h.style.left = x + "px";
      h.style.top = y + "px";
      document.body.append(h);
      setTimeout(() => h.remove(), 1200);
    }

    function kissFly(fromSelf) {
      const from = avOf(fromSelf, true), to = avOf(!fromSelf, true);
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
      const fly = from.cloneNode(true);
      fly.className = "la-fly";
      Object.assign(fly.style, { left: a.left + "px", top: a.top + "px", width: a.width + "px", height: a.height + "px" });
      document.body.append(fly);
      from.style.visibility = "hidden";
      const dx = b.left - a.left + (fromSelf ? b.width * 0.55 : -b.width * 0.55);
      const dy = b.top - a.top;
      const go = fly.animate([
        { transform: "translate(0,0) scale(1)" },
        { transform: `translate(${dx}px,${dy}px) scale(1.06)`, offset: 0.38 },
        { transform: `translate(${dx * 0.97}px,${dy}px) rotate(${fromSelf ? 6 : -6}deg) scale(1.06)`, offset: 0.5 },
        { transform: `translate(${dx}px,${dy}px) scale(1.06)`, offset: 0.66 },
        { transform: "translate(0,0) scale(1)" }
      ], { duration: 1900, easing: "cubic-bezier(.45,.05,.3,1)" });
      setTimeout(() => {
        bump(to, "la-pop");
        heart(b.left + b.width / 2 + (fromSelf ? b.width * 0.25 : -b.width * 0.25), b.top - 4);
        tap();
      }, 760);
      go.onfinish = go.oncancel = () => { fly.remove(); from.style.visibility = ""; };
    }

    function bouquet(toSelf) {
      const to = avOf(toSelf, true), b = to.getBoundingClientRect();
      const f = document.createElement("div");
      f.className = "la-bouquet";
      f.textContent = "💐";
      f.style.top = Math.min(b.bottom + 2, innerHeight - 80) + "px";
      f.style.left = Math.max(8, Math.min(innerWidth - 64, b.left + b.width / 2 - 24)) + "px";
      document.body.append(f);
      bump(to, "la-pop");
      tap();
      setTimeout(() => f.remove(), 3300);
    }

    function bomb(fromSelf) {
      const from = avOf(fromSelf, true), to = avOf(!fromSelf, true);
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
      const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      const bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const bm = emoji("💣", ax, ay);
      const arc = bm.animate([
        { transform: "translate(-50%,-50%) rotate(0)" },
        { transform: `translate(calc(-50% + ${(bx - ax) / 2}px),calc(-50% + ${(by - ay) / 2 - 80}px)) rotate(200deg)`, offset: 0.5 },
        { transform: `translate(calc(-50% + ${bx - ax}px),calc(-50% + ${by - ay}px)) rotate(400deg)` }
      ], { duration: 600, easing: "ease-in" });
      arc.onfinish = () => {
        bm.remove();
        tap();
        const boom = emoji("💥", bx, by, "la-boom");
        setTimeout(() => boom.remove(), 600);
        const fly = to.cloneNode(true);
        fly.className = "la-fly";
        Object.assign(fly.style, { left: b.left + "px", top: b.top + "px", width: b.width + "px", height: b.height + "px" });
        document.body.append(fly);
        to.style.visibility = "hidden";
        let x = b.left, y = b.top, vx = (fromSelf ? -1 : 1) * (6 + Math.random() * 4), vy = -(8 + Math.random() * 4), rot = 0;
        const t0 = performance.now(), W = innerWidth - b.width, H = innerHeight - b.height;
        (function step(now) {
          x += vx; y += vy; vy += 0.35; rot += vx * 2.2;
          if (x < 0 || x > W) { vx = -vx * 0.9; x = Math.max(0, Math.min(W, x)); }
          if (y < 0 || y > H) { vy = -vy * 0.85; y = Math.max(0, Math.min(H, y)); }
          fly.style.transform = `translate(${x - b.left}px,${y - b.top}px) rotate(${rot}deg)`;
          if (now - t0 < 1800) return requestAnimationFrame(step);
          const back = fly.animate([{ transform: fly.style.transform }, { transform: "translate(0,0) rotate(0)" }], { duration: 480, easing: "cubic-bezier(.3,.7,.2,1)" });
          back.onfinish = back.oncancel = () => { fly.remove(); to.style.visibility = ""; bump(to, "la-poke"); };
        })(t0);
      };
    }

    function fart(fromSelf) {
      const to = avOf(!fromSelf, true), b = to.getBoundingClientRect();
      const dir = fromSelf ? -1 : 1;
      for (let i = 0; i < 3; i++) {
        setTimeout(() => {
          const p = emoji("💨", b.left + b.width / 2 - dir * (40 + i * 8), b.top + b.height / 2 + (i - 1) * 8, "la-puff");
          p.style.setProperty("--dx", dir * 56 + "px");
          setTimeout(() => p.remove(), 900);
        }, i * 110);
      }
      tap();
      const blow = to.animate([
        { transform: "translate(0,0) scale(1)", opacity: 1 },
        { transform: `translate(${dir * 70}px,-14px) scale(.7)`, opacity: 0 }
      ], { duration: 600, easing: "ease-in", fill: "forwards" });
      blow.onfinish = () => {
        setTimeout(() => {
          blow.cancel();
          bump(to, "la-poke");
        }, 1800);
      };
    }

    function poop(fromSelf) {
      const from = avOf(fromSelf, false), to = avOf(!fromSelf, true);
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
      const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      const bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const p = emoji("💩", ax, ay);
      const fly = p.animate([
        { transform: "translate(-50%,-50%) scale(.8) rotate(0)" },
        { transform: `translate(calc(-50% + ${(bx - ax) / 2}px),calc(-50% + ${(by - ay) / 2 - 64}px)) scale(1.2) rotate(180deg)`, offset: 0.5 },
        { transform: `translate(calc(-50% + ${bx - ax}px),calc(-50% + ${by - ay}px)) scale(1.05) rotate(360deg)` }
      ], { duration: 540, easing: "ease-in" });
      fly.onfinish = () => {
        p.remove(); tap(); bump(to, "la-poke");
        const splat = emoji("💩", bx, by - 2, "la-splat");
        setTimeout(() => splat.remove(), 3200);
      };
    }

    function patHead(fromSelf) {
      const to = avOf(!fromSelf, true);
      const b = to.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top;
      bump(to, "la-pat-squish"); tap();
      const hand = emoji("🫳", bx, by + 2, "la-pat-hand");
      [[-18, -14], [18, -10]].forEach(([sx, sy], i) => setTimeout(() => {
        const sp = emoji("✨", bx, by + 8, "la-spark");
        sp.style.setProperty("--sx", sx + "px");
        sp.style.setProperty("--sy", sy + "px");
        setTimeout(() => sp.remove(), 1100);
      }, 180 + i * 200));
      setTimeout(() => hand.remove(), 900);
    }

    function stickBadge(fromSelf, ch) {
      const to = avOf(!fromSelf, true), b = to.getBoundingClientRect();
      bump(to, "la-poke"); tap();
      const el = emoji(ch, b.right - 4, b.top + 6, "la-badge-stick");
      setTimeout(() => el.remove(), 4600);
    }

    function pillow(fromSelf) {
      const from = avOf(fromSelf, false), to = avOf(!fromSelf, true);
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
      const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      const bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const pl = emoji("☁️", ax, ay);
      const fly = pl.animate([
        { transform: "translate(-50%,-50%) scale(.9) rotate(0deg)" },
        { transform: `translate(calc(-50% + ${(bx - ax) * 0.5}px),calc(-50% + ${(by - ay) * 0.5 - 46}px)) scale(1.25) rotate(${fromSelf ? -160 : 160}deg)`, offset: 0.55 },
        { transform: `translate(calc(-50% + ${bx - ax}px),calc(-50% + ${by - ay}px)) scale(1.1) rotate(${fromSelf ? -320 : 320}deg)` }
      ], { duration: 540, easing: "ease-out" });
      fly.onfinish = () => {
        pl.remove(); tap(); bump(to, "la-tug-l");
        for (let i = 0; i < 6; i++) {
          const f = emoji("🪶", bx, by, "la-feather");
          f.style.setProperty("--fx", ((i - 2.5) * 18 + (Math.random() - 0.5) * 12) + "px");
          f.style.setProperty("--fy", (24 + Math.random() * 28) + "px");
          f.style.setProperty("--fr", ((Math.random() - 0.5) * 120) + "deg");
          setTimeout(() => f.remove(), 1500);
        }
      };
    }

    function feedSnack(fromSelf) {
      const from = avOf(fromSelf, false), to = avOf(!fromSelf, true);
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
      const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      const bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const foods = ["🍓", "🍠", "🧁", "🧋"];
      const sn = emoji(foods[Math.floor(Math.random() * foods.length)], ax, ay);
      const fly = sn.animate([
        { transform: "translate(-50%,-50%) scale(.8)" },
        { transform: `translate(calc(-50% + ${(bx - ax) * 0.5}px),calc(-50% + ${(by - ay) * 0.5 - 38}px)) scale(1.2)`, offset: 0.55 },
        { transform: `translate(calc(-50% + ${bx - ax}px),calc(-50% + ${by - ay}px)) scale(.5)` }
      ], { duration: 540, easing: "ease-in-out" });
      fly.onfinish = () => {
        sn.remove(); tap(); bump(to, "la-happy-hop");
        const y = emoji("😋", bx, b.top - 4, "la-spark");
        y.style.setProperty("--sx", "0px");
        y.style.setProperty("--sy", "-22px");
        setTimeout(() => y.remove(), 1100);
      };
    }

    function pinkySeal() {
      tap();
      const box = document.createElement("div");
      box.className = "la-stamp-box";
      box.innerHTML = `<div class="la-stamp-hands">🤙✨🤙</div><div class="la-stamp-seal">约</div>`;
      document.body.append(box);
      setTimeout(() => box.remove(), 2500);
    }

    function play(kind, bySelf = true) {
      if (kind === "pat") return patHead(bySelf);
      if (kind === "sticker") return stickBadge(bySelf, "🌺");
      if (kind === "bandaid") return stickBadge(bySelf, "🩹");
      if (kind === "pillow") return pillow(bySelf);
      if (kind === "feed") return feedSnack(bySelf);
      if (kind === "pinky") return pinkySeal();
      if (kind === "poop") return poop(bySelf);
      if (kind === "kiss") return kissFly(bySelf);
      if (kind === "bomb") return bomb(bySelf);
      if (kind === "fart") return fart(bySelf);
      if (kind === "flower") return bouquet(!bySelf);
      const target = avOf(!bySelf, true);
      if (kind === "sleeve") { bump(target, bySelf ? "la-tug-l" : "la-tug-r"); tap(); return; }
      if (kind === "poke" || kind === "poke-back") { bump(target, "la-poke"); tap(); return; }
      if (kind === "offer" || kind === "accept" || kind === "grab") { bump(badge, "la-pop"); tap(); }
    }

    function playBetween(kind, srcAv, dstAv) {
      _ovSrc = srcAv || null;
      _ovDst = dstAv || null;
      try { play(kind, true); } finally { _ovSrc = null; _ovDst = null; }
    }

    function setHandState(h) {
      handState = h || null;
      badge.hidden = !handState;
      badge.classList.toggle("la-holding", handState?.state === "held");
      badge.textContent = !handState
        ? ""
        : handState.state === "held"
          ? "牵着手"
          : handState.actor === "peer"
            ? getPeerName() + "向你伸出手 · 牵住"
            : "等" + getPeerName() + "牵住…";
    }

    function closeMenu() { menu.hidden = true; menu.replaceChildren(); }

    function act(kind, extra = {}) {
      onSend({ op: "act", id: crypto.randomUUID(), kind, ...extra }).catch(e => onToast(e?.message || "没送出去"));
    }

    function poke(av) {
      if (!isActive()) return;
      bump(av, "la-poke");
      tap();
      if (!combo) combo = { id: crypto.randomUUID(), count: 0 };
      combo.count = Math.min(99, combo.count + 1);
      clearTimeout(combo.timer);
      combo.timer = setTimeout(() => {
        const c = combo; combo = null;
        act("poke", { id: c.id, count: c.count });
      }, 1200);
    }

    function openMenu(av) {
      const h = handState;
      const items = [
        ["戳一戳", () => poke(av)],
        ["拉衣角", () => { bump(av, "la-tug-l"); tap(); act("sleeve"); }],
        [h?.state === "held" ? "松开手" : h?.actor === "peer" ? "牵住" : h ? "收回手" : "牵手", () => {
          if (!h) { act("offer"); play("offer", true); }
          else act(h.state === "held" ? "release" : h.actor === "peer" ? "accept" : "cancel", { parent: h.key });
        }],
        ["亲一亲", () => { kissFly(true); act("kiss"); }],
        ["送花", () => { bouquet(false); act("flower"); }],
        ["揉揉头", () => { patHead(true); act("pat"); }],
        ["小红花", () => { stickBadge(true, "🌺"); act("sticker"); }],
        ["创可贴", () => { stickBadge(true, "🩹"); act("bandaid"); }],
        ["扔抱枕", () => { pillow(true); act("pillow"); }],
        ["投喂", () => { feedSnack(true); act("feed"); }],
        ["拉钩", () => { pinkySeal(); act("pinky"); }],
        ["扔炸弹", () => { bomb(true); act("bomb"); }],
        ["放屁", () => { fart(true); act("fart"); }],
        ["扔粑粑", () => { poop(true); act("poop"); }],
      ];
      menu.replaceChildren(...items.map(([label, fn]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.setAttribute("role", "menuitem");
        b.onclick = e => { e.stopPropagation(); closeMenu(); fn(); };
        return b;
      }));
      menu.hidden = false;
      const a = av.getBoundingClientRect(), m = menu.getBoundingClientRect();
      menu.style.left = Math.max(10, Math.min(innerWidth - m.width - 10, a.left)) + "px";
      menu.style.top = (a.bottom + 8 + m.height > innerHeight - 80 ? a.top - m.height - 8 : a.bottom + 8) + "px";
      tap();
    }

    document.addEventListener("pointerdown", e => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); }, true);
    logEl.addEventListener("scroll", closeMenu, { passive: true });
    const peerAvatar = e => e.target.closest(".message:not(.self) .bubble-avatar");
    logEl.addEventListener("pointerdown", e => {
      const av = peerAvatar(e);
      if (!isActive() || !av || !e.isPrimary || e.button !== 0) return;
      down = { av, x: e.clientX, y: e.clientY, done: false };
      holdTimer = setTimeout(() => { if (down) { down.done = true; lastTap = null; openMenu(av); } }, 420);
    }, true);
    logEl.addEventListener("pointermove", e => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 9) { clearTimeout(holdTimer); down = null; lastTap = null; }
    }, true);
    window.addEventListener("pointerup", e => {
      if (!down) return;
      clearTimeout(holdTimer);
      const d = down; down = null;
      if (d.done || !isActive() || e.target.closest?.(".bubble-avatar") !== d.av) return;
      const now = performance.now();
      if (lastTap && lastTap.av === d.av && now - lastTap.at <= 330) { lastTap = null; poke(d.av); }
      else lastTap = { av: d.av, at: now };
    }, true);
    logEl.addEventListener("contextmenu", e => { if (isActive() && peerAvatar(e)) e.preventDefault(); }, true);

    return { play, playBetween, setHandState, openMenu, closeMenu, visible, bump, tap };
  }
  return { init };
})();
