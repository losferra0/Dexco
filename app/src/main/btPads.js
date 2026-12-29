'use strict';
// Bluetooth controllers that XInput doesn't know (PlayStation, Switch, generic ones): is one connected?
// Xbox controllers and everything that looks like one are XInput's (gamepad.js).
const koffi = require('koffi');

// Raw input name of a Bluetooth device, classic (1124) or Low Energy (1812): \\?\HID#{00001124-0000-1000-8000-00805f9b34fb}_...
// Bluetooth only: a dongle or a virtual joystick is always there, whether or not someone holds a controller.
const BT = /#\{0000(1124|1812)-0000-1000-8000-00805f9b34fb\}/i;
const isPad = (d) => d.page === 1 && (d.usage === 4 || d.usage === 5) && BT.test(d.name) && !/IG_/i.test(d.name); // joystick, gamepad; IG_: XInput
// \\?\HID#a#b#{interface} -> HID\a\b, the device's own id
const instanceId = (name) => name.slice(4).replace(/#\{[^#]*$/, '').replace(/#/g, '\\');

let api = null;
function load() {
  const u = koffi.load('user32.dll'), cfg = koffi.load('cfgmgr32.dll');
  const Item = koffi.struct('RAWINPUTDEVICELIST', { handle: 'intptr_t', type: 'uint32' });
  koffi.struct('DEVPROPKEY', { guid: koffi.array('uint8', 16), pid: 'uint32' });
  return {
    size: koffi.sizeof(Item),
    list: u.func('uint32 __stdcall GetRawInputDeviceList(_Out_ RAWINPUTDEVICELIST *l, _Inout_ uint32 *n, uint32 size)'),
    info: u.func('uint32 __stdcall GetRawInputDeviceInfoW(intptr_t h, uint32 cmd, _Out_ uint8_t *data, _Inout_ uint32 *size)'),
    locate: cfg.func('uint32 __stdcall CM_Locate_DevNodeW(_Out_ uint32 *node, const char16_t *id, uint32 flags)'),
    parent: cfg.func('uint32 __stdcall CM_Get_Parent(_Out_ uint32 *up, uint32 node, uint32 flags)'),
    prop: cfg.func('uint32 __stdcall CM_Get_DevNode_PropertyW(uint32 node, const DEVPROPKEY *key, _Out_ uint32 *type, _Out_ uint8_t *data, _Inout_ uint32 *size, uint32 flags)'),
    // "Is connected" of a Bluetooth device: {83DA6326-97A6-4088-9453-A1923F573B29} 15
    connected: { guid: [...Buffer.from('2663da83a69788409453a1923f573b29', 'hex')], pid: 15 },
  };
}

// HID devices Windows has now: [{ name, page, usage }]
function devices() {
  const n = [0];
  api.list(null, n, api.size);
  const list = Array.from({ length: n[0] + 8 }, () => ({})); // room for one that arrives meanwhile
  n[0] = list.length;
  const got = api.list(list, n, api.size);
  if (got > list.length) return []; // -1: failed
  return list.slice(0, got).filter((d) => d.type === 2).map(({ handle }) => { // RIM_TYPEHID
    const info = Buffer.alloc(32), name = Buffer.alloc(1024);
    info.writeUInt32LE(32);
    api.info(handle, 0x2000000b, info, [32]); // RIDI_DEVICEINFO: size, type, vendor, product, version, usage page, usage
    const c = api.info(handle, 0x20000007, name, [512]); // RIDI_DEVICENAME, in characters
    return { name: c > 512 ? '' : name.toString('utf16le').split('\0')[0], page: info.readUInt16LE(20), usage: info.readUInt16LE(22) };
  });
}

// Windows can keep a paired Low Energy device listed while it is switched off: the Bluetooth device above it knows.
function linked(name) {
  const node = [0];
  if (api.locate(node, instanceId(name), 0)) return true;
  for (let i = 0; i < 4; i++) {
    const type = [0], v = Buffer.alloc(4);
    if (!api.prop(node[0], api.connected, type, v, [4], 0) && type[0] === 0x11) return v[0] !== 0; // DEVPROP_TYPE_BOOLEAN
    if (api.parent(node, node[0], 0)) break;
  }
  return true;
}

function connected() {
  if (api === false) return false;
  try {
    api ||= load();
    return devices().some((d) => isPad(d) && linked(d.name));
  } catch (e) {
    console.error('[pad] Bluetooth', e.message);
    api = false;
    return false;
  }
}

module.exports = { connected, isPad, instanceId, devices, linked };
