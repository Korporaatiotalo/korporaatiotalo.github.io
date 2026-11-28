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

let session;

function closeSession() {
  if (!session) return;

  clearTimeout(session.timeout);
  session.instance.exports.clear();
  session = undefined;
}

function startSession() {
  if (session) return;

  const indexWasm = new WebAssembly.Module(buildIndexWasm());
  const instance = new WebAssembly.Instance(indexWasm);
  instance.exports.start();
  session = {
    instance,
    expiresAt: Date.now() + sessionLifetime,
    timeout: setTimeout(closeSession, sessionLifetime),
  };
}

addEventListener("pagehide", closeSession);
addEventListener("pageshow", event => {
  if (event.persisted) startSession();
});
document.addEventListener("visibilitychange", () => {
  if (session && Date.now() >= session.expiresAt) closeSession();
});

startSession();
