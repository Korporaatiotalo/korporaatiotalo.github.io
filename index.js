import { requestBuild } from "./client.js";
import { icon, wallpaper } from "./vectors.js";

const stylesheet = document.createElement("link");
stylesheet.rel = "stylesheet";
stylesheet.href = new URL("./workspace.css", import.meta.url);
document.head.append(stylesheet);

const panels = {
  code: { title: "C++-lähdekoodi", description: "Generoidun lähdekoodin esikatselu" },
  runtime: { title: "WASM-runtime", description: "Ajon tila ja rinnakkaiset säikeet" },
  files: { title: "Tiedostot", description: "C++ ja WASM ladattaviksi" },
};

const artifacts = [
  { key: "source", filename: "korporaatiotalo.cpp", type: "text/x-c++src;charset=utf-8", label: "C++-lähdekoodi", symbol: "code" },
  { key: "generator", filename: "generator.wasm", type: "application/wasm", label: "WASM-generaattori", symbol: "runtime" },
  { key: "writer", filename: "writer.wasm", type: "application/wasm", label: "WASM-kirjoitin", symbol: "runtime" },
];

function openButton(id, className, detail = "") {
  return `<button type="button" class="${className}" data-open="${id}" aria-controls="${id}-panel">
    <span class="app-icon">${icon(id)}</span><span>${panels[id].title}${detail}</span>
  </button>`;
}

const app = document.createElement("div");
app.className = "shell";
app.innerHTML = `
  <header class="topbar">
    <div class="identity"><span class="brand">${icon("brand")}</span><span>Korporaatiotalo</span></div>
    <div class="top-tools"><span class="health" data-phase="building"><span class="lamp"></span><span id="short-status" role="status">Rakennetaan</span></span>
    <button type="button" class="primary" id="build">${icon("play")}<span>Aja uudelleen</span></button></div>
  </header>
  <main class="workspace">
    ${wallpaper}
    <section class="home" aria-labelledby="workspace-title">
      <h1 id="workspace-title">Työtila</h1>
      <p>WebAssembly ja C++</p>
      <div class="launcher">${Object.entries(panels).map(([id, p]) =>
        openButton(id, "tile", `<small>${p.description}</small>`)).join("")}</div>
    </section>
    <div class="panels">
      ${Object.entries(panels).map(([id, p]) => `
        <dialog class="panel panel-${id}" id="${id}-panel" aria-labelledby="${id}-title">
          <div class="panel-bar">
            <span class="panel-icon">${icon(id)}</span><h2 id="${id}-title">${p.title}</h2>
            <div class="panel-controls">
              <button type="button" class="icon-button minimize" aria-label="Pienennä ikkuna" title="Pienennä">${icon("minimize")}</button>
              <button type="button" class="icon-button close" aria-label="Sulje" title="Sulje">${icon("close")}</button>
            </div>
          </div>
          <div class="panel-body"></div>
        </dialog>`).join("")}
    </div>
  </main>
  <nav class="dock" aria-label="Työtilan sovellukset">
    <span class="dock-label">${icon("monitor")} Työpöytä</span>
    ${Object.keys(panels).map(id => openButton(id, "dock-button")).join("")}
  </nav>
`;
document.body.append(app);

const workspace = app.querySelector(".workspace");
const buildButton = app.querySelector("#build");
const health = app.querySelector(".health");
const shortStatus = app.querySelector("#short-status");
const desktop = matchMedia("(min-width: 1060px) and (pointer: fine)");
const windows = new Set(["code", "runtime"]);
const dialogs = Object.fromEntries(Object.keys(panels).map(id => [id, app.querySelector(`#${id}-panel`)]));
const launchers = [...app.querySelectorAll("[data-open]")];
let front = "code";
let mobilePanel = null;
let modalOpener = null;
let layer = 0;
let phase = "building";
let result;
let errorMessage = "";
const downloadUrls = new Map();

