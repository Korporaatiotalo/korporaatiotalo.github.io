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
      ["pooladapter", "valid", 1, 1],
      ["poolcontroller", "take", 0, 1],
      ["poolpath", "hop", 2, 1],
      ["poolgrid", "position", 1, 2],
    ],
    functions: [defineFunction("next", 1, 4, [
      ...get(0), ...call(0), 0x45, 0x04, 0x40,
      ...invalidSlot, ...invalidSlot, ...invalidSlot, ...invalidSlot, 0x0f, 0x0b,
      ...call(1), ...set(1),
      ...get(1), ...args(0, 1), ...call(2), ...get(1), ...call(3),
    ], 1)],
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
      ["poolroute", "next", 1, 4],
      ["poolpath", "hop", 2, 1],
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
      defineFunction("nextPoolRoute", 1, 4, [...get(0), ...call(8)]),
      defineFunction("poolHop", 2, 1, [...args(0, 1), ...call(9)]),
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

  const modules = {};
  let previousHash = genesisHash;
  for (const [index, name] of names.entries()) {
    const block = chain[index];
    const bytes = await openBlock(key, index, previousHash, block);
    try {
      const module = new WebAssembly.Module(bytes);
      modules[name] = new WebAssembly.Instance(module, modules).exports;
    } finally {
      bytes.fill(0);
    }
    previousHash = block.hash;
  }

  const environment = await openBlock(key, names.length, previousHash, chain[names.length]);
  const expiresAt = new DataView(environment.buffer).getFloat64(0);
  environment.fill(0);
  return { runtime: modules.index, expiresAt };
}

let session;

function closeSession() {
  if (!session) return;

  clearTimeout(session.timeout);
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
    if (loaded.expiresAt <= Date.now()) {
      closeSession();
      return;
    }
    loaded.runtime.start();
    Object.assign(pending, { chain, runtime: loaded.runtime });
    updateViewport();
  } catch (error) {
    if (session === pending) {
      closeSession();
      console.error("WASM-istunnon käynnistys epäonnistui.", error);
    }
  }
}

addEventListener("resize", updateViewport);
addEventListener("pagehide", closeSession);
addEventListener("pageshow", event => {
  if (event.persisted) void startSession();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") updateViewport();
});

void startSession();
