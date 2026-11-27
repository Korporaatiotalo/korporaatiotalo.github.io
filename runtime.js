import { buildGenerator, buildWriter, laneCount } from "./wasm.js";

let buildInProgress;

function runLane(lane, writerModule, generatorModule) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./worker.js", import.meta.url), {
      type: "module",
      name: `wasm-${lane}`,
    });

    const timeout = setTimeout(() => {
      finish(reject, new Error(`Säie ${lane + 1} aikakatkaistiin.`));
    }, 15_000);

    function finish(settle, value) {
      clearTimeout(timeout);
      worker.terminate();
      settle(value);
    }

    worker.onmessage = ({ data }) => {
      if (data.error) {
        finish(reject, new Error(data.error));
        return;
      }
      finish(resolve, data.fragment);
    };
    worker.onerror = event => finish(reject, new Error(event.message || "Säikeen käynnistys epäonnistui."));
    worker.onmessageerror = () => finish(reject, new Error("Säikeen tulosta ei voitu lukea."));

    try {
      worker.postMessage({ lane, writerModule, generatorModule });
    } catch (error) {
      finish(reject, error);
    }
  });
}

async function build() {
  const writer = buildWriter();
  const generator = buildGenerator();
  const [writerModule, generatorModule] = await Promise.all([
    WebAssembly.compile(writer),
    WebAssembly.compile(generator),
  ]);
  const results = await Promise.allSettled(
    Array.from({ length: laneCount }, (_, lane) => runLane(lane, writerModule, generatorModule)),
  );
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const source = results.map(result => {
    if (result.status === "rejected") throw result.reason;
    return decoder.decode(result.value);
  }).join("\n");
  return { source, writer, generator, lanes: results.length };
}

function listen(port) {
  port.onmessage = async ({ data }) => {
    if (data?.type !== "build") return;
    buildInProgress ??= build().finally(() => { buildInProgress = undefined; });
    try {
      port.postMessage(await buildInProgress);
    } catch (error) {
      port.postMessage({ error: error.message });
    }
  };
}

if ("onconnect" in self) {
  self.onconnect = ({ ports: [port] }) => listen(port);
} else {
  listen(self);
}
