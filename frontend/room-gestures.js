/**
 * Little Actions — 群聊小动作与枕头大赛前端模块
 * 依赖：LittleActions 实例（复用 playBetween / visible / tap）
 */
window.RoomGestures = (() => {
  const DEFAULT_ITEMS = [
    ["pillow", "扔抱枕"], ["bomb", "扔炸弹"], ["fart", "放屁"], ["poop", "扔粑粑"],
    ["poke", "戳一戳"], ["sleeve", "拉衣角"], ["pat", "揉揉头"],
    ["kiss", "亲一亲"], ["flower", "送花"], ["sticker", "小红花"],
    ["bandaid", "创可贴"], ["feed", "投喂"], ["pinky", "拉钩"],
  ];

  function init(opts = {}) {
    const roomLog = opts.roomLog;
    const little = opts.little;
    const selfId = opts.selfId || "user1";
    const isActive = opts.isActive || (() => true);
    const onSend = opts.onSend || (async () => {});
    const items = opts.items || DEFAULT_ITEMS;

    const menu = document.createElement("div");
    menu.className = "la-menu";
    menu.hidden = true;
    menu.setAttribute("role", "menu");
    document.body.append(menu);

    const played = new Set();
    const missed = [];
    let holdTimer = 0;
    let down = null;

    function closeMenu() { menu.hidden = true; menu.replaceChildren(); }

    function lastRoomAv(author) {
      if (!roomLog || !author) return null;
      const sel = author === selfId
        ? ".message.self:not(.is-typing) .bubble-avatar"
        : `.message[data-author="${CSS.escape(author)}"]:not(.is-typing) .bubble-avatar`;
      const all = roomLog.querySelectorAll(sel);
      for (let i = all.length - 1; i >= 0; i--) {
        if (little.visible(all[i])) return all[i];
      }
      return all.length ? all[all.length - 1] : null;
    }

    function openMenu(av, author, label) {
      closeMenu();
      const head = document.createElement("div");
      head.className = "la-menu-head";
      head.textContent = "对 " + (label || author) + " 来一下";
      menu.append(head);
      items.forEach(([k, lbl]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "menuitem");
        b.textContent = lbl;
        b.onclick = () => { closeMenu(); onSend(author, k); };
        menu.append(b);
      });
      menu.hidden = false;
      const r = av.getBoundingClientRect(), mw = menu.offsetWidth || 180, mh = menu.offsetHeight || 220;
      const left = Math.max(10, Math.min(innerWidth - mw - 10, r.left + r.width / 2 - mw / 2));
      const top = r.top - mh - 8 > 56 ? r.top - mh - 8 : Math.min(innerHeight - mh - 12, r.bottom + 8);
      menu.style.left = left + "px";
      menu.style.top = top + "px";
    }

    function playOne(m) {
      little.playBetween(m.kind || "pillow", lastRoomAv(m.from), lastRoomAv(m.to));
    }

    // 切走标签页时错过的动作，回来时自动补放一次（最多保留最近 4 条）
    function flushMissed() {
      if (!missed.length || !isActive() || document.hidden) return;
      const list = missed.splice(0);
      list.forEach((m, i) => setTimeout(() => { if (isActive()) playOne(m); }, 350 + i * 850));
    }
    document.addEventListener("visibilitychange", () => setTimeout(flushMissed, 250));
    setInterval(flushMissed, 1500);

    function row(m, live = true) {
      const el = document.createElement("div");
      el.className = "la-record";
      el.dataset.id = m.id || "";
      el.textContent = m.text || "";
      if (live && m.id && !played.has(m.id)) {
        played.add(m.id);
        requestAnimationFrame(() => {
          if (!isActive() || document.hidden) {
            missed.push(m);
            if (missed.length > 4) missed.shift();
            return;
          }
          playOne(m);
        });
      }
      return el;
    }

    if (roomLog) {
      roomLog.addEventListener("pointerdown", e => {
        if (!isActive()) return;
        const av = e.target.closest(".bubble-avatar");
        const msg = av && av.closest(".message");
        if (!av || !msg || msg.classList.contains("self") || msg.classList.contains("is-typing")) return;
        const author = msg.dataset.author;
        if (!author || author === "system" || author === selfId) return;
        const nameEl = msg.querySelector(".name");
        const label = (nameEl ? nameEl.textContent : author).trim();
        down = { x: e.clientX, y: e.clientY, av, author, label };
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => {
          if (!down) return;
          little.tap();
          openMenu(down.av, down.author, down.label);
          down = null;
        }, 420);
      }, { passive: true });
      roomLog.addEventListener("pointermove", e => {
        if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12) { clearTimeout(holdTimer); down = null; }
      }, { passive: true });
      ["pointerup", "pointercancel"].forEach(ev => roomLog.addEventListener(ev, () => { clearTimeout(holdTimer); down = null; }, { passive: true }));
      roomLog.addEventListener("contextmenu", e => {
        if (isActive() && e.target.closest(".bubble-avatar")) e.preventDefault();
      });
    }
    document.addEventListener("pointerdown", e => {
      if (!menu.hidden && !menu.contains(e.target)) closeMenu();
    });

    return { row, openMenu, closeMenu, playOne };
  }
  return { init, DEFAULT_ITEMS };
})();
