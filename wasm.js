const header = [0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0];
const i32 = 0x7f;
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
    more = (value !== 0 || (low & 0x40) !== 0)
      && (value !== -1 || (low & 0x40) === 0);
    bytes.push(more ? low | 0x80 : low);
  } while (more);
  return bytes;
}

const sized = bytes => [...unsigned(bytes.length), ...bytes];
const name = value => sized([...encoder.encode(value)]);
const entries = items => [...unsigned(items.length), ...items.flat()];
const section = (id, items) => [id, ...sized(entries(items))];
const signature = (params, results) => [0x60, ...sized(params), ...sized(results)];
const memoryLimits = [0x01, 1, 1];
const exportEntry = (label, kind, index) => [...name(label), kind, ...unsigned(index)];
const body = instructions => sized([0, ...instructions, 0x0b]);
const get = index => [0x20, ...unsigned(index)];
const constant = value => [0x41, ...signed(value)];
const store8 = [0x3a, 0, 0];
const add = 0x6a;
const copy = [0xfc, 0x0a, 0, 0];

export const laneCount = 4;

export function buildWriter() {
  // copy(dst, src, count) copies within a bounded linear memory.
  return Uint8Array.of(
    ...header,
    ...section(1, [signature([i32, i32, i32], [])]),
    ...section(3, [[0]]),
    ...section(5, [memoryLimits]),
    ...section(7, [exportEntry("memory", 2, 0), exportEntry("copy", 0, 0)]),
    ...section(10, [body([...get(0), ...get(1), ...get(2), ...copy])]),
  );
}

export function buildGenerator() {
  const templateAddress = 256;
  const template = 'extern "C" int korporaatio_lane_@(int value) noexcept {\n  return value ^ @;\n}\n';
  const source = [...encoder.encode(template)];
  const positions = [template.indexOf("@"), template.lastIndexOf("@")];
  const writeLaneDigits = positions.flatMap(position => [
    ...constant(position), ...get(0), ...constant(48), add, ...store8,
  ]);
  // generate(lane) calls the linked writer, then fills the two lane digits in WASM.
  return Uint8Array.of(
    ...header,
    ...section(1, [signature([i32, i32, i32], []), signature([i32], [i32])]),
    ...section(2, [
      [...name("writer"), ...name("copy"), 0x00, 0],
      [...name("writer"), ...name("memory"), 0x02, ...memoryLimits],
    ]),
    ...section(3, [[1]]),
    ...section(7, [exportEntry("generate", 0, 1)]),
    ...section(10, [body([
      ...get(0), ...constant(laneCount), 0x4f, 0x04, 0x40, 0x00, 0x0b, // Trap on invalid lane.
      ...constant(0), ...constant(templateAddress), ...constant(source.length), 0x10, 0,
      ...writeLaneDigits,
      ...constant(source.length),
    ])]),
    ...section(11, [[0, ...constant(templateAddress), 0x0b, ...sized(source)]]),
  );
}
