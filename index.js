const sessionLifetime = 5 * 60 * 1000;
const pageSize = 65_536;
const encoder = new TextEncoder();

function unsigned(value) {
  const bytes = [];
  do {
    const low = value & 0x7f;
    value >>>= 7;
    bytes.push(value ? low | 0x80 : low);
  } while (value);
  return bytes;
}

function signed(value) {
  const bytes = [];
  let more;
  do {
    const low = value & 0x7f;
    value >>= 7;
    more = value !== ((low & 0x40) ? -1 : 0);
    bytes.push(more ? low | 0x80 : low);
  } while (more);
  return bytes;
}

const sized = bytes => [...unsigned(bytes.length), ...bytes];
const vector = entries => [...unsigned(entries.length), ...entries.flat()];
const section = (id, payload) => [id, ...sized(payload)];
const name = value => sized(encoder.encode(value));
const i32 = 0x7f;
const signature = ({ params, results }) => [0x60, ...sized(Array(params).fill(i32)), ...sized(Array(results).fill(i32))];
const limits = [1, 1, 1];
const get = index => [0x20, ...unsigned(index)];
const set = index => [0x21, ...unsigned(index)];
const constant = value => [0x41, ...signed(value)];
const call = index => [0x10, ...unsigned(index)];
const store32 = [0x36, 2, 0];
const load32 = [0x28, 2, 0];
const args = (...indices) => indices.flatMap(get);

function defineFunction(label, params, results, instructions, locals = 0) {
  return { label, params, results, instructions, locals };
}

function buildModule({ imports = [], memoryFrom, ownsMemory = false, functions }) {
  const importEntries = imports.map(([module, label], index) => [
    ...name(module), ...name(label), 0, ...unsigned(index),
  ]);
  if (memoryFrom) importEntries.push([...name(memoryFrom), ...name("memory"), 2, ...limits]);

  const exports = functions.map(({ label }, index) => [
    ...name(label), 0, ...unsigned(imports.length + index),
  ]);
  if (ownsMemory) exports.push([...name("memory"), 2, 0]);

  const bodies = functions.map(({ locals, instructions }) => {
    const declarations = locals ? [1, ...unsigned(locals), i32] : [0];
    return sized([...declarations, ...instructions, 0x0b]);
  });
  return Uint8Array.of(
    0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, vector([...imports.map(([, , params, results]) => ({ params, results })), ...functions].map(signature))),
    ...(importEntries.length ? section(2, vector(importEntries)) : []),
    ...section(3, vector(functions.map((_, index) => unsigned(imports.length + index)))),
    ...(ownsMemory ? section(5, [1, ...limits]) : []),
    ...section(7, vector(exports)),
    ...section(10, vector(bodies)),
  );
}

function cap(local, max) {
  // select(value, max, value < max)
  return [...get(local), ...constant(max), ...get(local), ...constant(max), 0x48, 0x1b];
}

function extent(input, percent, limit, output) {
  return [
    ...get(input), ...constant(percent), 0x6c, ...constant(100), 0x6e, ...set(output),
    ...cap(output, limit), ...set(output),
  ];
}

function frame(label, mode, widthPercent, heightPercent, maxWidth, maxHeight, bottom = false) {
  const centeredX = [...get(0), ...get(2), 0x6b, ...constant(2), 0x6e];
  const freeY = [...get(1), ...get(3), 0x6b];
  return defineFunction(label, 2, 5, [
    ...extent(0, widthPercent, maxWidth, 2),
    ...extent(1, heightPercent, maxHeight, 3),
    ...constant(mode), ...centeredX, ...freeY,
    ...(bottom ? [] : [...constant(2), 0x6e]),
    ...args(2, 3),
  ], 2);
}

const poolColumns = 2;
const poolSlots = 4;
const poolCursorAddress = 24;
const invalidSlot = constant(-1);

