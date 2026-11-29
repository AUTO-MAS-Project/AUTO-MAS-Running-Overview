const panel = connectPanel();
const cards = document.querySelector("#cards");
const picker = document.querySelector("#picker");
const status = document.querySelector("#status");
const rows = new Map();
const pendingFrames = new Set();
const labels = [
  "targets",
  "desktop",
  "show",
  "unavailable",
  "empty",
  "none",
  "failed",
  "unsupported",
  "loading",
  "saveFailed",
  "running",
];
let messages = {};
let targets = [];
let connectedDesktop;
let hidden = new Set();
let ready = false;
let saving = false;
let active = true;
let warning = "";
let listRevision = 0;
let localeRevision = 0;
let timer;

function text(key) {
  return messages["panel." + key] || "";
}
function label(target) {
  return target.desktop ? text("desktop") : target.installation + " · " + target.name;
}

function createCard(target) {
  const node = document.querySelector("#card").content.firstElementChild.cloneNode(true);
  const canvas = node.querySelector("canvas");
  const placeholder = node.querySelector(".placeholder");
  const button = node.querySelector("button");
  let visible = false;
  let reading = false;
  let revision = 0;
  let tick;
  let messageKey = "loading";

  function empty(key) {
    messageKey = key;
    canvas.hidden = true;
    placeholder.hidden = false;
    placeholder.textContent = text(key);
  }
  async function read(current) {
    const key = target.key;
    if (pendingFrames.has(key)) {
      tick = setTimeout(() => read(current), 1000);
      return;
    }
    pendingFrames.add(key);
    try {
      const frame = await panel.requestLocal("POST", "/frame", {
        key: target.key,
        sessionId: target.sessionId,
      });
      if (current !== revision) return;
      if (frame.ok && frame.data.jpeg) {
        const jpeg = Uint8Array.from(atob(frame.data.jpeg), (c) => c.charCodeAt(0));
        const image = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }));
        try {
          if (current !== revision) return;
          if (canvas.width !== image.width || canvas.height !== image.height) {
            canvas.width = image.width;
            canvas.height = image.height;
          }
          canvas.getContext("2d").drawImage(image, 0, 0);
          canvas.hidden = false;
          placeholder.hidden = true;
        } finally {
          image.close();
        }
      } else {
        empty("unavailable");
      }
    } catch {
      if (current === revision) empty("unavailable");
    } finally {
      pendingFrames.delete(key);
      if (current === revision) tick = setTimeout(() => read(current), 1000);
    }
  }
  function sync() {
    const wanted = visible && !document.hidden && target.preview;
    if (wanted === reading) return;
    reading = wanted;
    const current = ++revision;
    clearTimeout(tick);
    empty(target.preview ? "loading" : "unavailable");
    if (wanted) void read(current);
  }
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  });
  observer.observe(node);
  button.addEventListener("click", () => panel.showDesktopSession().catch(() => {}));
  function update(next) {
    if (target.sessionId !== next.sessionId) {
      revision++;
      clearTimeout(tick);
      reading = false;
      empty("loading");
    }
    target = next;
    node.querySelector("strong").textContent = label(target);
    node.querySelector(".running").textContent = text("running");
    canvas.setAttribute("aria-label", label(target));
    button.hidden = !target.desktop;
    button.setAttribute("aria-label", text("show"));
    if (!target.preview) empty("unavailable");
    placeholder.textContent = text(messageKey);
    sync();
  }
  update(target);
  return {
    node,
    update,
    close() {
      observer.disconnect();
      visible = false;
      sync();
      node.remove();
    },
  };
}

function render() {
  const selected = targets.filter((target) => !hidden.has(target.key));
  const keys = new Set(selected.map((target) => target.key));
  for (const [key, card] of rows) {
    if (!keys.has(key)) {
      card.close();
      rows.delete(key);
    }
  }
  selected.forEach((target, index) => {
    let card = rows.get(target.key);
    if (!card) {
      card = createCard(target);
      rows.set(target.key, card);
    } else {
      card.update(target);
    }
    if (cards.children[index] !== card.node)
      cards.insertBefore(card.node, cards.children[index] || null);
  });
  status.textContent = text(warning || (selected.length ? "" : targets.length ? "none" : "empty"));
  picker.hidden = !targets.length;
  picker.querySelector("summary").textContent = text("targets");
  const group = picker.querySelector("fieldset");
  group.disabled = saving;
  const focus = document.activeElement?.dataset.key;
  group.replaceChildren(
    ...targets.map((target) => {
      const item = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = !hidden.has(target.key);
      check.dataset.key = target.key;
      check.addEventListener("change", () => select(target.key, check.checked));
      item.append(check, label(target));
      return item;
    }),
  );
  if (focus)
    Array.from(group.elements)
      .find((input) => input.dataset.key === focus)
      ?.focus();
}

async function select(key, enabled) {
  if (saving) return;
  saving = true;
  const before = new Set(hidden);
  if (enabled) hidden.delete(key);
  else hidden.add(key);
  render();
  try {
    const saved = await panel.request("POST", "/preferences", { key, enabled });
    if (!saved.ok || !Array.isArray(saved.data)) throw new Error();
    hidden = new Set(saved.data);
    warning = "";
  } catch {
    hidden = before;
    warning = "saveFailed";
  } finally {
    saving = false;
    if (active) render();
  }
}

async function refresh() {
  const generation = ++listRevision;
  clearTimeout(timer);
  if (!active || !ready) return;
  if (document.hidden) {
    targets = [];
    render();
    return;
  }
  try {
    const response = await panel.requestLocal("GET", "/targets");
    if (!response.ok) throw new Error("targets_failed");
    const list = response.data;
    if (generation !== listRevision || !active || !list) return;
    targets = list.targets.filter(
      (target) =>
        !target.desktop || connectedDesktop === undefined || target.sessionId === connectedDesktop,
    );
    warning = list.failed ? "failed" : "";
  } catch (error) {
    if (generation !== listRevision || !active) return;
    targets = [];
    warning = error.message === "local_tool_unavailable" ? "unsupported" : "failed";
  } finally {
    if (active && generation === listRevision) {
      render();
      timer = setTimeout(refresh, 5000);
    }
  }
}

async function translate() {
  const current = ++localeRevision;
  const result = await panel.translate(labels.map((key) => "panel." + key));
  if (!active || current !== localeRevision) return;
  messages = result.messages;
  document.documentElement.lang = result.locale;
  render();
}
panel.onStateChange(() => {
  void translate().catch(() => {});
});
document.addEventListener("pointerdown", (event) => {
  if (!picker.contains(event.target)) picker.open = false;
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && picker.open) {
    picker.open = false;
    picker.querySelector("summary").focus();
  }
});
document.addEventListener("visibilitychange", refresh);
panel.onDesktopSessionChange?.((sessionId) => {
  connectedDesktop = sessionId;
  targets = targets.filter((target) => !target.desktop);
  render();
  void refresh();
});
window.addEventListener("pagehide", () => {
  active = false;
  clearTimeout(timer);
  for (const card of rows.values()) card.close();
});
async function start() {
  await panel.getContext();
  await translate();
  if (!panel.requestLocal) {
    warning = "unsupported";
    render();
    return;
  }
  const prefs = await panel.request("GET", "/preferences");
  if (!prefs.ok || !Array.isArray(prefs.data)) throw new Error();
  hidden = new Set(prefs.data);
  ready = true;
  await refresh();
}
void start().catch(() => {
  warning = "failed";
  render();
});
