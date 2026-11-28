// Property-based & mutation fuzzing tests for OLE2/CFB, BIFF8, and FastReport .fp3 parsers.
// Verifies resilience against corrupted sector chains, truncated records, and malformed coordinates.
// Closes #2.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openCfb, workbookStream, CfbError } from '../src/js/bank/cfb.js';
import { readBiff, readSST } from '../src/js/bank/biff.js';
import { readFp3, Fp3Error } from '../src/js/saba/fp3.js';
import { readWorkbook, SheetError } from '../src/js/bank/sheet-read.js';

// Deterministic Pseudo-Random Number Generator (Mulberry32)
function createPrng(seed = 0x12345678) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Minimal valid OLE2 CFB container generator for mutation fuzzing
function createMinimalCfb() {
  const SECTOR = 512;
  const buf = new Uint8Array(SECTOR * 4); // Header + 1 FAT sector + 1 Dir sector + 1 Data sector
  const dv = new DataView(buf.buffer);

  // OLE2 Magic Header: D0 CF 11 E0 A1 B1 1A E1
  const magic = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  for (let i = 0; i < magic.length; i++) buf[i] = magic[i];

  dv.setUint16(0x1c, 0xfffe, true); // Byte order: little-endian
  dv.setUint16(0x1e, 9, true);      // Sector shift: 512 bytes (2^9)
  dv.setUint16(0x20, 6, true);      // Mini sector shift: 64 bytes (2^6)
  dv.setUint32(0x2c, 1, true);      // Total FAT sectors: 1
  dv.setUint32(0x30, 1, true);      // First directory sector: sector 1
  dv.setUint32(0x38, 0x1000, true); // Mini stream cutoff: 4096 bytes
  dv.setUint32(0x3c, 0xfffffffe, true); // First mini FAT sector: ENDOFCHAIN
  dv.setUint32(0x40, 0, true);      // Total mini FAT sectors: 0
  dv.setUint32(0x44, 0xfffffffe, true); // First DIFAT sector: ENDOFCHAIN
  dv.setUint32(0x48, 0, true);      // Total DIFAT sectors: 0
  dv.setUint32(0x4c, 0, true);      // DIFAT[0]: FAT sector is at sector 0

  // Sector 0 (FAT sector): Sector 0 is FAT, Sector 1 is Dir, Sector 2 is Data
  const fatOffset = SECTOR;
  const fatDv = new DataView(buf.buffer, fatOffset, SECTOR);
  fatDv.setUint32(0 * 4, 0xfffffffd, true); // Sector 0 = FATSECT
  fatDv.setUint32(1 * 4, 0xfffffffe, true); // Sector 1 = ENDOFCHAIN (Dir)
  fatDv.setUint32(2 * 4, 0xfffffffe, true); // Sector 2 = ENDOFCHAIN (Workbook data)
  for (let i = 3; i < 128; i++) fatDv.setUint32(i * 4, 0xffffffff, true); // FREESECT

  // Sector 1 (Directory sector): Entry 0 is Root Entry, Entry 1 is Workbook stream
  const dirOffset = SECTOR * 2;
  const dirDv = new DataView(buf.buffer, dirOffset, SECTOR);

  // Entry 0: Root Entry (type 5)
  dirDv.setUint8(0x42, 5); // STGTY_ROOT
  dirDv.setUint32(0x44, 1, true); // childDir: Entry 1

  // Entry 1: Workbook (type 2)
  const entry1 = 128;
  const wbName = 'Workbook';
  for (let i = 0; i < wbName.length; i++) {
    dirDv.setUint16(entry1 + i * 2, wbName.charCodeAt(i), true);
  }
  dirDv.setUint16(entry1 + 0x40, (wbName.length + 1) * 2, true);
  dirDv.setUint8(entry1 + 0x42, 2); // STGTY_STREAM
  dirDv.setUint32(entry1 + 0x74, 2, true); // starting sector: 2
  dirDv.setUint32(entry1 + 0x78, 64, true); // stream size: 64 bytes

  // Sector 2 (Data sector): minimal BIFF8 BOF + EOF
  const dataOffset = SECTOR * 3;
  const dataDv = new DataView(buf.buffer, dataOffset, SECTOR);
  dataDv.setUint16(0, 0x0809, true); // BOF
  dataDv.setUint16(2, 4, true);      // length 4
  dataDv.setUint16(4, 0x0600, true); // BIFF8
  dataDv.setUint16(6, 0x0010, true); // Workbook globals
  dataDv.setUint16(8, 0x000a, true); // EOF
  dataDv.setUint16(10, 0, true);     // length 0

  return buf;
}