function stepToward(current, target) {
  return [
    ...get(current), ...constant(1), ...invalidSlot,
    ...get(current), ...get(target), 0x48, 0x1b, 0x6a, // Add one toward a greater target, otherwise subtract one.
  ];
}

const poolModuleSpecs = {
  pooladapter: {
    functions: [defineFunction("valid", 1, 1, [...get(0), ...constant(poolSlots), 0x49])],
  },
  poolchain: {
    functions: [defineFunction("next", 1, 1, [
      ...get(0), ...constant(1), 0x6a, ...set(1),
      ...get(1), ...invalidSlot, ...get(1), ...constant(poolSlots), 0x49, 0x1b,
    ], 1)],
  },
  poolring: {
    imports: [["poolchain", "next", 1, 1]],
    functions: [defineFunction("next", 1, 1, [
      ...get(0), ...call(0), ...set(1),
      ...get(1), ...constant(0), ...get(1), ...constant(0), 0x4e, 0x1b,
    ], 1)],
  },
  poolgrid: {
    functions: [defineFunction("position", 1, 2, [
      ...get(0), ...constant(poolColumns), 0x70,
      ...get(0), ...constant(poolColumns), 0x6e,
    ])],
  },
  poolmatrix: {
    functions: [defineFunction("slot", 2, 1, [
      ...get(1), ...constant(poolColumns), 0x6c, ...get(0), 0x6a,
    ])],
  },
  poolmesh: {
    imports: [["poolgrid", "position", 1, 2], ["poolmatrix", "slot", 2, 1]],
    functions: [defineFunction("hop", 2, 1, [
      ...get(0), ...get(1), 0x46, 0x04, 0x40, ...get(0), 0x0f, 0x0b,
      ...get(0), ...call(0), ...set(3), ...set(2),
      ...get(1), ...call(0), ...set(5), ...set(4),
      // Advance one adjacent cell. Horizontal moves precede vertical moves.
      ...get(2), ...get(4), 0x47, 0x04, 0x40,
      ...stepToward(2, 4), ...get(3), ...call(1), 0x0f, 0x0b,
      ...get(2), ...stepToward(3, 5), ...call(1),
    ], 4)],
  },
  poolbridge: {
    imports: [["poolmesh", "hop", 2, 1]],
    functions: [defineFunction("hop", 2, 1, [...args(0, 1), ...call(0)])],
  },
  poolpath: {
    imports: [["pooladapter", "valid", 1, 1], ["poolbridge", "hop", 2, 1]],
    functions: [defineFunction("hop", 2, 1, [
      ...get(0), ...call(0), ...get(1), ...call(0), 0x71, 0x45,
      0x04, 0x40, ...invalidSlot, 0x0f, 0x0b,
      ...args(0, 1), ...call(1),
    ])],
  },
  poollane: {
    imports: [["poolring", "next", 1, 1]],
    functions: [defineFunction("advance", 1, 1, [...get(0), ...call(0)])],
  },
  poolcontroller: {
    imports: [["poollane", "advance", 1, 1]],
    memoryFrom: "entry",
    functions: [defineFunction("take", 0, 1, [
      ...constant(poolCursorAddress), ...load32, ...set(0),
      ...constant(poolCursorAddress), ...get(0), ...call(0), ...store32,
      ...get(0),
    ], 1)],
  },
  poolroute: {
    imports: [
      ["poolpath", "hop", 2, 1],
      ["poolgrid", "position", 1, 2],
    ],
    functions: [defineFunction("describe", 2, 4, [
      ...get(1), ...args(0, 1), ...call(0), ...get(1), ...call(1),
    ])],
  },
};

