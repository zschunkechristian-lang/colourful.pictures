// Turns the Cinema 4D / Redshift exports into the two files the live avatar loads (public/avatar/):
//   - the glTF becomes a compact .glb without the UVs and animation the site does not use
//   - the EXR loses its render metadata (it records the name of the computer, among other things)
//
//   node scripts/prepare-avatar-assets.mjs <model.gltf> <hdri.exr>
import fs from "node:fs";

const [modelPath, hdriPath] = process.argv.slice(2);
if (!modelPath || !hdriPath) {
  console.error("usage: node scripts/prepare-avatar-assets.mjs <model.gltf> <hdri.exr>");
  process.exit(1);
}
const out = "public/avatar";
fs.mkdirSync(out, { recursive: true });

// ── model ───────────────────────────────────────────────────────────────
const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const ITEMS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function toGlb(gltf) {
  const buffers = gltf.buffers.map((b) => {
    if (!b.uri?.startsWith("data:")) throw new Error("expected a glTF with embedded buffers");
    return Buffer.from(b.uri.slice(b.uri.indexOf(",") + 1), "base64");
  });
  const accessors = [];
  const bufferViews = [];
  const chunks = [];
  let length = 0;
  const moved = new Map();

  // copies one accessor, tightly packed, into the new binary chunk and returns its new index
  const keep = (index, target) => {
    if (moved.has(index)) return moved.get(index);
    const { bufferView, byteOffset = 0, ...accessor } = gltf.accessors[index];
    if (accessor.sparse) throw new Error("sparse accessors are not supported");
    const view = gltf.bufferViews[bufferView];
    const size = COMPONENT_BYTES[accessor.componentType] * ITEMS[accessor.type];
    const stride = view.byteStride ?? size;
    const start = (view.byteOffset ?? 0) + byteOffset;
    const data = Buffer.alloc(Math.ceil((size * accessor.count) / 4) * 4);
    for (let i = 0; i < accessor.count; i++) buffers[view.buffer].copy(data, i * size, start + i * stride, start + i * stride + size);
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: size * accessor.count, target });
    accessors.push({ ...accessor, bufferView: bufferViews.length - 1 });
    chunks.push(data);
    length += data.length;
    moved.set(index, accessors.length - 1);
    return accessors.length - 1;
  };

  const meshes = gltf.meshes.map((mesh) => ({
    ...mesh,
    primitives: mesh.primitives.map(({ attributes, indices, ...primitive }) => ({
      ...primitive,
      attributes: { POSITION: keep(attributes.POSITION, 34962), NORMAL: keep(attributes.NORMAL, 34962) },
      ...(indices === undefined ? {} : { indices: keep(indices, 34963) }),
    })),
  }));
  const { animations, ...rest } = gltf;
  const json = Buffer.from(JSON.stringify({ ...rest, meshes, accessors, bufferViews, buffers: [{ byteLength: length }] }));
  const paddedJson = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, " ")]);

  const header = Buffer.alloc(12);
  header.write("glTF");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + paddedJson.length + 8 + length, 8);
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(data.length, 0);
    head.writeUInt32LE(type, 4);
    return [head, data];
  };
  return Buffer.concat([header, ...chunk(0x4e4f534a, paddedJson), ...chunk(0x004e4942, Buffer.concat(chunks))]);
}

// ── HDRI ────────────────────────────────────────────────────────────────
// scanlines per compressed block, by OpenEXR compression id
const BLOCK_LINES = [1, 1, 1, 16, 32, 16, 32, 32, 32, 256];
const drop = (name) => name.startsWith("rs/") || name === "capDate" || name === "owner" || name === "comments";

function stripExr(file) {
  if (file.readUInt32LE(0) !== 20000630) throw new Error("not an OpenEXR file");
  if (file.readUInt32LE(4) & 0x1a00) throw new Error("only single-part scanline EXR files are supported");
  const kept = [file.subarray(0, 8)];
  const values = {};
  let at = 8;
  while (file[at] !== 0) {
    const nameEnd = file.indexOf(0, at);
    const typeEnd = file.indexOf(0, nameEnd + 1);
    const end = typeEnd + 5 + file.readUInt32LE(typeEnd + 1);
    const name = file.toString("latin1", at, nameEnd);
    values[name] = file.subarray(typeEnd + 5, end);
    if (!drop(name)) kept.push(file.subarray(at, end));
    at = end;
  }
  const headerEnd = at + 1;
  const header = Buffer.concat([...kept, Buffer.from([0])]);

  // the table of block positions follows the header: shift each entry by what was removed
  const window = values.dataWindow;
  const height = window.readInt32LE(12) - window.readInt32LE(4) + 1;
  const blocks = Math.ceil(height / BLOCK_LINES[values.compression[0]]);
  const table = Buffer.from(file.subarray(headerEnd, headerEnd + blocks * 8));
  const shift = BigInt(headerEnd - header.length);
  for (let i = 0; i < blocks; i++) table.writeBigUInt64LE(table.readBigUInt64LE(i * 8) - shift, i * 8);
  return Buffer.concat([header, table, file.subarray(headerEnd + blocks * 8)]);
}

for (const [name, data] of [
  ["avatar.glb", toGlb(JSON.parse(fs.readFileSync(modelPath, "utf8")))],
  ["avatar_hdri.exr", stripExr(fs.readFileSync(hdriPath))],
]) {
  fs.writeFileSync(`${out}/${name}`, data);
  console.log(`${out}/${name}  ${(data.length / 1024).toFixed(0)} KB`);
}
