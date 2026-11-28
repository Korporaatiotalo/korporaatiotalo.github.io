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

const poolNames = Object.keys(poolModuleSpecs);
const poolSize = poolNames.length;
const poolTunnel = {
  functions: [defineFunction("pair", 2, 1, [
    // Unsigned range checks also reject negative IDs. A worker has no link to itself.
    ...get(0), ...constant(poolSize), 0x4f, ...get(1), ...constant(poolSize), 0x4f, 0x72,
    ...get(0), ...get(1), 0x46, 0x72,
    0x04, 0x40, ...invalidSlot, 0x0f, 0x0b,
    ...args(0, 1), ...args(0, 1), 0x48, 0x1b, ...constant(poolSize), 0x6c,
    ...args(1, 0), ...args(0, 1), 0x48, 0x1b, 0x6a,
  ])],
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
  pooltunnel: poolTunnel,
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
  let ownId;
  let pair;
  const peers = new Map();

  function reply(message, respond) {
    const { id, operation, args } = message;
    try {
      if (!Object.hasOwn(operations, operation) || !Array.isArray(args)) {
        throw new Error("Tuntematon poolitoiminto.");
      }
      respond({ id, result: operations[operation](...args) });
    } catch (error) {
      respond({ id, error: error.message });
    }
  }

  self.onmessage = ({ data }) => {
    const { id, init, peer } = data;
    try {
      if (init) {
        const linked = instantiateModules(init.modules);
        operations = linked[init.name];
        ownId = init.workerId;
        pair = linked.pooltunnel.pair;
        for (const [peerId, port] of init.ports) {
          const link = pair(ownId, peerId);
          if (link < 0 || peers.has(link)) throw new Error("Virheellinen poolitunnelin kytkentä.");
          peers.set(link, port);
          port.onmessage = ({ data: message }) => {
            if (message.link !== link) return;
            if (message.reply) {
              const { id, result, error } = message;
              self.postMessage({ id, result, error });
            } else {
              reply(message, result => port.postMessage({ ...result, link, reply: true }));
            }
          };
        }
        if (peers.size !== poolSize - 1) throw new Error("Poolitunnelista puuttuu yhteyksiä.");
        self.postMessage({ id });
        return;
      }
      if (peer !== undefined) {
        const link = pair(ownId, peer);
        const port = peers.get(link);
        if (!port) throw new Error("Poolitunnelin kohde on virheellinen.");
        port.postMessage({ ...data, link });
        return;
      }
      reply(data, result => self.postMessage(result));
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

  function send(worker, message, transfer = []) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      requests.set(id, { worker, resolve, reject });
      try {
        worker.postMessage({ id, ...message }, transfer);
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

  function cross(source, target, operation, ...args) {
    const worker = workers.get(source);
    const peer = poolNames.indexOf(target);
    if (!worker || peer < 0) return Promise.reject(new Error("Poolitunnelin osoite on virheellinen."));
    return send(worker, { peer, operation, args });
  }

  let linkCount = 0;
  const ready = (async () => {
    const tasks = [];
    const ports = poolNames.map(() => []);
    try {
      for (let source = 0; source < poolSize; source++) {
        for (let target = source + 1; target < poolSize; target++) {
          const { port1, port2 } = new MessageChannel();
          ports[source].push([target, port1]);
          ports[target].push([source, port2]);
          linkCount++;
        }
      }
      for (const [workerId, name] of poolNames.entries()) {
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
        const modules = { ...dependenciesFor(name, compiled), pooltunnel: compiled.pooltunnel };
        tasks.push(send(worker, { init: { name, workerId, modules, ports: ports[workerId] } },
          ports[workerId].map(([, port]) => port)));
      }
      await Promise.all(tasks);
    } catch (error) {
      close(error);
      for (const endpoints of ports) for (const [, port] of endpoints) port.close();
      await Promise.allSettled(tasks);
      throw error;
    }
  })();

  return {
    ready,
    close,
    run,
    cross,
    linkCount,
    async nextPoolRoute(source) {
      if (!await run("pooladapter", "valid", source)) return [-1, -1, -1, -1];
      const target = await cross("pooladapter", "poolcontroller", "take");
      return cross("poolcontroller", "poolroute", "describe", source, target);
    },
    poolHop(source, target) {
      return cross("poolroute", "poolpath", "hop", source, target);
    },
  };
}

function poolStatus(pool) {
  return `${poolSize} säiettä · ${pool.linkCount} yhteyttä`;
}

function createWorkspace() {
  const style = document.createElement("style");
  style.textContent = `
    :root{color-scheme:dark;font:16px system-ui,sans-serif;background:#11141c;color:#edf0ff}
    *{box-sizing:border-box}
    body{margin:0;min-height:100dvh}
    .wallpaper{position:fixed;inset:0;width:100%;height:100%;pointer-events:none}
    .masthead{position:fixed;top:clamp(12px,3vh,26px);left:clamp(16px,4vw,44px);display:flex;align-items:center;gap:10px;font-weight:650;font-size:14px}
    .masthead svg{width:25px;height:25px;color:#afbbff}
    .frame{position:fixed;inset:auto auto auto auto;margin:0;max-width:none;max-height:none;padding:0;overflow:auto;border:1px solid #30384f;border-radius:20px;background:#191e2c;color:inherit;box-shadow:0 18px 70px #070911b0}
    .frame:not([style]){left:5vw;top:12vh;width:90vw;max-height:80vh}
    .frame.mobile{border-radius:22px 22px 0 0}
    .frame.mobile::before{content:"";display:block;width:36px;height:4px;border-radius:4px;background:#606984;margin:8px auto 0}
    .content{padding:clamp(16px,3.5vw,36px);display:grid;gap:clamp(14px,2vw,24px)}
    .intro{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 18px}
    h1{margin:0;font-size:clamp(25px,4.5vw,42px);line-height:1.08;letter-spacing:-.045em}
    .status{margin:0;color:#aab4d5;font-size:14px}
    .workspace{display:grid;gap:20px;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);align-items:center}
    .map{margin:0;background:#121724;border:1px solid #2e374f;border-radius:16px;min-width:0}
    .map svg{display:block;width:100%;height:clamp(150px,32vh,280px)}
    .map .lattice{stroke:#394465;stroke-width:2;fill:none}
    .map .route{stroke:#9db0ff;stroke-width:4;stroke-linecap:round;stroke-linejoin:round;fill:none}
    .map circle{fill:#222c43;stroke:#657295;stroke-width:1.5}
    .map circle.source{stroke:#e0e5ff;stroke-width:3}
    .map circle.target{fill:#aabaff;stroke:#cfd8ff}
    .map text{fill:#eff1ff;font:650 15px system-ui,sans-serif;text-anchor:middle;dominant-baseline:central}
    .map .target+text{fill:#161d30}
    .fields{display:grid;gap:14px}
    form{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:8px;margin:0}
    label{display:grid;gap:5px;font-size:13px;color:#c1c9e1}
    select,button{font:inherit;border-radius:9px;min-height:42px;padding:7px 10px}
    select{width:100%;background:#222940;border:1px solid #475476;color:#edf0ff}
    button{border:0;background:#aebcff;color:#171e32;font-weight:650;cursor:pointer}
    button:disabled,select:disabled{opacity:.55;cursor:default}
    button:focus-visible,select:focus-visible{outline:2px solid #ebedff;outline-offset:3px}
    dl{margin:0;display:grid;gap:1px;border:1px solid #323c57;border-radius:12px;overflow:hidden;background:#323c57}
    dl div{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 11px;background:#202638}
    dt{font-size:13px;color:#c1c9e1} dd{margin:0;font-weight:650}
    @media(max-width:760px){.workspace{grid-template-columns:1fr;gap:12px}.map svg{height:clamp(116px,23vh,190px)}}
  `;
  document.head.append(style);

  const template = document.createElement("template");
  template.innerHTML = `
    <svg class="wallpaper" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><pattern id="wall-grid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" stroke="#22283b" fill="none"/></pattern></defs>
      <path fill="url(#wall-grid)" d="M0 0H1440V900H0z"/>
      <g fill="none" stroke="#303955" stroke-width="1.5"><path d="M-50 810L440 320H685L1230-225"/><path d="M-90 900L490 320M1010 1040l510-510"/><circle cx="1280" cy="690" r="210"/><circle cx="1280" cy="690" r="175"/><circle cx="1280" cy="690" r="140"/></g>
    </svg>
    <header class="masthead">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/></svg>
      Korporaatiotalo
    </header>
    <section class="frame" aria-labelledby="route-title"></section>
    <dialog class="frame" aria-labelledby="route-title"></dialog>
    <main class="content">
      <div class="intro"><h1 id="route-title">Poolireititys</h1><p class="status" role="status">Pooli käynnistyy…</p></div>
      <div class="workspace">
        <figure class="map" aria-label="Reitti poolin neljän paikan ruudukossa">
          <svg viewBox="0 0 240 170" aria-hidden="true">
            <path class="lattice" d="M65 42H175V128H65z"/>
            <polyline class="route" points="" />
            <g><circle cx="65" cy="42" r="17"/><text x="65" y="42">0</text></g>
            <g><circle cx="175" cy="42" r="17"/><text x="175" y="42">1</text></g>
            <g><circle cx="65" cy="128" r="17"/><text x="65" y="128">2</text></g>
            <g><circle cx="175" cy="128" r="17"/><text x="175" y="128">3</text></g>
          </svg>
        </figure>
        <div class="fields">
          <form>
            <label>Lähtöpaikka<select disabled><option>0</option><option>1</option><option>2</option><option>3</option></select></label>
            <button disabled>Laske reitti</button>
          </form>
          <dl aria-live="polite">
            <div><dt>Kohde</dt><dd data-result="target">–</dd></div>
            <div><dt>Seuraava paikka</dt><dd data-result="next">–</dd></div>
            <div><dt>Kohteen koordinaatit</dt><dd data-result="coordinates">–</dd></div>
          </dl>
        </div>
      </div>
    </main>
  `;

  const desktop = template.content.querySelector("section");
  const dialog = template.content.querySelector("dialog");
  const content = template.content.querySelector("main");
  const status = content.querySelector(".status");
  const form = content.querySelector("form");
  const source = form.querySelector("select");
  const button = form.querySelector("button");
  const cells = [...content.querySelectorAll("circle")];
  const result = [...content.querySelectorAll("dd")];
  const route = content.querySelector(".route");
  let activeFrame;
  let isReady = false;
  let busy = false;

  function setControls() {
    source.disabled = button.disabled = !isReady || busy;
  }

  function showRoute(values, path = []) {
    const [target, next, column, row] = values ?? [];
    const entries = values ? [target, next, `(${column}, ${row})`] : ["–", "–", "–"];
    result.forEach((element, index) => { element.textContent = entries[index]; });
    cells.forEach((cell, index) => {
      cell.classList.toggle("source", index === Number(source.value));
      cell.classList.toggle("target", index === target);
    });
    route.setAttribute("points", path.map(slot => `${cells[slot].getAttribute("cx")},${cells[slot].getAttribute("cy")}`).join(" "));
  }

  function layout([mode, x, y, width, height]) {
    const frame = mode === 1 ? desktop : dialog;
    if (frame !== activeFrame) {
      const focus = document.activeElement;
      activeFrame = frame;
      frame.append(content);
      desktop.hidden = frame !== desktop;
      if (frame === dialog) {
        if (!dialog.open) dialog.show();
      } else if (dialog.open) dialog.close();
      if (content.contains(focus)) focus.focus({ preventScroll: true });
    }
    frame.classList.toggle("mobile", mode === 3);
    Object.assign(frame.style, {
      left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px`,
    });
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const current = session;
    if (!isReady || busy || !current?.pool) return;
    const { pool } = current;
    busy = true;
    setControls();
    try {
      const from = Number(source.value);
      const values = await pool.nextPoolRoute(from);
      const [target, next] = values;
      const path = [from];
      if (target !== from) path.push(next);
      while (path.at(-1) !== target && path.length < poolSlots) {
        path.push(await pool.poolHop(path.at(-1), target));
      }
      if (session === current) {
        showRoute(values, path);
        status.textContent = poolStatus(pool);
      }
    } catch {
      if (session === current) status.textContent = "Reitin laskenta epäonnistui.";
    } finally {
      if (session === current) {
        busy = false;
        setControls();
      }
    }
  });
  source.addEventListener("change", () => showRoute());

  desktop.append(content);
  activeFrame = desktop;
  document.body.append(template.content);
  showRoute();
  return {
    layout,
    setState(message, ready = false) {
      status.textContent = message;
      isReady = ready;
      busy = false;
      setControls();
      if (!ready) showRoute();
    },
  };
}

let session;
let view;

function closeSession(reason = new Error("Istunto päättyi."), status = "Istunto päättyi.") {
  if (!session) return;

  clearTimeout(session.timeout);
  clearTimeout(session.workerTimeout);
  session.pool?.close(reason);
  session.runtime?.clear();
  session = undefined;
  view.setState(status);
}

function updateViewport() {
  if (!session) return;
  if (Date.now() >= session.expiresAt) {
    closeSession();
    return;
  }
  const { clientWidth, clientHeight } = document.documentElement;
  if (session.runtime) {
    session.runtime.update(clientWidth, clientHeight);
    view.layout(session.runtime.layout());
  }
}

async function startSession() {
  if (session) return;

  const expiresAt = Date.now() + sessionLifetime;
  const pending = { expiresAt, timeout: setTimeout(closeSession, sessionLifetime) };
  session = pending;
  view.setState("Pooli käynnistyy…");

  try {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const chain = await buildChain(key, expiresAt);
    const loaded = await loadChain(key, chain);
    if (session !== pending) return;
    const handleWorkerFailure = error => {
      if (session !== pending) return;
      closeSession(error, "Pooliyhteys keskeytyi.");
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
    view.setState(poolStatus(pending.pool), true);
  } catch (error) {
    if (session === pending) {
      closeSession(error, "Poolin käynnistys epäonnistui.");
      console.error("WASM-istunnon käynnistys epäonnistui.", error);
    }
  }
}

if (typeof document === "undefined") {
  servePoolWorker();
} else {
  view = createWorkspace();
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