const desktopMinWidth = 1024;
const tabletMinWidth = 600;
// All coordinates are CSS pixels. A frame is [mode, x, y, width, height].
const moduleSpecs = {
  entry: {
    ownsMemory: true,
    functions: [defineFunction("start", 0, 0, [...constant(0), ...constant(1), ...store32])],
  },
  passthrough: {
    functions: [defineFunction("forward", 5, 5, args(0, 1, 2, 3, 4))],
  },
  exit: {
    memoryFrom: "entry",
    functions: [defineFunction("clear", 0, 0, [
      ...constant(0), ...constant(0), ...constant(pageSize), 0xfc, 0x0b, 0,
    ])],
  },
  browser: {
    functions: [defineFunction("dimensions", 2, 2, [
      // Clamp each dimension to at least zero and cap it before geometry multiplies it.
      ...[0, 1].flatMap(index => [
        ...cap(index, 32_768), ...constant(0), ...get(index), ...constant(0), 0x4e, 0x1b,
      ]),
    ])],
  },
  viewport: {
    functions: [defineFunction("mode", 1, 1, [
      ...get(0), ...constant(tabletMinWidth), 0x48, 0x04, 0x40, ...constant(3), 0x0f, 0x0b,
      ...get(0), ...constant(desktopMinWidth), 0x48, 0x04, 0x40, ...constant(2), 0x0f, 0x0b,
      ...constant(1),
    ])],
  },
  window: { functions: [frame("center", 1, 80, 80, 960, 720)] },
  desktop: {
    imports: [["window", "center", 2, 5]],
    functions: [defineFunction("layout", 2, 5, [...args(0, 1), ...call(0)])],
  },
  dialog: {
    functions: [
      frame("center", 2, 90, 85, 640, 560),
      frame("bottom", 3, 100, 80, 32_768, 32_768, true),
    ],
  },
  tablet: {
    imports: [["dialog", "center", 2, 5]],
    functions: [defineFunction("layout", 2, 5, [...args(0, 1), ...call(0)])],
  },
  mobile: {
    imports: [["dialog", "bottom", 2, 5]],
    functions: [defineFunction("layout", 2, 5, [...args(0, 1), ...call(0)])],
  },
  ...poolModuleSpecs,
  index: {
    imports: [
      ["entry", "start", 0, 0],
      ["exit", "clear", 0, 0],
      ["browser", "dimensions", 2, 2],
      ["viewport", "mode", 1, 1],
      ["desktop", "layout", 2, 5],
      ["tablet", "layout", 2, 5],
      ["mobile", "layout", 2, 5],
      ["passthrough", "forward", 5, 5],
    ],
    memoryFrom: "entry",
    functions: [
      defineFunction("start", 0, 0, call(0)),
      defineFunction("clear", 0, 0, call(1)),
      defineFunction("update", 2, 0, [
        ...args(0, 1), ...call(2), ...set(1), ...set(0),
        ...get(0), ...call(3), ...set(2),
        // Route to one geometry module, keeping the output on the stack until forwarding it.
        0x02, 0x40,
        ...get(2), ...constant(1), 0x46, 0x04, 0x40,
        ...args(0, 1), ...call(4), ...call(7), ...[7, 6, 5, 4, 3].flatMap(set), 0x0c, 1, 0x0b,
        ...get(2), ...constant(2), 0x46, 0x04, 0x40,
        ...args(0, 1), ...call(5), ...call(7), ...[7, 6, 5, 4, 3].flatMap(set), 0x0c, 1, 0x0b,
        ...args(0, 1), ...call(6), ...call(7), ...[7, 6, 5, 4, 3].flatMap(set),
        0x0b,
        ...[3, 4, 5, 6, 7].flatMap((local, index) => [
          ...constant(4 + index * 4), ...get(local), ...store32,
        ]),
      ], 6),
      defineFunction("layout", 0, 5, [4, 8, 12, 16, 20].flatMap(address => [...constant(address), ...load32])),
    ],
  },
};

const genesisHash = new Uint8Array(32);