const codeBody = dialogs.code.querySelector(".panel-body");
const runtimeBody = dialogs.runtime.querySelector(".panel-body");
const filesBody = dialogs.files.querySelector(".panel-body");
codeBody.innerHTML = '<div class="file-tab"><span>korporaatiotalo.cpp</span><a class="file-download" download="korporaatiotalo.cpp" hidden>Lataa C++</a></div><p class="empty"></p><pre tabindex="0" aria-label="Generoitu C++-lähdekoodi" hidden><code></code></pre>';
runtimeBody.innerHTML = '<p class="runtime-state"></p><dl class="metrics"><div><dt>Linkitetyt moduulit</dt><dd>–</dd></div><div><dt>Rinnakkaiset säikeet</dt><dd>–</dd></div></dl><ul class="lanes" aria-label="WASM-säikeet"></ul>';
filesBody.innerHTML = '<p class="empty"></p><ul class="file-list" hidden></ul>';

function render() {
  const ready = phase === "ready";
  const building = phase === "building";
  const message = ready ? "Ajo valmis" : building ? "WASM-moduuleja rakennetaan…" : errorMessage;
  shortStatus.textContent = ready ? "Ajo valmis" : building ? "Rakennetaan" : "Ajo epäonnistui";
  health.dataset.phase = phase;
  buildButton.disabled = building;
  for (const placeholder of [codeBody.querySelector(".empty"), filesBody.querySelector(".empty")]) {
    placeholder.textContent = message;
    placeholder.hidden = ready;
  }
  codeBody.querySelector("pre").hidden = !ready;
  codeBody.querySelector("code").textContent = result?.source ?? "";
  const codeDownload = codeBody.querySelector("a");
  codeDownload.hidden = !ready;
  if (ready) codeDownload.href = downloadUrls.get("source");
  else codeDownload.removeAttribute("href");

  runtimeBody.querySelector(".runtime-state").textContent = message;
  const [modules, lanes] = runtimeBody.querySelectorAll("dd");
  modules.textContent = ready ? "2" : "–";
  lanes.textContent = result?.lanes ?? "–";
  const laneList = runtimeBody.querySelector(".lanes");
  laneList.replaceChildren();
  for (let lane = 1; lane <= (result?.lanes ?? 0); lane++) {
    const item = document.createElement("li");
    item.innerHTML = `<span class="lane-dot"></span><span>Säie ${lane}</span><span>Valmis</span>`;
    laneList.append(item);
  }

  const list = filesBody.querySelector(".file-list");
  list.hidden = !ready;
  list.replaceChildren();
  if (ready) {
    for (const file of artifacts) {
      const item = document.createElement("li");
      item.innerHTML = `<a download="${file.filename}"><span class="app-icon">${icon(file.symbol)}</span>
        <span>${file.filename}<small>${file.label}</small></span>${icon("download")}</a>`;
      item.firstElementChild.href = downloadUrls.get(file.key);
      list.append(item);
    }
  }
}

function activePanel() {
  return desktop.matches ? front : mobilePanel;
}

function syncPanels() {
  for (const [id, dialog] of Object.entries(dialogs)) {
    const visible = desktop.matches ? windows.has(id) : mobilePanel === id;
    if (!visible && dialog.open) dialog.close();
  }
  for (const [id, dialog] of Object.entries(dialogs)) {
    const visible = desktop.matches ? windows.has(id) : mobilePanel === id;
    if (visible && !dialog.open) {
      if (desktop.matches) dialog.show();
      else dialog.showModal();
    }
    dialog.classList.toggle("front", activePanel() === id);
  }
  for (const button of launchers) {
    button.setAttribute("aria-expanded", String(dialogs[button.dataset.open].open));
    if (desktop.matches) button.removeAttribute("aria-haspopup");
    else button.setAttribute("aria-haspopup", "dialog");
  }
}

function raise(id) {
  if (front !== id || !dialogs[id].style.zIndex) {
    dialogs[id].style.zIndex = ++layer;
  }
  front = id;
}

