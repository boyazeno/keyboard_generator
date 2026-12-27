// 打包整套交付物
import { zipSync, strToU8 } from 'fflate';
import hexText from '../assets/firmware.hex?raw';
import { printPose, packCaps, meshOf, stl } from './geometry.js';
import { parseHex, patchFirmware, toHex, configHeader } from './hex.js';
import { buildConfig } from './wiring.js';
import { guideHTML, FLASH_SH, FLASH_BAT } from './guide.js';
const SRC = import.meta.glob(['../firmware/keebkit/**/*.{ino,c,h,S,txt}', '!../firmware/keebkit/config.h'], { query: '?raw', import: 'default', eager: true });

export const firmwareBin = project => patchFirmware(parseHex(hexText), buildConfig(project));
export function makeKit(project, built) {
  const f = {}, bed = project.print.bed, names = [];
  const put = (n, solids) => { f['stl/' + n + '.stl'] = stl(solids.map(meshOf)); if (!n.includes('/')) names.push(n + '.stl'); };
  for (const p of built.parts) put(p.kind === 'cap' ? 'caps/' + p.name : p.name, [printPose(p)]);
  for (const c of packCaps(built.parts.filter(p => p.kind === 'cap'), bed)) put(c.name, c.items);
  f['firmware/firmware.hex'] = strToU8(toHex(firmwareBin(project)));
  f['firmware/flash.sh'] = strToU8(FLASH_SH); f['firmware/flash.bat'] = strToU8(FLASH_BAT);
  for (const [k, v] of Object.entries(SRC)) f[k.replace('../', '')] = strToU8(v);
  f['firmware/keebkit/config.h'] = strToU8(configHeader(buildConfig(project)));
  f['制作说明.html'] = strToU8(guideHTML(project, names, built.warnings));
  f['project.keebkit.json'] = strToU8(JSON.stringify(project));
  return zipSync(f, { level: 6 });
}