function blockHeader(index, previousHash) {
  // A fresh key is used for each chain. The block index gives each block a unique 96-bit IV.
  const iv = new Uint8Array(12);
  new DataView(iv.buffer).setUint32(8, index);
  const header = new Uint8Array(iv.length + previousHash.length);
  header.set(iv);
  header.set(previousHash, iv.length);
  return { header, algorithm: { name: "AES-GCM", iv, additionalData: header } };
}

async function hashBlock(header, ciphertext) {
  const bytes = new Uint8Array(header.length + ciphertext.length);
  bytes.set(header);
  bytes.set(ciphertext, header.length);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

async function sealBlock(key, index, previousHash, plaintext) {
  const { header, algorithm } = blockHeader(index, previousHash);
  try {
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt(algorithm, key, plaintext));
    return { ciphertext, hash: await hashBlock(header, ciphertext) };
  } finally {
    plaintext.fill(0);
  }
}

async function openBlock(key, index, previousHash, block) {
  const { header, algorithm } = blockHeader(index, previousHash);
  const hash = await hashBlock(header, block.ciphertext);
  if (hash.length !== block.hash.length || !hash.every((byte, i) => byte === block.hash[i])) {
    throw new Error("Istunnon lohkoketjun eheystarkistus epäonnistui.");
  }
  return new Uint8Array(await crypto.subtle.decrypt(algorithm, key, block.ciphertext));
}

async function buildChain(key, expiresAt) {
  const chain = [];
  let previousHash = genesisHash;
  for (const spec of Object.values(moduleSpecs)) {
    const block = await sealBlock(key, chain.length, previousHash, buildModule(spec));
    chain.push(block);
    previousHash = block.hash;
  }
  const environment = new Uint8Array(8);
  new DataView(environment.buffer).setFloat64(0, expiresAt);
  chain.push(await sealBlock(key, chain.length, previousHash, environment));
  return chain;
}

async function loadChain(key, chain) {
  const names = Object.keys(moduleSpecs);
  if (chain.length !== names.length + 1) throw new Error("Istunnon lohkoketju on puutteellinen.");

  const compiled = Object.create(null);
  let previousHash = genesisHash;
  for (const [index, name] of names.entries()) {
    const block = chain[index];
    const bytes = await openBlock(key, index, previousHash, block);
    try {
      compiled[name] = new WebAssembly.Module(bytes);
    } finally {
      bytes.fill(0);
    }
    previousHash = block.hash;
  }

  const environment = await openBlock(key, names.length, previousHash, chain[names.length]);
  const expiresAt = new DataView(environment.buffer).getFloat64(0);
  environment.fill(0);
  return { compiled, expiresAt };
}

function dependenciesFor(name, compiled) {
  const dependencies = Object.create(null);
  function visit(moduleName) {
    if (dependencies[moduleName]) return;

    const module = compiled[moduleName];
    for (const dependency of WebAssembly.Module.imports(module)) visit(dependency.module);
    dependencies[moduleName] = module;
  }
  visit(name);
  return dependencies;
}

function instantiateModules(compiled) {
  const linked = Object.create(null);
  for (const [name, module] of Object.entries(compiled)) {
    linked[name] = new WebAssembly.Instance(module, linked).exports;
  }
  return linked;
}

function servePoolWorker() {
  let operations;
  self.onmessage = ({ data }) => {
    const { id, init, operation, args } = data;
    try {
      if (init) {
        operations = instantiateModules(init.modules)[init.name];
        self.postMessage({ id });
        return;
      }
      const result = operations[operation](...args);
      self.postMessage({ id, result });
    } catch (error) {
      self.postMessage({ id, error: error.message });
    }
  };
}

