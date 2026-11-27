let runtime;

export function requestBuild() {
  const worker = runtime ??= new Worker(new URL("./runtime.js", import.meta.url), {
    type: "module",
    name: "korporaatiotalo",
  });

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => fail(new Error("WASM-runtimen vastaus aikakatkaistiin.")), 20_000);

    function cleanup() {
      clearTimeout(timeout);
      worker.onmessage = null;
      worker.onmessageerror = null;
      worker.onerror = null;
    }

    function fail(error) {
      cleanup();
      worker.terminate();
      runtime = undefined;
      reject(error);
    }

    worker.onerror = event => {
      event.preventDefault();
      fail(new Error(event.message || "WASM-runtimea ei voitu käynnistää."));
    };
    worker.onmessageerror = () => fail(new Error("WASM-runtimen vastausta ei voitu lukea."));
    worker.onmessage = ({ data }) => {
      if (data.error) {
        fail(new Error(data.error));
        return;
      }
      cleanup();
      resolve(data);
    };

    try {
      worker.postMessage({ type: "build" });
    } catch (error) {
      fail(error);
    }
  });
}
