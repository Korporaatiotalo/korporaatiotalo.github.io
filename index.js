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

const sized = bytes => [...unsigned(bytes.length), ...bytes];
const section = (id, payload) => [id, ...sized(payload)];
const exportFunction = (name, index) => [...sized(encoder.encode(name)), 0x00, index];
const body = instructions => sized([0, ...instructions, 0x0b]);

function buildIndexWasm() {
  const memory = [0x01, 0x01, 0x01, 0x01]; // One memory with a fixed size of one page.
  const start = body([0x41, 0, 0x41, 1, 0x3a, 0, 0]); // Set the session marker at byte zero.
  const clear = body([
    0x41, 0, 0x41, 0, 0x41, ...unsigned(pageSize),
    0xfc, 0x0b, 0, // memory.fill(0, 0, pageSize)
  ]);

  return Uint8Array.of(
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...section(1, [1, 0x60, 0, 0]), // Both functions have type () -> ().
    ...section(3, [2, 0, 0]),
    ...section(5, memory),
    ...section(7, [2, ...exportFunction("start", 0), ...exportFunction("clear", 1)]),
    ...section(10, [2, ...start, ...clear]),
  );
}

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
  const runtime = await sealBlock(key, 0, genesisHash, buildIndexWasm());
  const environment = new Uint8Array(8);
  new DataView(environment.buffer).setFloat64(0, expiresAt);
  const manifest = await sealBlock(key, 1, runtime.hash, environment);
  return [runtime, manifest];
}

async function loadChain(key, [runtime, environment]) {
  const environmentBytes = await openBlock(key, 1, runtime.hash, environment);
  const expiresAt = new DataView(environmentBytes.buffer).getFloat64(0);
  environmentBytes.fill(0);

  const runtimeBytes = await openBlock(key, 0, genesisHash, runtime);
  try {
    const module = new WebAssembly.Module(runtimeBytes);
    return { instance: new WebAssembly.Instance(module), expiresAt };
  } finally {
    runtimeBytes.fill(0);
  }
}

let session;

function closeSession() {
  if (!session) return;

  clearTimeout(session.timeout);
  session.instance?.exports.clear();
  session = undefined;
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
    loaded.instance.exports.start();
    Object.assign(pending, { chain, instance: loaded.instance });
  } catch (error) {
    if (session === pending) {
      closeSession();
      console.error("WASM-istunnon käynnistys epäonnistui.", error);
    }
  }
}

addEventListener("pagehide", closeSession);
addEventListener("pageshow", event => {
  if (event.persisted) void startSession();
});
document.addEventListener("visibilitychange", () => {
  if (session && Date.now() >= session.expiresAt) closeSession();
});

void startSession();
