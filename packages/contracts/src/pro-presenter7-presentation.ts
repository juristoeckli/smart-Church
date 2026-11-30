const decoder = new TextDecoder("utf-8", { fatal: true });
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function* relevantFields(bytes: Uint8Array, wanted: readonly number[]): Generator<[number, Uint8Array]> {
  let offset = 0;
  function readVarint() {
    let value = 0;
    for (let shift = 0; shift <= 63 && offset < bytes.length; shift += 7) {
      const byte = bytes[offset++];
      if (shift === 63 && byte > 1) break;
      value += (byte & 127) * Math.pow(2, shift);
      if (byte < 128) return value;
    }
    throw new Error("Invalid ProPresenter field.");
  }
  while (offset < bytes.length) {
    const tag = readVarint();
    const number = Math.floor(tag / 8);
    if (!Number.isSafeInteger(tag) || !number || number > 0x1fffffff) throw new Error("Invalid ProPresenter field.");
    switch (tag % 8) {
      case 0: readVarint(); break;
      case 1: offset += 8; break;
      case 2: {
        const length = readVarint();
        const end = offset + length;
        if (!Number.isSafeInteger(end) || end > bytes.length) throw new Error("Invalid ProPresenter field.");
        if (wanted.includes(number)) yield [number, bytes.subarray(offset, end)];
        offset = end;
        break;
      }
      case 5: offset += 4; break;
      default: throw new Error("Invalid ProPresenter field.");
    }
    if (offset > bytes.length) throw new Error("Invalid ProPresenter field.");
  }
}

function firstFields(bytes: Uint8Array, wanted: readonly number[]) {
  const fields = new Map<number, Uint8Array>();
  for (const [id, value] of relevantFields(bytes, wanted)) {
    if (!fields.has(id)) fields.set(id, value);
  }
  return fields;
}

function embeddedUuid(value: Uint8Array | undefined) {
  const raw = value && firstFields(value, [1]).get(1);
  const id = raw ? decoder.decode(raw) : "";
  return uuidPattern.test(id) ? id : undefined;
}

export function readProPresenter7Presentation(bytes: Uint8Array) {
  const first = new Map<number, Uint8Array>();
  const arrangements: Array<{ id: string; name: string }> = [];
  for (const [field, value] of relevantFields(bytes, [2, 3, 10, 11])) {
    if (field === 11) {
      const arrangement = firstFields(value, [1, 2]);
      const id = embeddedUuid(arrangement.get(1));
      const label = arrangement.get(2);
      if (id && label) arrangements.push({ id, name: decoder.decode(label) });
    } else if (!first.has(field)) {
      first.set(field, value);
    }
  }
  const title = first.get(3);
  if (!embeddedUuid(first.get(2)) || !title || !decoder.decode(title).trim()) throw new Error("Invalid ProPresenter presentation.");
  return { selected: embeddedUuid(first.get(10)), arrangements };
}