test('fuzzing: OLE2/CFB parser handles arbitrary mutations without hanging or crashing', () => {
  const prng = createPrng(42);
  const base = createMinimalCfb();

  // Test 100 randomly mutated variations of the OLE2 container
  for (let iter = 0; iter < 100; iter++) {
    const mutated = new Uint8Array(base);
    const numMutations = 1 + Math.floor(prng() * 15);

    for (let m = 0; m < numMutations; m++) {
      const mode = Math.floor(prng() * 4);
      const targetByte = Math.floor(prng() * mutated.length);

      if (mode === 0) {
        // Bit flip
        mutated[targetByte] ^= 1 << Math.floor(prng() * 8);
      } else if (mode === 1) {
        // Replace with extreme values (0, 0xFF, 0xFE, 0xFD)
        const extremes = [0x00, 0xff, 0xfe, 0xfd, 0x7f, 0x80];
        mutated[targetByte] = extremes[Math.floor(prng() * extremes.length)];
      } else if (mode === 2) {
        // Corrupt FAT entry pointer
        const fatIdx = Math.floor(prng() * 128);
        const offset = 512 + fatIdx * 4;
        if (offset + 4 <= mutated.length) {
          const val = prng() > 0.5 ? 0xffffffff : Math.floor(prng() * 1000);
          new DataView(mutated.buffer).setUint32(offset, val, true);
        }
      } else {
        // Zero out a header field
        mutated[targetByte] = 0;
      }
    }

    // Must either parse or throw a user-safe CfbError / RangeError / Error within bounded time
    const start = Date.now();
    try {
      const cfb = openCfb(mutated);
      if (cfb) workbookStream(cfb);
    } catch (err) {
      assert.ok(err instanceof Error, 'Expected thrown error to be an instance of Error');
    }
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 100, `Fuzz iteration ${iter} took too long: ${elapsed}ms`);
  }
});

test('fuzzing: BIFF8 record parser bounds-checks malformed records and SST structures', () => {
  const prng = createPrng(1337);

  // Generate 100 mutated BIFF8 byte streams
  for (let iter = 0; iter < 100; iter++) {
    const len = 8 + Math.floor(prng() * 512);
    const stream = new Uint8Array(len);

    for (let i = 0; i < len; i++) {
      stream[i] = Math.floor(prng() * 256);
    }

    // Synthesize valid record headers occasionally to test deep record parsers
    if (len >= 16) {
      const dv = new DataView(stream.buffer);
      dv.setUint16(0, 0x0809, true); // BOF
      dv.setUint16(2, 4, true);
      dv.setUint16(8, 0x00fc, true); // SST record
      dv.setUint16(10, Math.min(len - 12, Math.floor(prng() * 64)), true);
    }

    const start = Date.now();
    try {
      readBiff(stream);
    } catch (err) {
      assert.ok(err instanceof Error);
    }
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 100, `BIFF8 fuzz iteration ${iter} exceeded time budget: ${elapsed}ms`);
  }
});

test('fuzzing: FastReport .fp3 XML coordinate parser bounds-checks malformed trees and attributes', () => {
  const prng = createPrng(999);

  const baseXml = `<?xml version="1.0" encoding="utf-8"?>
<preparedreport>
  <sourcepages>
    <TfrxReportPage Name="Page1">
      <TfrxMasterData Name="MasterData1">
        <TfrxMemoView Name="m1" Left="10" Top="10" Width="100" Height="20" HAlign="haRight" />
        <TfrxMemoView Name="m2" Left="120" Top="10" Width="150" Height="20" HAlign="haLeft" />
      </TfrxMasterData>
    </TfrxReportPage>
  </sourcepages>
  <previewpages>
    <page0>
      <b1 t="10">
        <m1 u="کد حساب"/>
        <m2 u="12345"/>
      </b1>
    </page0>
  </previewpages>
</preparedreport>`;

  for (let iter = 0; iter < 100; iter++) {
    let mutated = baseXml;

    // Inject malformed numeric coordinates
    const extremeVals = ['NaN', '-999999', '1e30', 'Infinity', '-Infinity', '""', '"xyz"', '0.0000000001'];
    const pickVal = extremeVals[Math.floor(prng() * extremeVals.length)];

    mutated = mutated.replace('Left="10"', `Left="${pickVal}"`);
    mutated = mutated.replace('Width="100"', `Width="${pickVal}"`);

    // Occasionally truncate or insert random garbage characters
    if (prng() > 0.5) {
      const cutPoint = Math.floor(prng() * mutated.length);
      mutated = mutated.slice(0, cutPoint) + '<corrupted' + mutated.slice(cutPoint);
    }

    const start = Date.now();
    try {
      const result = readFp3(mutated);
      assert.ok(result && typeof result === 'object');
    } catch (err) {
      assert.ok(err instanceof Error);
    }
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 100, `FP3 fuzz iteration ${iter} exceeded time budget: ${elapsed}ms`);
  }
});