function startPoolWorkers(compiled, onFailure) {
  const workers = new Map();
  const requests = new Map();
  let nextId = 0;

  function close(reason) {
    for (const worker of workers.values()) worker.terminate();
    workers.clear();
    for (const { reject } of requests.values()) reject(reason);
    requests.clear();
  }

  function send(worker, message) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      requests.set(id, { worker, resolve, reject });
      try {
        worker.postMessage({ id, ...message });
      } catch (error) {
        requests.delete(id);
        reject(error);
      }
    });
  }

  function run(name, operation, ...args) {
    const worker = workers.get(name);
    if (!worker) return Promise.reject(new Error(`Poolisäie ${name} ei ole käytössä.`));
    return send(worker, { operation, args });
  }

  const ready = (async () => {
    const tasks = [];
    try {
      for (const name of Object.keys(poolModuleSpecs)) {
        const worker = new Worker(import.meta.url, { type: "module", name });
        workers.set(name, worker);
        worker.onmessage = ({ data: { id, result, error } }) => {
          const request = requests.get(id);
          if (request?.worker !== worker) return;

          requests.delete(id);
          if (error !== undefined) request.reject(new Error(error));
          else request.resolve(result);
        };
        worker.onerror = event => {
          event.preventDefault();
          onFailure(new Error(event.message || `Poolisäie ${name} pysähtyi.`));
        };
        worker.onmessageerror = () => onFailure(new Error(`Poolisäikeen ${name} viestiä ei voitu lukea.`));
        tasks.push(send(worker, { init: { name, modules: dependenciesFor(name, compiled) } }));
      }
    } catch (error) {
      // A constructor can fail after earlier workers have already started.
      close(error);
      await Promise.allSettled(tasks);
      throw error;
    }
    await Promise.all(tasks);
  })();

  return {
    ready,
    close,
    run,
    async nextPoolRoute(source) {
      if (!await run("pooladapter", "valid", source)) return [-1, -1, -1, -1];
      const target = await run("poolcontroller", "take");
      return run("poolroute", "describe", source, target);
    },
    poolHop(source, target) {
      return run("poolpath", "hop", source, target);
    },
  };
}

let session;

function closeSession(reason = new Error("Istunto päättyi.")) {
  if (!session) return;

  clearTimeout(session.timeout);
  clearTimeout(session.workerTimeout);
  session.pool?.close(reason);
  session.runtime?.clear();
  session = undefined;
}

function updateViewport() {
  if (!session) return;
  if (Date.now() >= session.expiresAt) {
    closeSession();
    return;
  }
  const { clientWidth, clientHeight } = document.documentElement;
  session.runtime?.update(clientWidth, clientHeight);
}

async function startSession() {
  if (session) return;

  const expiresAt = Date.now() + sessionLifetime;
  const pending = { expiresAt, timeout: setTimeout(closeSession, sessionLifetime) };
  session = pending;

  try {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const chain = await buildChain(key, expiresAt);
    const loaded = await loadChain(key, chain);
    if (session !== pending) return;
    const handleWorkerFailure = error => {
      if (session !== pending) return;
      closeSession(error);
      console.error("WASM-poolin säie pysähtyi.", error);
    };
    pending.pool = startPoolWorkers(loaded.compiled, handleWorkerFailure);
    pending.workerTimeout = setTimeout(() => {
      handleWorkerFailure(new Error("Poolisäikeiden käynnistys aikakatkaistiin."));
    }, 15_000);
    await pending.pool.ready;
    clearTimeout(pending.workerTimeout);
    if (session !== pending) return;
    if (loaded.expiresAt <= Date.now()) {
      closeSession();
      return;
    }
    const { index: runtime } = instantiateModules(dependenciesFor("index", loaded.compiled));
    runtime.start();
    Object.assign(pending, { chain, runtime });
    updateViewport();
  } catch (error) {
    if (session === pending) {
      closeSession(error);
      console.error("WASM-istunnon käynnistys epäonnistui.", error);
    }
  }
}

if (typeof document === "undefined") {
  servePoolWorker();
} else {
  addEventListener("resize", updateViewport);
  addEventListener("pagehide", () => closeSession());
  addEventListener("pageshow", event => {
    if (event.persisted) void startSession();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") updateViewport();
  });

  void startSession();
}
