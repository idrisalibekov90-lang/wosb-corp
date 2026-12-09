(function () {
  "use strict";

  var DEFAULT_URL = "https://ai.wosb-chat.us.ci";
  var LS = { url: "wosb_corp_url", key: "wosb_corp_key", email: "wosb_corp_email", auto: "wosb_corp_auto" };
  var STATUS = { done: "Готово", error: "Ошибка", running: "В работе", info: "Инфо" };

  var state = {
    url: localStorage.getItem(LS.url) || DEFAULT_URL,
    key: localStorage.getItem(LS.key) || "",
    email: localStorage.getItem(LS.email) || "",
    auto: localStorage.getItem(LS.auto) !== "0",
    lastId: 0,
    items: [],
    timer: null,
    connected: false,
    busy: false
  };

  function $(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function toast(message) {
    var el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.classList.remove("show"); }, 2400);
  }

  function setConnected(on, text) {
    state.connected = !!on;
    var el = $("conn");
    el.classList.toggle("on", !!on);
    el.classList.toggle("off", !on && !!state.key);
    $("connText").textContent = text || (on ? "Подключено" : "Нет связи");
  }

  function baseUrl() {
    return String(state.url || DEFAULT_URL).replace(/\/+$/, "");
  }

  function api(path, options) {
    var opts = Object.assign({}, options || {});
    opts.headers = Object.assign({
      "Authorization": "Bearer " + state.key,
      "Content-Type": "application/json"
    }, opts.headers || {});
    return fetch(baseUrl() + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
        return data;
      });
    });
  }

  function formatTime(item) {
    var ts = item.timestamp || item.created_at;
    var n = Number(ts);
    if (!n) return "";
    return new Date(n * 1000).toLocaleString("ru-RU");
  }

  function safeName(name) {
    return String(name || "file").replace(/[^\w.\-]+/g, "_");
  }

  function reportMarkdown(item) {
    var lines = ["# " + (item.title || "Отчёт WOSB Code"), ""];
    lines.push("- Статус: " + (STATUS[item.status] || item.status || "info"));
    if (item.model) lines.push("- Модель: " + item.model);
    if (item.workdir) lines.push("- Папка: " + item.workdir);
    var when = formatTime(item);
    if (when) lines.push("- Время: " + when);
    lines.push("");
    if (item.summary) lines.push(String(item.summary), "");
    (item.steps || []).forEach(function (s, i) {
      lines.push("## Шаг " + (i + 1) + ": " + (s.title || s.tool || ""));
      if (s.path) lines.push("Файл: " + s.path);
      if (s.result) lines.push("```", String(s.result), "```");
      if (s.diff) lines.push("```diff", String(s.diff), "```");
      lines.push("");
    });
    return lines.join("\n");
  }

  function downloadBlob(name, text) {
    // Резервный способ: прямое скачивание через Blob-ссылку и <a download>.
    var blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  function isShareCancel(e) {
    if (!e) return false;
    var msg = e.message ? String(e.message) : String(e);
    var name = e.name ? String(e.name) : "";
    return name === "AbortError"
      || /cancel+ed/i.test(msg)
      || /abort/i.test(msg);
  }

  function saveFile(name, text) {
    // Защита от нетекстового/бинарного контента.
    if (typeof text !== "string") {
      toast("Ошибка: нельзя сохранить нетекстовый файл.");
      return;
    }

    var cap = window.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.Filesystem) {
      var Filesystem = cap.Plugins.Filesystem;
      var Share = cap.Plugins.Share;
      // Пишем как обычный UTF-8 текст. encoding: "base64" не поддерживается на текущей платформе.
      Filesystem.writeFile({ path: name, data: text, directory: "CACHE", encoding: "utf8" })
        .then(function (res) {
          if (!Share) return null;
          return Share.share({ title: name, url: res.uri });
        })
        .then(function () { toast("Сохранено: " + name); })
        .catch(function (e) {
          // Пользователь закрыл системное окно «Поделиться» — это не ошибка.
          if (isShareCancel(e)) return;
          var msg = e && e.message ? String(e.message) : String(e);
          if (/base64|encoding/i.test(msg)) {
            toast("Ошибка: платформа не поддерживает данный тип кодирования файла.");
            return;
          }
          // Резерв: если Web Share / нативное сохранение не сработало — качаем напрямую.
          downloadBlob(name, text);
          toast("Скачано: " + name);
        });
      return;
    }
    downloadBlob(name, text);
    toast("Скачано: " + name);
  }

  function diffHtml(diff) {
    return String(diff).split("\n").map(function (line) {
      var cls = "";
      if (line.indexOf("+") === 0 && line.indexOf("+++") !== 0) cls = "add";
      else if (line.indexOf("-") === 0 && line.indexOf("---") !== 0) cls = "rem";
      else if (line.indexOf("@@") === 0) cls = "hunk";
      return cls ? '<span class="' + cls + '">' + esc(line) + "</span>" : esc(line);
    }).join("\n");
  }

  function renderStep(step) {
    var ok = step.status === "ok";
    var parts = [
      '<div class="step">',
      '<div class="step-head"><span class="st' + (ok ? "" : " fail") + '">' + (ok ? "✓" : "!") + "</span>",
      "<span>" + esc(step.title || step.tool || "шаг") + "</span></div>"
    ];
    if (step.path) parts.push('<div class="step-path">' + esc(step.path) + "</div>");
    if (step.result) parts.push('<div class="step-result">' + esc(String(step.result).slice(0, 2500)) + "</div>");
    if (step.diff) parts.push('<pre class="diff">' + diffHtml(step.diff) + "</pre>");
    parts.push("</div>");
    return parts.join("");
  }

  function renderCard(item) {
    var el = document.createElement("article");
    el.className = "card";
    var status = String(item.status || "info");
    var steps = Array.isArray(item.steps) ? item.steps : [];
    var meta = [];
    if (item.model) meta.push("<span>🤖 " + esc(item.model) + "</span>");
    if (item.workdir) meta.push("<span>📁 " + esc(item.workdir) + "</span>");
    var when = formatTime(item);
    if (when) meta.push("<span>🕒 " + esc(when) + "</span>");
    var files = Array.isArray(item.files) ? item.files : [];
    var filesHtml = files.length
      ? '<div class="files">' + files.map(function (f, idx) {
          return '<div class="file-row"><span class="file-path">📄 ' + esc(f.path) + "</span>" +
            '<button class="icon-btn sm" data-file="' + idx + '" aria-label="Скачать файл">⬇</button></div>';
        }).join("") + "</div>"
      : "";
    el.innerHTML =
      '<div class="card-head">' +
        '<div class="card-title">' + esc(item.title || "Задача WOSB Code") + "</div>" +
        '<span class="badge ' + esc(status) + '">' + esc(STATUS[status] || status) + "</span>" +
      "</div>" +
      (meta.length ? '<div class="meta">' + meta.join("") + "</div>" : "") +
      (item.summary ? '<div class="summary">' + esc(item.summary) + "</div>" : "") +
      (steps.length
        ? '<details class="steps"><summary>Шаги (' + steps.length + ")</summary>" +
          steps.map(function (s) { return renderStep(s || {}); }).join("") + "</details>"
        : "") +
      filesHtml +
      '<div class="card-actions"><button class="ghost sm" data-report="1">⬇ Скачать отчёт</button></div>';

    el.querySelectorAll("[data-report]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        saveFile("wosb-report-" + (item.id || Date.now()) + ".md", reportMarkdown(item));
      });
    });
    el.querySelectorAll("[data-file]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var f = files[Number(btn.getAttribute("data-file"))] || {};
        saveFile(safeName(f.path || "file.txt"), String(f.content || ""));
      });
    });
    return el;
  }

  function updateEmpty() {
    var empty = $("empty");
    var hasItems = state.items.length > 0;
    empty.hidden = hasItems;
    $("bottomBar").hidden = !state.key;
    if (hasItems) return;
    if (!state.key) {
      $("emptyText").textContent = "Войдите по WOSB ID в настройках, чтобы принимать отчёты.";
      $("emptyConnectBtn").hidden = false;
    } else if (!state.connected) {
      $("emptyText").textContent = "Нет связи с сервером. Проверьте WOSB ID, ключ и адрес в настройках.";
      $("emptyConnectBtn").hidden = false;
    } else {
      $("emptyText").textContent = "Ожидание отчётов от десктопного ИИ-агента WOSB Code...";
      $("emptyConnectBtn").hidden = true;
    }
  }

  function fetchFeed(initial) {
    if (!state.key || state.busy) return Promise.resolve();
    state.busy = true;
    var since = initial ? 0 : state.lastId;
    var query = since ? "?since_id=" + since + "&limit=20" : "?limit=20";
    return api("/api/corp/feed" + query).then(function (data) {
      var items = data.items || [];
      if (initial) {
        state.items = [];
        state.lastId = 0;
        $("feed").innerHTML = "";
      }
      var fresh = [];
      items.forEach(function (item) {
        var id = Number(item.id || 0);
        if (state.items.some(function (x) { return Number(x.id) === id; })) return;
        state.items.unshift(item);
        fresh.push(item);
        state.lastId = Math.max(state.lastId, id);
      });
      var feed = $("feed");
      if (initial) {
        state.items.forEach(function (item) { feed.appendChild(renderCard(item)); });
      } else {
        fresh.forEach(function (item) { feed.insertBefore(renderCard(item), feed.firstChild); });
      }
      setConnected(true);
      $("feedInfo").textContent = "Отчётов: " + state.items.length;
      if (fresh.length && !initial) {
        toast("Новый отчёт: " + (fresh[fresh.length - 1].title || "WOSB Code"));
      }
      updateEmpty();
    }).catch(function (err) {
      setConnected(false, "Нет связи");
      updateEmpty();
      if (initial) toast("Не удалось подключиться: " + err.message);
    }).finally(function () {
      state.busy = false;
    });
  }

  function startPolling() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
    if (state.auto && state.key) {
      state.timer = setInterval(function () { fetchFeed(false); }, 5000);
    }
  }

  function clearFeed() {
    if (!state.key) return;
    if (!confirm("Очистить ленту отчётов?")) return;
    api("/api/corp/clear", { method: "POST", body: "{}" }).then(function () {
      state.items = [];
      state.lastId = 0;
      $("feed").innerHTML = "";
      $("feedInfo").textContent = "";
      updateEmpty();
      toast("Лента очищена");
    }).catch(function (err) { toast("Ошибка: " + err.message); });
  }

  function wosbIdLogin() {
    var email = $("wosbEmail").value.trim();
    var password = $("wosbPassword").value;
    var url = ($("serverUrl").value || DEFAULT_URL).trim().replace(/\/+$/, "");
    var status = $("wosbLoginStatus");
    if (!email || !password) { status.textContent = "Укажите email и пароль WOSB ID."; return; }
    status.textContent = "Входим…";
    fetch(url + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login: email, password: password, client_type: "mobile" })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || !data.ok || !data.token) throw new Error(data.error || ("HTTP " + res.status));
        return data;
      });
    }).then(function (data) {
      state.url = url;
      state.key = data.token;
      state.email = data.email || email;
      localStorage.setItem(LS.url, url);
      localStorage.setItem(LS.key, data.token);
      localStorage.setItem(LS.email, state.email);
      $("apiKey").value = data.token;
      $("wosbEmail").value = state.email;
      $("wosbPassword").value = "";
      status.textContent = "Вошли как " + state.email;
      setConnected(false, "Проверка…");
      fetchFeed(true).then(startPolling);
    }).catch(function (err) {
      status.textContent = "Ошибка: " + err.message;
    });
  }

  function checkWosbSession() {
    var status = $("wosbLoginStatus");
    if (!state.key) {
      state.email = "";
      localStorage.removeItem(LS.email);
      $("wosbEmail").value = "";
      status.textContent = "WOSB ID не привязан — войдите по email или имени.";
      return;
    }
    status.textContent = "Проверяем WOSB ID…";
    api("/api/auth/me").then(function (data) {
      var hasWosb = data.has_wosb_id;
      if (hasWosb === undefined) hasWosb = String(data.email || "").indexOf("@") > 0;
      if (!hasWosb) {
        // Never keep a stale cached email when the server says no WOSB ID.
        state.email = "";
        localStorage.removeItem(LS.email);
        $("wosbEmail").value = "";
        status.textContent = "Аккаунт без WOSB ID. Привяжите email на сайте ai.wosb-chat.us.ci.";
        return;
      }
      state.email = data.email || "";
      if (state.email) localStorage.setItem(LS.email, state.email);
      $("wosbEmail").value = state.email;
      status.textContent = "Вошли как " + (state.email || "WOSB ID");
    }).catch(function (err) {
      // Server unreachable or session stale: drop stale cached email.
      state.email = "";
      localStorage.removeItem(LS.email);
      $("wosbEmail").value = "";
      status.textContent = "Сессия WOSB ID не активна: " + err.message;
    });
  }

  function openSettings() {
    $("serverUrl").value = state.url;
    $("apiKey").value = state.key;
    $("autoRefresh").checked = state.auto;
    $("settingsStatus").textContent = "";
    $("settingsStatus").className = "settings-status";
    $("settingsModal").classList.add("open");
    checkWosbSession();
  }

  function closeSettings() { $("settingsModal").classList.remove("open"); }

  function settingsStatus(text, ok) {
    var el = $("settingsStatus");
    el.textContent = text;
    el.className = "settings-status" + (ok === true ? " ok" : ok === false ? " err" : "");
  }

  function saveSettings() {
    var url = ($("serverUrl").value || DEFAULT_URL).trim().replace(/\/+$/, "");
    var key = ($("apiKey").value || "").trim();
    if (!/^https?:\/\//i.test(url)) { settingsStatus("URL должен начинаться с http:// или https://", false); return; }
    if (!key) { settingsStatus("Введите API-ключ", false); return; }
    state.url = url;
    state.key = key;
    state.auto = $("autoRefresh").checked;
    localStorage.setItem(LS.url, url);
    localStorage.setItem(LS.key, key);
    localStorage.setItem(LS.auto, state.auto ? "1" : "0");
    settingsStatus("Проверяем связь…");
    checkWosbSession();
    fetchFeed(true).then(function () {
      if (state.connected) {
        settingsStatus("Связь есть, ключ принят.", true);
        closeSettings();
        startPolling();
      } else {
        settingsStatus("Сервер не ответил. Проверьте адрес и ключ.", false);
      }
    });
  }

  // ------------------------------------------------------------------ events
  $("settingsBtn").addEventListener("click", openSettings);
  $("emptyConnectBtn").addEventListener("click", openSettings);
  $("closeSettingsBtn").addEventListener("click", closeSettings);
  $("cancelSettingsBtn").addEventListener("click", closeSettings);
  $("settingsModal").addEventListener("click", function (e) {
    if (e.target === $("settingsModal")) closeSettings();
  });
  $("saveSettingsBtn").addEventListener("click", saveSettings);
  $("wosbLoginBtn").addEventListener("click", wosbIdLogin);
  $("refreshBtn").addEventListener("click", function () { fetchFeed(false); });
  $("clearBtn").addEventListener("click", clearFeed);
  $("toggleKeyBtn").addEventListener("click", function () {
    var input = $("apiKey");
    var show = input.type === "password";
    input.type = show ? "text" : "password";
    $("toggleKeyBtn").textContent = show ? "🙈" : "👁";
  });
  $("apiKey").addEventListener("keydown", function (e) {
    if (e.key === "Enter") saveSettings();
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeSettings();
  });

  // ------------------------------------------------------------------ init
  setConnected(false, state.key ? "Нет связи" : "Не подключено");
  updateEmpty();
  if (!state.key) {
    openSettings();
  } else {
    checkWosbSession();
    fetchFeed(true).then(startPolling);
  }
})();
