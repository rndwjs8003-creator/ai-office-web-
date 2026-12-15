/* AI 비서실 대시보드 — 순수 정적 JS (프레임워크·트래킹 없음)
 * 세션 토큰은 sessionStorage에만 두고, 401이면 즉시 로그아웃한다.
 */
(function () {
  "use strict";

  // ── 설정 ────────────────────────────────────────────────────
  var KEYS = {
    session: "ai_office_session",
    tab: "ai_office_tab",
    mode: "ai_office_mode",
    turns: "ai_office_turns",
    target: "ai_office_target"
  };
  var POLL_MS = { office: 25000, room: 28000 };
  var PLACEHOLDER_CLIENT = "YOUR_GOOGLE_CLIENT_ID";
  var PLACEHOLDER_RELAY = "YOUR-SERVICE";

  var cfg = window.AI_OFFICE_CONFIG || {};
  var GOOGLE_CLIENT_ID = String(cfg.GOOGLE_CLIENT_ID || "").trim();
  var RELAY_URL = String(cfg.RELAY_URL || "").trim().replace(/\/+$/, "");

  var SOURCE_LABEL = {
    web: { name: "메타 뮤즈", emoji: "🎨", cls: "muse" },
    "agent-room": { name: "메타 뮤즈", emoji: "🎨", cls: "muse" },
    pickle: { name: "피클AI", emoji: "🥒", cls: "pickle" }
  };

  // ── 상태 ────────────────────────────────────────────────────
  var session = readJSON(KEYS.session);
  var state = {
    session: session,
    items: [],
    tab: sessionStorage.getItem(KEYS.tab) === "room" ? "room" : "office",
    target: sessionStorage.getItem(KEYS.target) === "pickle" ? "pickle" : "web",
    mode: sessionStorage.getItem(KEYS.mode) === "meeting" ? "meeting" : "single",
    turns: normTurns(sessionStorage.getItem(KEYS.turns)),
    hiddenFrom: null,
    timer: null,
    syncing: false,
    sending: false,
    loginReady: false,
    acked: new Set()
  };

  // ── DOM ─────────────────────────────────────────────────────
  var $ = function (sel) { return document.querySelector(sel); };
  var els = {
    gate: $("#login-gate"),
    gateMessage: $("#gate-message"),
    gateRetry: $("#gate-retry"),
    gsi: $("#gsi-button"),
    app: $("#app"),
    conn: $("#conn-state"),
    email: $("#user-email"),
    logout: $("#logout"),
    tabs: Array.prototype.slice.call(document.querySelectorAll(".tab")),
    panes: { office: $("#pane-office"), room: $("#pane-room") },
    officeList: $("#office-list"),
    officeForm: $("#office-form"),
    officeInput: $("#office-input"),
    officeSend: $("#office-send"),
    officeStatus: $("#office-status"),
    roomForm: $("#room-form"),
    roomInput: $("#room-input"),
    roomSend: $("#room-send"),
    roomStatus: $("#room-status"),
    chatList: $("#chat-list"),
    targetToggle: $("#target-toggle"),
    modeToggle: $("#mode-toggle"),
    turnPills: $("#turn-pills"),
    tidy: $("#tidy"),
    untidy: $("#untidy"),
    toast: $("#toast")
  };

  // ── 작은 도구들 ─────────────────────────────────────────────
  function readJSON(key) {
    try {
      var raw = sessionStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function normTurns(value) {
    var n = parseInt(value, 10);
    return n === 6 || n === 8 ? n : 4;
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function formatTime(iso) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    var hh = String(date.getHours()).padStart(2, "0");
    var mm = String(date.getMinutes()).padStart(2, "0");
    var now = new Date();
    var sameDay = date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
    return sameDay ? hh + ":" + mm : (date.getMonth() + 1) + "월 " + date.getDate() + "일 " + hh + ":" + mm;
  }

  function stripMeetingHeader(text) {
    return String(text || "").replace(/^\[자동 회의\s*\d+\s*\/\s*\d+\]\s*/, "");
  }

  function toast(message) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { els.toast.hidden = true; }, 2600);
  }

  function setConn(text) { els.conn.textContent = text; }

  function autoGrow(textarea) {
    textarea.style.height = "auto";
    textarea.style.height = Math.min(textarea.scrollHeight, 132) + "px";
  }

  function sourceInfo(source) {
    return SOURCE_LABEL[source] || { name: "AI", emoji: "🤖", cls: "muse" };
  }

  // ── API ─────────────────────────────────────────────────────
  function ApiError(status, detail) {
    this.status = status;
    this.detail = detail;
    this.message = detail;
  }
  ApiError.prototype = Object.create(Error.prototype);

  function errorText(error) {
    if (!error) return "문제가 생겼어요";
    if (error.status === 0) return "서버에 연결하지 못했어요 (Render가 잠들었을 수 있어요)";
    if (error.status === 429) return "요청이 너무 잦아요. 잠시 뒤에 다시 해 주세요";
    if (error.status === 422) return "입력값을 확인해 주세요";
    if (error.status === 403) return "권한이 없어요";
    return error.detail || "문제가 생겼어요";
  }

  function api(path, options) {
    options = options || {};
    if (!RELAY_URL || RELAY_URL.indexOf(PLACEHOLDER_RELAY) !== -1) {
      return Promise.reject(new ApiError(0, "relay_url_missing"));
    }
    var headers = { "Content-Type": "application/json" };
    if (options.auth !== false && state.session) {
      headers.Authorization = "Bearer " + state.session.token;
    }
    var init = { method: options.method || "GET", headers: headers, cache: "no-store" };
    if (options.body) init.body = JSON.stringify(options.body);

    return fetch(RELAY_URL + path, init).catch(function () {
      throw new ApiError(0, "network");
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (response.status === 401) {
          signOut("세션이 만료됐어요. 다시 로그인해 주세요.");
          throw new ApiError(401, "unauthorized");
        }
        if (!response.ok) {
          var detail = data && data.detail;
          if (Array.isArray(detail)) detail = "입력값을 확인해 주세요";
          throw new ApiError(response.status, detail || "요청 실패");
        }
        return data;
      });
    });
  }

  // ── 로그인 ──────────────────────────────────────────────────
  function sessionValid(value) {
    if (!value || !value.token) return false;
    if (value.expires_at) {
      var expires = new Date(value.expires_at).getTime();
      if (!isNaN(expires) && expires <= Date.now()) return false;
    }
    return true;
  }

  function gateMessage(text) { els.gateMessage.textContent = text || ""; }

  function showGate(text) {
    els.app.hidden = true;
    els.gate.hidden = false;
    gateMessage(text || "");
    els.email.textContent = "";
    els.officeList.textContent = "";
    els.chatList.textContent = "";
    setConn("로그인 필요");
  }

  function saveSession(value) {
    state.session = value;
    sessionStorage.setItem(KEYS.session, JSON.stringify(value));
  }

  function signOut(message) {
    state.session = null;
    state.items = [];
    state.acked.clear();
    sessionStorage.removeItem(KEYS.session);
    stopPolling();
    showGate(message || "");
    if (state.loginReady) initLogin();
  }

  function loadGis() {
    if (window.google && window.google.accounts && window.google.accounts.id) {
      return Promise.resolve();
    }
    return new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  function initLogin() {
    if (!RELAY_URL || RELAY_URL.indexOf(PLACEHOLDER_RELAY) !== -1) {
      gateMessage("config.js에 RELAY_URL(릴레이 주소)을 넣어 주세요.");
      els.gateRetry.hidden = true;
      return;
    }
    if (!GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID.indexOf(PLACEHOLDER_CLIENT) !== -1) {
      gateMessage("config.js에 GOOGLE_CLIENT_ID를 넣어 주세요.");
      els.gateRetry.hidden = true;
      return;
    }
    gateMessage("");
    loadGis().then(function () {
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleCredential,
        auto_select: true
      });
      els.gsi.textContent = "";
      window.google.accounts.id.renderButton(els.gsi, {
        theme: "outline",
        size: "large",
        shape: "pill",
        text: "signin_with",
        locale: "ko",
        width: 264
      });
      state.loginReady = true;
      els.gateRetry.hidden = true;
    }).catch(function () {
      gateMessage("Google 로그인을 불러오지 못했어요. 네트워크를 확인해 주세요.");
      els.gateRetry.hidden = false;
    });
  }

  function handleCredential(response) {
    if (!response || !response.credential) {
      gateMessage("로그인 정보를 받지 못했어요. 다시 시도해 주세요.");
      return;
    }
    api("/api/auth/google", {
      method: "POST",
      auth: false,
      body: { credential: response.credential }
    }).then(function (data) {
      saveSession(data);
      enterApp();
    }).catch(function (error) {
      gateMessage(error.status === 403 ? "허용된 계정이 아니에요." : "로그인에 실패했어요. 다시 시도해 주세요.");
    });
  }

  function enterApp() {
    els.gate.hidden = true;
    els.app.hidden = false;
    els.email.textContent = state.session && state.session.email ? state.session.email : "";
    setConn("연결 확인 중");
    applyTab(state.tab, { silent: true });
    applyTargetUI();
    applyModeUI();
    sync();
    startPolling();
  }

  // ── 탭 ─────────────────────────────────────────────────────
  function applyTab(tab, options) {
    state.tab = tab === "room" ? "room" : "office";
    sessionStorage.setItem(KEYS.tab, state.tab);
    els.tabs.forEach(function (button) {
      var active = button.dataset.tab === state.tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    Object.keys(els.panes).forEach(function (key) {
      els.panes[key].classList.toggle("active", key === state.tab);
    });
    render();
    if (!options || !options.silent) {
      sync();
      startPolling();
    }
  }

  // ── 피드 동기화 ─────────────────────────────────────────────
  function sync() {
    if (!state.session || state.syncing) return Promise.resolve();
    state.syncing = true;
    return api("/api/agent-chat/feed?limit=100").then(function (data) {
      state.items = Array.isArray(data.items) ? data.items : [];
      setConn("연결됨 · " + (state.tab === "office" ? "25초" : "28초") + "마다 확인");
      render();
      return ackShown();
    }).catch(function (error) {
      if (error.status !== 401) setConn("연결이 끊겼어요");
    }).then(function () {
      state.syncing = false;
    });
  }

  function startPolling() {
    stopPolling();
    var ms = state.tab === "office" ? POLL_MS.office : POLL_MS.room;
    state.timer = setInterval(function () {
      if (!document.hidden) sync();
    }, ms);
  }

  function stopPolling() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
  }

  function ackShown() {
    if (document.hidden || !state.session) return Promise.resolve();
    var pane = state.tab === "office" ? els.officeList : els.chatList;
    var ids = Array.prototype.slice.call(pane.querySelectorAll("[data-ack-id]"))
      .map(function (node) { return node.dataset.ackId; })
      .filter(function (id) { return id && !state.acked.has(id); });
    if (!ids.length) return Promise.resolve();
    ids.forEach(function (id) { state.acked.add(id); });
    return api("/api/muse-chat/ack", { method: "POST", body: { ids: ids } }).catch(function () {
      ids.forEach(function (id) { state.acked.delete(id); });
    });
  }

  // ── 렌더 ────────────────────────────────────────────────────
  function render() {
    var chatNearBottom = isNearBottom(els.chatList);
    var officeNearBottom = isNearBottom(els.officeList);
    renderOffice();
    renderRoom();
    if (chatNearBottom) els.chatList.scrollTop = els.chatList.scrollHeight;
    if (officeNearBottom) els.officeList.scrollTop = els.officeList.scrollHeight;
  }

  function isNearBottom(container) {
    if (!container || !container.scrollHeight) return true;
    return container.scrollHeight - container.scrollTop - container.clientHeight < 80;
  }

  function emptyBlock(title, detail) {
    var wrap = el("div", "empty");
    wrap.appendChild(el("strong", null, title));
    wrap.appendChild(el("span", null, detail));
    return wrap;
  }

  function officeItems() {
    return state.items.filter(function (item) { return item.kind === "single"; });
  }

  function renderOffice() {
    var items = officeItems();
    els.officeList.textContent = "";
    if (!items.length) {
      els.officeList.appendChild(emptyBlock("아직 보낸 지시가 없어요", "아래에 한 번만 물어볼 일을 적어 보내면\n답장이 도착하는 대로 여기에 쌓여요."));
      return;
    }
    items.forEach(function (item) {
      var info = sourceInfo(item.source);
      var card = el("div", "office-card");

      var meta = el("div", "meta");
      var tag = el("span", "tag" + (item.source === "pickle" ? " pickle" : ""),
        (item.source === "pickle" ? "🥒 피클AI에게" : "🎨 메타 뮤즈에게"));
      meta.appendChild(tag);
      meta.appendChild(el("span", null, formatTime(item.created_at)));
      if (item.status === "pending") meta.appendChild(el("span", null, "· 기다리는 중"));
      card.appendChild(meta);

      card.appendChild(el("div", "office-q", item.message));

      if (item.reply) {
        var answer = el("div", "office-a");
        answer.appendChild(el("div", "avatar " + info.cls, info.emoji));
        var body = el("div", "body");
        body.appendChild(el("div", "name", info.name + " · " + formatTime(item.replied_at)));
        body.appendChild(el("div", "text", item.reply));
        answer.appendChild(body);
        card.appendChild(answer);
        if (!item.acked) {
          card.dataset.ackId = item.id;
        }
      } else {
        card.appendChild(el("div", "office-wait", item.source === "pickle"
          ? "피클AI는 5분마다 확인해서 답장해요."
          : "메타 뮤즈는 60초마다 확인해서 답장해요."));
      }
      els.officeList.appendChild(card);
    });
  }

  function renderRoom() {
    els.chatList.textContent = "";
    var hidden = state.hiddenFrom;
    var items = state.items.filter(function (item) {
      if (!hidden) return true;
      return String(item.created_at || "") > hidden;
    });

    if (!items.length) {
      els.chatList.appendChild(emptyBlock(
        "아직 대화가 없어요",
        "아래에서 1회 질문이나 자동 회의를 골라 보내면\n두 AI가 이 방에서 주고받아요."
      ));
      updateRoomStatus(items);
      return;
    }

    items.forEach(function (item) {
      if (item.kind === "user") {
        els.chatList.appendChild(meRow(item.topic || item.message, "자동 회의 " + item.max_turns + "턴 시작"));
        return;
      }
      if (item.kind === "single") {
        els.chatList.appendChild(meRow(item.message, "→ " + sourceInfo(item.source).name));
        if (item.reply) {
          els.chatList.appendChild(themRow(item, item.reply, ""));
        }
        return;
      }
      // 자동 회의 턴
      if (Number(item.turn_index) >= 2) {
        els.chatList.appendChild(relayBadge(item));
      }
      if (item.reply) {
        var chip = item.turn_index + "/" + item.max_turns;
        els.chatList.appendChild(themRow(item, item.reply, chip));
      }
    });

    var pending = items.filter(function (item) {
      return item.status === "pending" && item.kind === "turn";
    });
    if (pending.length) {
      els.chatList.appendChild(el("div", "waiting", "다음 답변을 기다려요"));
    }
    updateRoomStatus(items);
  }

  function meRow(text, tagText) {
    var row = el("div", "row me");
    var stack = el("div", "stack");
    var plate = el("div", "nameplate");
    plate.appendChild(el("span", null, "나"));
    if (tagText) plate.appendChild(el("span", "turn-chip", tagText));
    stack.appendChild(plate);
    stack.appendChild(el("div", "bubble me", stripMeetingHeader(text)));
    row.appendChild(stack);
    row.appendChild(el("div", "avatar me", "🙋"));
    return row;
  }

  function themRow(item, text, chip) {
    var info = sourceInfo(item.source);
    var row = el("div", "row them");
    row.appendChild(el("div", "avatar " + info.cls, info.emoji));
    var stack = el("div", "stack");
    var plate = el("div", "nameplate");
    plate.appendChild(el("span", null, info.name));
    if (chip) {
      var live = item.status === "pending";
      plate.appendChild(el("span", "turn-chip" + (live ? "" : ""), chip));
    }
    plate.appendChild(el("span", null, formatTime(item.replied_at)));
    stack.appendChild(plate);
    stack.appendChild(el("div", "bubble " + info.cls, text));
    if (!item.acked) stack.dataset.ackId = item.id;
    row.appendChild(stack);
    return row;
  }

  function relayBadge(item) {
    var info = sourceInfo(item.source);
    var done = item.status === "done";
    var badge = el("div", "relay" + (done ? "" : " live"));
    badge.appendChild(el("span", "dot"));
    badge.appendChild(el("span", null,
      "🤝 회의 " + item.turn_index + "/" + item.max_turns + " · " + info.name +
      (done ? "에게 전달 완료" : "에게 전달 중")));
    return badge;
  }

  function updateRoomStatus(items) {
    if (state.sending) return;
    var pending = items.filter(function (item) {
      return item.status === "pending" && (item.kind === "turn" || item.kind === "single");
    });
    var last = items.length ? items[items.length - 1] : null;
    if (pending.length) {
      els.roomStatus.textContent = "다음 답변을 기다려요";
      els.roomStatus.classList.add("live");
    } else if (last && last.kind === "turn" && Number(last.turns_left) === 0) {
      els.roomStatus.textContent = "회의가 끝났어요";
      els.roomStatus.classList.remove("live");
    } else {
      els.roomStatus.textContent = "";
      els.roomStatus.classList.remove("live");
    }
  }

  // ── 보내기 ──────────────────────────────────────────────────
  function setSending(value) {
    state.sending = value;
    els.officeSend.disabled = value;
    els.roomSend.disabled = value;
  }

  function sendOffice(event) {
    event.preventDefault();
    var text = els.officeInput.value.trim();
    if (!text || state.sending) return;
    var target = state.target;
    setSending(true);
    els.officeStatus.textContent = "보내는 중…";
    api("/api/muse-chat/send", {
      method: "POST",
      body: { message: text, source: target, meeting_turns: 1 }
    }).then(function () {
      els.officeInput.value = "";
      autoGrow(els.officeInput);
      els.officeStatus.textContent = target === "pickle"
        ? "피클AI에게 전달했어요 · 5분 안에 확인해요"
        : "메타 뮤즈에게 전달했어요 · 1분 안에 답장해요";
      return sync();
    }).catch(function (error) {
      els.officeStatus.textContent = errorText(error);
      toast(errorText(error));
    }).then(function () {
      setSending(false);
    });
  }

  function sendRoom(event) {
    event.preventDefault();
    var text = els.roomInput.value.trim();
    if (!text || state.sending) return;
    var meeting = state.mode === "meeting";
    setSending(true);
    els.roomStatus.textContent = "보내는 중…";
    els.roomStatus.classList.add("live");
    api("/api/muse-chat/send", {
      method: "POST",
      body: {
        message: text,
        source: "web",
        meeting_turns: meeting ? state.turns : 1
      }
    }).then(function () {
      els.roomInput.value = "";
      autoGrow(els.roomInput);
      els.roomStatus.textContent = meeting ? "회의를 시작했어요 · 다음 답변을 기다려요" : "";
      return sync();
    }).catch(function (error) {
      els.roomStatus.textContent = "";
      els.roomStatus.classList.remove("live");
      toast(errorText(error));
    }).then(function () {
      setSending(false);
      renderRoom();
    });
  }

  // ── 컨트롤 ──────────────────────────────────────────────────
  function applyTargetUI() {
    Array.prototype.slice.call(els.targetToggle.querySelectorAll("button")).forEach(function (button) {
      button.classList.toggle("active", button.dataset.target === state.target);
    });
  }

  function applyModeUI() {
    Array.prototype.slice.call(els.modeToggle.querySelectorAll("button")).forEach(function (button) {
      button.classList.toggle("active", button.dataset.mode === state.mode);
    });
    els.turnPills.hidden = state.mode !== "meeting";
    Array.prototype.slice.call(els.turnPills.querySelectorAll("button")).forEach(function (button) {
      button.classList.toggle("active", Number(button.dataset.turns) === state.turns);
    });
    els.roomInput.placeholder = state.mode === "meeting"
      ? "두 AI가 " + state.turns + "턴 동안 주고받을 주제를 적어 주세요"
      : "두 AI 중 한 곳에 한 번만 물어볼 일을 적어 주세요";
  }

  function bind() {
    els.tabs.forEach(function (button) {
      button.addEventListener("click", function () { applyTab(button.dataset.tab); });
    });

    els.targetToggle.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-target]");
      if (!button) return;
      state.target = button.dataset.target;
      sessionStorage.setItem(KEYS.target, state.target);
      applyTargetUI();
    });

    els.modeToggle.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-mode]");
      if (!button) return;
      state.mode = button.dataset.mode === "meeting" ? "meeting" : "single";
      sessionStorage.setItem(KEYS.mode, state.mode);
      applyModeUI();
    });

    els.turnPills.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-turns]");
      if (!button) return;
      state.turns = normTurns(button.dataset.turns);
      sessionStorage.setItem(KEYS.turns, String(state.turns));
      applyModeUI();
    });

    els.officeForm.addEventListener("submit", sendOffice);
    els.roomForm.addEventListener("submit", sendRoom);

    [els.officeInput, els.roomInput].forEach(function (textarea) {
      textarea.addEventListener("input", function () { autoGrow(textarea); });
      textarea.addEventListener("keydown", function (event) {
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          textarea.form.requestSubmit();
        }
      });
    });

    els.tidy.addEventListener("click", function () {
      if (!state.items.length) return;
      var last = state.items[state.items.length - 1];
      state.hiddenFrom = String(last.created_at || "");
      els.untidy.hidden = false;
      render();
    });

    els.untidy.addEventListener("click", function () {
      state.hiddenFrom = null;
      els.untidy.hidden = true;
      render();
    });

    els.logout.addEventListener("click", function () {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        try { window.google.accounts.id.disableAutoSelect(); } catch (e) { /* 무시 */ }
      }
      signOut("로그아웃했어요.");
    });

    els.gateRetry.addEventListener("click", initLogin);

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && state.session) sync();
    });

    window.addEventListener("online", function () { if (state.session) sync(); });
  }

  // ── 시작 ────────────────────────────────────────────────────
  function boot() {
    bind();
    els.app.hidden = true;
    els.gate.hidden = false;
    if (state.session && sessionValid(state.session)) {
      enterApp();
    } else {
      state.session = null;
      sessionStorage.removeItem(KEYS.session);
      initLogin();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