function openPanel(id, opener) {
  if (desktop.matches) {
    windows.delete(id);
    windows.add(id);
    raise(id);
  } else {
    mobilePanel = id;
    modalOpener = opener;
  }
  syncPanels();
  if (desktop.matches) dialogs[id].querySelector(".close").focus({ preventScroll: true });
}

function closePanel(id) {
  if (desktop.matches) {
    windows.delete(id);
    if (front === id) {
      front = null;
      const last = [...windows].at(-1);
      if (last) raise(last);
    }
  } else {
    mobilePanel = null;
  }
  syncPanels();
  const fallback = launchers.find(button =>
    button.dataset.open === id && button.matches(desktop.matches ? ".dock-button" : ".tile"));
  (desktop.matches ? fallback : modalOpener ?? fallback)?.focus({ preventScroll: true });
  modalOpener = null;
}

function resetLayout() {
  const focusedPanel = document.activeElement?.closest(".panel")?.id.replace("-panel", "");
  for (const dialog of Object.values(dialogs)) {
    if (dialog.open) dialog.close();
    dialog.style.removeProperty("--x");
    dialog.style.removeProperty("--y");
  }
  if (desktop.matches && mobilePanel) {
    windows.delete(mobilePanel);
    windows.add(mobilePanel);
    raise(mobilePanel);
  }
  if (!desktop.matches) modalOpener = null;
  mobilePanel = !desktop.matches ? focusedPanel ?? null : null;
  syncPanels();
}

function enableDrag(id, dialog) {
  const bar = dialog.querySelector(".panel-bar");
  let drag;
  bar.addEventListener("pointerdown", event => {
    if (!desktop.matches || event.button !== 0 || event.target.closest("button")) return;
    const box = dialog.getBoundingClientRect();
    drag = { pointer: event.pointerId, x: event.clientX - box.left, y: event.clientY - box.top };
    bar.setPointerCapture(event.pointerId);
  });
  bar.addEventListener("pointermove", event => {
    if (!desktop.matches || drag?.pointer !== event.pointerId) return;
    const bounds = workspace.getBoundingClientRect();
    const x = Math.min(Math.max(event.clientX - bounds.left - drag.x, 0), Math.max(0, bounds.width - dialog.offsetWidth));
    const y = Math.min(Math.max(event.clientY - bounds.top - drag.y, 0), Math.max(0, bounds.height - dialog.offsetHeight));
    dialog.style.setProperty("--x", `${x}px`);
    dialog.style.setProperty("--y", `${y}px`);
  });
  bar.addEventListener("lostpointercapture", () => { drag = undefined; });
  dialog.addEventListener("pointerdown", () => {
    if (!desktop.matches) return;
    windows.delete(id);
    windows.add(id);
    raise(id);
    syncPanels();
  });
}

for (const button of launchers) button.addEventListener("click", () => openPanel(button.dataset.open, button));
for (const [id, dialog] of Object.entries(dialogs)) {
  dialog.querySelector(".close").addEventListener("click", () => closePanel(id));
  dialog.querySelector(".minimize").addEventListener("click", () => closePanel(id));
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    closePanel(id);
  });
  dialog.addEventListener("click", event => {
    if (desktop.matches || event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closePanel(id);
  });
  enableDrag(id, dialog);
}
desktop.addEventListener("change", resetLayout);
if (desktop.matches) {
  raise("runtime");
  raise("code");
}
syncPanels();

async function run() {
  if (phase === "building" && buildButton.disabled) return;
  phase = "building";
  result = undefined;
  for (const url of downloadUrls.values()) URL.revokeObjectURL(url);
  downloadUrls.clear();
  render();

  try {
    result = await requestBuild();
    for (const { key, type } of artifacts) {
      downloadUrls.set(key, URL.createObjectURL(new Blob([result[key]], { type })));
    }
    phase = "ready";
  } catch (error) {
    errorMessage = `WASM-ajo epäonnistui. ${error.message}`;
    phase = "error";
  }
  render();
}

buildButton.addEventListener("click", run);
run();
