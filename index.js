const style = document.createElement("style");
style.textContent = `
  :root { color-scheme: dark; font: 16px/1.5 system-ui, sans-serif; background: #101719; color: #e4efed; }
  body { margin: 0; }
  main { width: min(100% - 2rem, 56rem); margin: clamp(2rem, 10vh, 7rem) auto; }
  h1 { font-size: clamp(2rem, 9vw, 4.5rem); letter-spacing: -.065em; line-height: 1; margin: 0 0 1rem; }
  p { color: #b5c6c3; }
  #actions, #downloads { display: flex; flex-wrap: wrap; gap: .6rem; }
  button, a { border: 1px solid #496762; border-radius: .4rem; padding: .55rem .8rem; font: inherit; }
  button { color: #10221d; background: #a6eac8; cursor: pointer; }
  button:disabled { opacity: .6; cursor: wait; }
  a { color: #b8f5d7; }
  pre { background: #172225; border: 1px solid #3a524e; border-radius: .5rem; padding: 1rem; overflow: auto; }
`;
document.head.append(style);

const main = document.createElement("main");
main.innerHTML = `
  <h1>Korporaatiotalo</h1>
  <p>WASM-runtime · C++-lähdekoodin generointi</p>
  <div id="actions"><button type="button" id="build">Rakenna uudelleen</button><div id="downloads"></div></div>
  <p id="status" role="status"></p>
  <pre hidden tabindex="0"><code id="source"></code></pre>
`;
document.body.append(main);

const button = main.querySelector("#build");
const status = main.querySelector("#status");
const downloads = main.querySelector("#downloads");
const source = main.querySelector("#source");
let activeRun;
let runtime;

function showDownload(label, filename, data, type) {
  const link = document.createElement("a");
  link.textContent = label;
  link.download = filename;
  link.href = URL.createObjectURL(new Blob([data], { type }));
  downloads.append(link);
}

function clearDownloads() {
  for (const link of downloads.children) URL.revokeObjectURL(link.href);
  downloads.replaceChildren();
}

function requestBuild() {
  runtime ??= new Worker(new URL("./runtime.js", import.meta.url), {
    type: "module",
    name: "korporaatiotalo",
  });

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => fail(new Error("WASM-runtimen vastaus aikakatkaistiin.")), 20_000);

    function fail(error) {
      clearTimeout(timeout);
      runtime.terminate();
      runtime = undefined;
      reject(error);
    }

    runtime.onerror = event => {
      event.preventDefault();
      fail(new Error(event.message || "WASM-runtimea ei voitu käynnistää."));
    };
    runtime.onmessageerror = () => fail(new Error("WASM-runtimen vastausta ei voitu lukea."));
    runtime.onmessage = ({ data }) => {
      clearTimeout(timeout);
      if (data.error) {
        fail(new Error(data.error));
        return;
      }
      resolve(data);
    };

    try {
      runtime.postMessage({ type: "build" });
    } catch (error) {
      fail(error);
    }
  });
}

async function run() {
  button.disabled = true;
  status.textContent = "Rakennetaan WASM-moduuleja ja käynnistetään C++-generointi…";
  clearDownloads();
  source.parentElement.hidden = true;
  source.textContent = "";

  try {
    const result = await requestBuild();
    source.textContent = result.source;
    source.parentElement.hidden = false;
    showDownload("Lataa C++", "korporaatiotalo.cpp", result.source, "text/x-c++src;charset=utf-8");
    showDownload("Lataa generaattori", "generator.wasm", result.generator, "application/wasm");
    showDownload("Lataa kirjoitin", "writer.wasm", result.writer, "application/wasm");
    status.textContent = `C++ valmis · 2 linkitettyä WASM-moduulia · ${result.lanes} rinnakkaista säiettä · taustaruntime`;
  } catch (error) {
    status.textContent = `WASM-suoritus epäonnistui. ${error.message}`;
  } finally {
    button.disabled = false;
  }
}

function start() {
  activeRun ??= run().finally(() => { activeRun = undefined; });
}

button.addEventListener("click", start);
start();
