// Synthetic data for the no-login /demo workspace (Stocky 1.4).
//
// Every value here is invented: host names (demo-node-01 …), sites, part and
// brand names, model numbers, serials (DEMO-…) and NIC ids. There are no real
// hostnames, IP or MAC addresses, e-mail addresses, usernames or paths, and
// src/demo/fixtures.test.js scans for them. Part totals are computed from the
// movements below, so the data adds up the way the server would keep it.
//
// Dependency-free on purpose: e2e/*.spec.mjs import DEMO_SAMPLE from here.

const ID_LEN = 15
const id = (prefix, n) => prefix + String(n).padStart(ID_LEN - prefix.length, '0')
const DAY_MS = 24 * 60 * 60 * 1000

export const DEMO_USER_ID = id('dmusr', 1)

// deep links used by the e2e suites and the docs
export const DEMO_SAMPLE = {
  partId: id('dmprt', 3),
  partName: 'NAS HDD 8 TB 7200 rpm',
  hostId: id('dmhst', 2),
  hostLabel: 'demo-node-02',
}

const SITES = [
  { key: 'north_lab', label: 'North Lab', kind: 'site', defaultCurrency: 'USD' },
  { key: 'workshop', label: 'Workshop', kind: 'site', defaultCurrency: 'EUR' },
  { key: 'cloud', label: 'Cloud Region', kind: 'site', defaultCurrency: 'USD' },
  { key: 'in_transit', label: 'In transit', kind: 'transit', defaultCurrency: '' },
]

const CATEGORIES = [
  { key: 'computers', label: 'Boards & computers', description: 'SBCs, mini PCs, add-on boards' },
  { key: 'components', label: 'Components', description: 'RAM, GPUs, coolers, cards' },
  { key: 'storage', label: 'Storage', description: 'NVMe, SATA, HDD, flash' },
  { key: 'networking', label: 'Networking', description: 'switches, access points, NICs' },
  { key: 'power', label: 'Power', description: 'chargers, PSUs, UPS' },
  { key: 'cables', label: 'Cables & adapters', description: 'patch, power, DAC, HDMI' },
  { key: 'peripherals', label: 'Peripherals', description: 'KVM, radio dongles' },
  { key: 'consumables', label: 'Consumables', description: 'thermal pads, paste, batteries' },
  { key: 'other', label: 'Other', description: '' },
]

const GB = 1024 ** 3
const TB = 1e12

// hosts: n = number in demo-node-NN, seenMin = minutes since the last snapshot
const HOSTS = [
  {
    n: 1,
    site: 'north_lab',
    type: 'Single-board computer (8 GB)',
    formFactor: 'sbc',
    virtualType: 'bare-metal',
    role: 'Edge DNS & reverse proxy',
    provider: 'Bare Metal',
    tdpWatts: 9,
    seenMin: 12,
    smartSummary: { status: 'ok', maxTempC: 44, unhealthyDrives: [] },
    specs: {
      platform: 'aarch64',
      model: 'Orbis OR-SBC8 rev 2',
      virtual: false,
      virtualType: 'bare-metal',
      os: { name: 'Debian', version: '13', kernel: '6.12.40-arm64' },
      uptimeSeconds: 1_734_000,
      cpu: {
        model: 'ARM Cortex-A76',
        vendor: 'ARM',
        physicalCores: 4,
        logicalCores: 4,
        maxMhz: 2400,
      },
      memory: { totalBytes: 8 * GB, swapBytes: 0, zramBytes: 2 * GB, type: 'LPDDR4X', modules: [] },
      storage: {
        totalBytes: 1_000_204_886_016 + 127_865_454_592,
        driveCount: 2,
        drives: [
          {
            vendor: 'Kestrel',
            model: 'KS-N4-1T',
            serial: 'DEMO-KS1T-0101',
            sizeBytes: 1_000_204_886_016,
            interface: 'nvme',
            slot: 'nvme0',
            smartStatus: 'PASSED',
            tempC: 44,
            wearPercent: 3,
          },
          {
            vendor: 'Lumenon',
            model: 'LM-HE128',
            serial: 'DEMO-LMSD-0101',
            sizeBytes: 127_865_454_592,
            interface: 'sd',
            slot: 'mmc0',
            smartStatus: 'UNKNOWN',
            tempC: null,
            wearPercent: null,
          },
        ],
      },
      gpus: [],
      nics: [
        {
          vendor: 'Orbis',
          model: 'Onboard Gigabit Ethernet',
          serial: 'DEMO-NIC-0101',
          bus: 'platform',
          onboard: true,
          interface: 'eth0',
        },
      ],
      hats: [{ vendor: 'Kestrel', model: 'KS-HAT1 NVMe base', serial: 'DEMO-HAT-0101' }],
      usb: [{ vendor: 'Orbis', model: 'OR-ZB3 Zigbee coordinator', serial: 'DEMO-USB-0101' }],
    },
  },
  {
    n: 2,
    site: 'workshop',
    type: 'Tower workstation',
    formFactor: 'workstation',
    virtualType: 'bare-metal',
    role: 'Build & render workstation',
    provider: 'Bare Metal',
    tdpWatts: 210,
    seenMin: 4,
    smartSummary: { status: 'ok', maxTempC: 47, unhealthyDrives: [] },
    specs: {
      platform: 'x86_64',
      model: 'Tessel TW-9 tower',
      virtual: false,
      virtualType: 'bare-metal',
      os: { name: 'Ubuntu', version: '26.04', kernel: '6.17.0-12-generic' },
      uptimeSeconds: 422_000,
      cpu: {
        model: 'x86-64 16-core desktop CPU',
        vendor: 'Helixa',
        physicalCores: 16,
        logicalCores: 32,
        maxMhz: 5400,
      },
      memory: {
        totalBytes: 64 * GB,
        swapBytes: 8 * GB,
        zramBytes: 0,
        type: 'DDR5',
        modules: [
          {
            vendor: 'Helixa',
            model: 'HX5-32G',
            serial: 'DEMO-HX32-0201',
            sizeBytes: 32 * GB,
            memoryType: 'DDR5',
            speedMTs: 5600,
            slot: 'DIMM A2',
          },
          {
            vendor: 'Helixa',
            model: 'HX5-32G',
            serial: 'DEMO-HX32-0202',
            sizeBytes: 32 * GB,
            memoryType: 'DDR5',
            speedMTs: 5600,
            slot: 'DIMM B2',
          },
        ],
      },
      storage: {
        totalBytes: 2 * 2_000_398_934_016,
        driveCount: 2,
        drives: [
          {
            vendor: 'Kestrel',
            model: 'KS-N4-2T',
            serial: 'DEMO-KS2T-0201',
            sizeBytes: 2_000_398_934_016,
            interface: 'nvme',
            slot: 'nvme0',
            smartStatus: 'PASSED',
            tempC: 47,
            wearPercent: 6,
          },
          {
            vendor: 'Kestrel',
            model: 'KS-N4-2T',
            serial: 'DEMO-KS2T-0202',
            sizeBytes: 2_000_398_934_016,
            interface: 'nvme',
            slot: 'nvme1',
            smartStatus: 'PASSED',
            tempC: 43,
            wearPercent: 2,
          },
        ],
      },
      gpus: [
        {
          vendor: 'Corvid',
          model: 'CV-G16 16 GB',
          serial: 'DEMO-CV16-0201',
          vramBytes: 16 * GB,
          bus: 'pci',
          slot: 'pcie1',
        },
      ],
      nics: [
        {
          vendor: 'Brightline',
          model: '2.5GbE onboard',
          serial: 'DEMO-NIC-0201',
          bus: 'pci',
          onboard: true,
          interface: 'eno1',
        },
      ],
      hats: [],
      usb: [],
    },
  },
  {
    n: 3,
    site: 'north_lab',
    type: '4-bay NAS',
    formFactor: 'nas',
    virtualType: 'nas',
    role: 'Backups & media storage',
    provider: 'Bare Metal',
    tdpWatts: 38,
    seenMin: 38,
    driftCount: 1,
    smartSummary: { status: 'warning', maxTempC: 41, unhealthyDrives: ['DEMO-OR8T-0303'] },
    specs: {
      platform: 'x86_64',
      model: 'Orbis OR-NAS4',
      virtual: false,
      virtualType: 'nas',
      os: { name: 'NAS OS', version: '7.3', kernel: '5.10.55+' },
      uptimeSeconds: 5_290_000,
      cpu: {
        model: 'x86-64 embedded 4-core',
        vendor: 'Helixa',
        physicalCores: 4,
        logicalCores: 4,
        maxMhz: 2900,
      },
      memory: { totalBytes: 16 * GB, swapBytes: 4 * GB, zramBytes: 0, type: 'DDR4', modules: [] },
      storage: {
        totalBytes: 4 * 8_001_563_222_016,
        driveCount: 4,
        drives: [1, 2, 3, 4].map((i) => ({
          vendor: 'Orbis',
          model: 'OR-8000N',
          serial: `DEMO-OR8T-030${i}`,
          sizeBytes: 8_001_563_222_016,
          interface: 'sata',
          slot: `sata${i}`,
          smartStatus: i === 3 ? 'WARNING' : 'PASSED',
          tempC: [38, 39, 41, 37][i - 1],
          wearPercent: null,
        })),
      },
      gpus: [],
      nics: [
        {
          vendor: 'Orbis',
          model: '1GbE LAN 1',
          serial: 'DEMO-NIC-0301',
          bus: 'pci',
          onboard: true,
          interface: 'eth0',
        },
        {
          vendor: 'Brightline',
          model: 'BL-25G 2.5GbE card',
          serial: 'DEMO-NIC-0302',
          bus: 'pci',
          onboard: false,
          interface: 'eth1',
        },
      ],
      hats: [],
      usb: [],
    },
  },
  {
    n: 4,
    site: 'workshop',
    type: 'Mini PC',
    formFactor: 'server',
    virtualType: 'bare-metal',
    role: 'Home automation & test VMs',
    provider: 'Bare Metal',
    tdpWatts: 25,
    seenMin: 5 * 24 * 60 + 90, // stale: switched off for a few days
    smartSummary: { status: 'ok', maxTempC: 36, unhealthyDrives: [] },
    specs: {
      platform: 'x86_64',
      model: 'Vantor VT-MPC4',
      virtual: false,
      virtualType: 'bare-metal',
      os: { name: 'Proxmox VE', version: '9.1', kernel: '6.14.8-2-pve' },
      uptimeSeconds: 0,
      cpu: {
        model: 'x86-64 mobile 4-core',
        vendor: 'Helixa',
        physicalCores: 4,
        logicalCores: 8,
        maxMhz: 4400,
      },
      memory: {
        totalBytes: 32 * GB,
        swapBytes: 0,
        zramBytes: 0,
        type: 'DDR4',
        modules: [
          {
            vendor: 'Helixa',
            model: 'HX4-16S',
            serial: 'DEMO-HX16-0401',
            sizeBytes: 16 * GB,
            memoryType: 'DDR4',
            speedMTs: 3200,
            slot: 'SODIMM 1',
          },
          {
            vendor: 'Helixa',
            model: 'HX4-16S',
            serial: 'DEMO-HX16-0402',
            sizeBytes: 16 * GB,
            memoryType: 'DDR4',
            speedMTs: 3200,
            slot: 'SODIMM 2',
          },
        ],
      },
      storage: {
        totalBytes: 512_110_190_592,
        driveCount: 1,
        drives: [
          {
            vendor: 'Vantor',
            model: 'VT-S512',
            serial: 'DEMO-VT512-0401',
            sizeBytes: 512_110_190_592,
            interface: 'sata',
            slot: 'sata1',
            smartStatus: 'PASSED',
            tempC: 36,
            wearPercent: 11,
          },
        ],
      },
      gpus: [],
      nics: [
        {
          vendor: 'Brightline',
          model: '2.5GbE onboard',
          serial: 'DEMO-NIC-0401',
          bus: 'pci',
          onboard: true,
          interface: 'enp1s0',
        },
      ],
      hats: [],
      usb: [],
    },
  },
  {
    n: 5,
    site: 'cloud',
    type: 'Cloud VPS',
    formFactor: 'vps',
    virtualType: 'kvm',
    role: 'Off-site monitoring & VPN hub',
    provider: 'Cloud KVM',
    monthlyCost: 9,
    currency: 'USD',
    seenMin: 21,
    smartSummary: { status: 'unknown', unhealthyDrives: [] },
    specs: {
      platform: 'x86_64',
      model: 'KVM virtual machine',
      virtual: true,
      virtualType: 'kvm',
      os: { name: 'Ubuntu', version: '26.04', kernel: '6.17.0-8-generic' },
      uptimeSeconds: 2_604_000,
      cpu: {
        model: 'x86-64 virtual CPU',
        vendor: 'KVM',
        physicalCores: 2,
        logicalCores: 2,
        maxMhz: 2600,
      },
      memory: { totalBytes: 4 * GB, swapBytes: 1 * GB, zramBytes: 0, type: 'vRAM', modules: [] },
      storage: {
        totalBytes: 80 * GB,
        driveCount: 1,
        drives: [
          {
            vendor: 'KVM',
            model: 'VirtIO block 80 GB',
            serial: 'DEMO-VOL-0501',
            sizeBytes: 80 * GB,
            interface: 'virtio',
            slot: 'vda',
            smartStatus: 'UNKNOWN',
            tempC: null,
            wearPercent: null,
          },
        ],
      },
      gpus: [],
      nics: [
        {
          vendor: 'KVM',
          model: 'VirtIO network',
          serial: 'DEMO-NIC-0501',
          bus: 'pci',
          onboard: true,
          interface: 'eth0',
        },
      ],
      hats: [],
      usb: [],
    },
  },
]

// discovery imports: what they found (one found_installed movement per part)
const IMPORTS = [
  {
    n: 1,
    host: 3,
    day: 80,
    found: [
      {
        part: 3,
        slots: ['sata1', 'sata2', 'sata3', 'sata4'],
        kind: 'drive',
        serial: 'DEMO-OR8T-030',
      },
    ],
    summary: { new: 4 },
  },
  {
    n: 2,
    host: 2,
    day: 75,
    found: [
      { part: 2, slots: ['nvme0', 'nvme1'], kind: 'drive', serial: 'DEMO-KS2T-020' },
      { part: 7, slots: ['DIMM A2', 'DIMM B2'], kind: 'memory', serial: 'DEMO-HX32-020' },
      { part: 9, slots: ['pcie1'], kind: 'gpu', serial: 'DEMO-CV16-020' },
    ],
    summary: { new: 5 },
  },
  {
    // linked a serial to a part already recorded in the host: no movement
    n: 3,
    host: 1,
    day: 20,
    found: [],
    link: { part: 1, slot: 'nvme0', kind: 'drive', serial: 'DEMO-KS1T-0101' },
    summary: { serialAdded: 1, serialsLinked: 1 },
  },
]

// parts: [n, name, category, manufacturer, model, unit, lowStock|null, notes, plan]
// plan steps (days ago): ['in', day, qty, site, priceMinor] · ['install', day, qty, site, host]
// · ['move', day, qty, from, to] · ['out', day, qty, site, reason] · ['undo-in', day, qty, site]
const S = { lab: 'north_lab', shop: 'workshop', cloud: 'cloud', transit: 'in_transit' }
// prettier-ignore
const PARTS = [
  [1, 'NVMe SSD 1 TB Gen4', 'storage', 'Kestrel', 'KS-N4-1T', 'pcs', 1, '', [['in', 85, 3, S.lab, 8900], ['install', 60, 1, S.lab, 1]]],
  [2, 'NVMe SSD 2 TB Gen4', 'storage', 'Kestrel', 'KS-N4-2T', 'pcs', 1, '', [['in', 50, 1, S.shop, 14900]]],
  [3, 'NAS HDD 8 TB 7200 rpm', 'storage', 'Orbis', 'OR-8000N', 'pcs', 2, 'Keep one cold spare per NAS.', [['in', 70, 2, S.lab, 17900], ['move', 40, 1, S.lab, S.transit], ['move', 37, 1, S.transit, S.shop]]],
  [4, 'microSD 128 GB high endurance', 'storage', 'Lumenon', 'LM-HE128', 'pcs', 2, '', [['in', 88, 6, S.lab, 1800], ['install', 86, 1, S.lab, 1], ['out', 30, 1, S.lab, 'used']]],
  [5, 'SATA SSD 512 GB', 'storage', 'Vantor', 'VT-S512', 'pcs', null, '', [['in', 65, 2, S.shop, 4500], ['install', 64, 1, S.shop, 4]]],
  [6, 'USB 3 flash drive 64 GB', 'storage', 'Lumenon', 'LM-U64', 'pcs', null, 'Boot media for installs.', [['in', 55, 5, S.shop, 900], ['out', 20, 2, S.shop, 'used']]],
  [7, 'DDR5 32 GB DIMM 5600', 'components', 'Helixa', 'HX5-32G', 'pcs', null, '', [['in', 45, 2, S.shop, 9500]]],
  [8, 'DDR4 16 GB SO-DIMM 3200', 'components', 'Helixa', 'HX4-16S', 'pcs', 1, '', [['in', 66, 2, S.shop, 3900], ['install', 64, 2, S.shop, 4]]],
  [9, 'Graphics card 16 GB', 'components', 'Corvid', 'CV-G16', 'pcs', null, '', []],
  [10, 'CPU tower cooler 120 mm', 'components', 'Tessel', 'TS-C120', 'pcs', null, '', [['in', 74, 1, S.shop, 3500], ['install', 73, 1, S.shop, 2]]],
  [11, 'PCIe 2.5GbE network card', 'networking', 'Brightline', 'BL-25G', 'pcs', null, '', [['in', 58, 2, S.lab, 2900], ['install', 57, 1, S.lab, 3]]],
  [12, 'M.2 SSD heatsink', 'components', 'Tessel', 'TS-HS2', 'pcs', null, '', [['in', 48, 4, S.lab, 800]]],
  [13, 'Single-board computer 8 GB', 'computers', 'Orbis', 'OR-SBC8', 'pcs', 1, '', [['in', 84, 2, S.lab, 8000], ['install', 83, 1, S.lab, 1]]],
  [14, 'Mini PC 4-core', 'computers', 'Vantor', 'VT-MPC4', 'pcs', null, '', [['in', 68, 1, S.shop, 23900], ['install', 66, 1, S.shop, 4]]],
  [15, 'SBC NVMe base board', 'computers', 'Kestrel', 'KS-HAT1', 'pcs', null, '', [['in', 84, 2, S.lab, 1500], ['install', 82, 1, S.lab, 1]]],
  [16, 'Gigabit switch 8-port', 'networking', 'Brightline', 'BL-SW8', 'pcs', null, 'One is on its way to the Workshop.', [['in', 80, 2, S.lab, 2500], ['move', 3, 1, S.lab, S.transit]]],
  [17, 'Wi-Fi access point', 'networking', 'Brightline', 'BL-AP6', 'pcs', null, '', [['in', 42, 1, S.shop, 7900]]],
  [18, 'SFP+ DAC cable 1 m', 'cables', 'Brightline', 'BL-DAC1', 'pcs', null, '', [['in', 62, 3, S.lab, 1200], ['install', 57, 1, S.lab, 3]]],
  [19, 'USB-C PD charger 27 W', 'power', 'Lumenon', 'LM-PD27', 'pcs', 1, '', [['in', 84, 3, S.lab, 1200], ['install', 83, 1, S.lab, 1], ['out', 10, 1, S.lab, 'retired']]],
  [20, 'ATX power supply 750 W', 'power', 'Tessel', 'TS-P750', 'pcs', null, '', [['in', 74, 1, S.shop, 9900], ['install', 73, 1, S.shop, 2]]],
  [21, 'UPS 600 VA', 'power', 'Vantor', 'VT-UPS6', 'pcs', null, '', [['in', 52, 1, S.lab, 6900]]],
  [22, 'Power cable C13 1.8 m', 'cables', 'Corvid', 'CV-C13', 'pcs', null, '', [['in', 78, 6, S.lab, 400], ['install', 77, 1, S.lab, 3]]],
  [23, 'Cat6 patch cable 1 m', 'cables', 'Brightline', 'BL-C6-1', 'pcs', 4, '', [['in', 86, 10, S.lab, 200], ['out', 1, 2, S.lab, 'used']]],
  [24, 'Cat6 bulk cable', 'cables', 'Brightline', 'BL-C6-B', 'm', 10, 'Cut to length.', [['in', 60, 50, S.shop, 40], ['out', 15, 12, S.shop, 'used']]],
  [25, 'USB-C to USB-A adapter', 'cables', 'Lumenon', 'LM-CA', 'pcs', null, '', [['in', 44, 4, S.shop, 300]]],
  [26, 'HDMI cable 2 m', 'cables', 'Corvid', 'CV-H2', 'pcs', null, '', [['in', 61, 2, S.shop, 700], ['undo-in', 12, 3, S.shop]]],
  [27, 'Zigbee USB coordinator', 'peripherals', 'Orbis', 'OR-ZB3', 'pcs', null, '', [['in', 47, 1, S.lab, 2500], ['install', 46, 1, S.lab, 1]]],
  [28, 'KVM-over-IP dongle', 'peripherals', 'Vantor', 'VT-KVM', 'pcs', null, '', [['in', 33, 1, S.shop, 6900]]],
  [29, 'Thermal pad 1 mm', 'consumables', 'Tessel', 'TS-TP1', 'sheets', 2, '', [['in', 70, 5, S.shop, 600], ['out', 9, 1, S.shop, 'used']]],
  [30, 'Thermal paste 4 g', 'consumables', 'Tessel', 'TS-TG4', 'pcs', 1, '', [['in', 70, 2, S.shop, 800], ['out', 65, 1, S.shop, 'used']]],
  [31, 'CR2032 coin cell', 'consumables', 'Lumenon', 'LM-CR', 'pcs', 4, 'For the Zigbee sensors.', [['in', 56, 10, S.lab, 50], ['out', 5, 2, S.lab, 'used']]],
  [32, 'Rack shelf 1U', 'other', 'Corvid', 'CV-RS1', 'pcs', null, '', [['in', 39, 2, S.lab, 2200], ['move', 36, 1, S.lab, S.transit], ['move', 34, 1, S.transit, S.shop]]],
]

const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const pbTime = (d) => d.toISOString().replace('T', ' ')
const nameKey = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim()
const serialKey = (s) => s.toUpperCase().replace(/[\s-]+/g, '')

// -> { user, locations, hosts, categories, parts, movements, units, imports,
//      pending_snapshots, ingest_tokens }, relative to `now`
export function buildDemoFixtures(now = new Date()) {
  const nowMs = now.getTime()
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  // a day `daysAgo` before today, at hh:mm UTC
  const at = (daysAgo, minutes = 9 * 60) => new Date(midnight - daysAgo * DAY_MS + minutes * 60000)
  const created = pbTime(at(92))
  const user = DEMO_USER_ID

  const locations = SITES.map((s, i) => ({
    id: id('dmloc', i + 1),
    collectionName: 'locations',
    user,
    key: s.key,
    label: s.label,
    kind: s.kind,
    sortOrder: i,
    defaultCurrency: s.defaultCurrency,
    retired: false,
    referenced: true,
    created,
    updated: created,
  }))
  const loc = Object.fromEntries(SITES.map((s, i) => [s.key, locations[i].id]))
  const currencyOf = Object.fromEntries(SITES.map((s, i) => [locations[i].id, s.defaultCurrency]))

  const categories = CATEGORIES.map((c, i) => ({
    id: id('dmcat', i + 1),
    collectionName: 'categories',
    user,
    key: c.key,
    label: c.label,
    description: c.description,
    sortOrder: i,
    retired: false,
    referenced: true,
    created,
    updated: created,
  }))
  const cat = Object.fromEntries(CATEGORIES.map((c, i) => [c.key, categories[i].id]))

  const hostId = (n) => id('dmhst', n)
  const hosts = HOSTS.map((h, i) => {
    const label = `demo-node-${pad(h.n)}`
    const seen = new Date(nowMs - h.seenMin * 60000).toISOString()
    return {
      id: hostId(h.n),
      collectionName: 'hosts',
      user,
      key: '',
      label,
      type: h.type,
      site: loc[h.site],
      sortOrder: i,
      retired: false,
      referenced: true,
      discoveryIgnored: [],
      formFactor: h.formFactor,
      virtualType: h.virtualType,
      role: h.role,
      provider: h.provider,
      monthlyCost: h.monthlyCost ?? 0,
      currency: h.currency ?? '',
      tdpWatts: h.tdpWatts ?? 0,
      machineIdHash: `demo:${label}`,
      lastSeenAt: seen,
      lastCollector: 'stocky-collect 2.2.0',
      specs: structuredClone({ hostname: label, ...h.specs }),
      smartSummary: structuredClone(h.smartSummary),
      driftCount: h.driftCount ?? 0,
      created,
      updated: seen.replace('T', ' '),
    }
  })

  const movements = []
  const units = []
  const imports = []
  let movementN = 0
  let unitN = 0
  const blank = {
    fromLocation: '',
    fromHost: '',
    toLocation: '',
    toHost: '',
    reason: '',
    priceMinor: 0,
    priceCurrency: '',
    note: '',
    reverses: '',
    units: [],
    import: '',
  }
  // the k-th movement on a day gets a later `created` (stable order)
  const perDay = {}
  function addMovement(day, fields) {
    perDay[day] = (perDay[day] ?? 0) + 1
    const when = at(day, 9 * 60 + perDay[day] * 7)
    const m = {
      ...blank,
      id: id('dmmov', ++movementN),
      collectionName: 'movements',
      user,
      date: ymd(when),
      created: pbTime(when),
      updated: pbTime(when),
      ...fields,
    }
    movements.push(m)
    return m
  }

  const partId = (n) => id('dmprt', n)

  // discovery imports first: they are what the collector found in the hosts
  for (const imp of IMPORTS) {
    const impId = id('dmimp', imp.n)
    const when = at(imp.day, 8 * 60)
    const record = {
      id: impId,
      collectionName: 'imports',
      user,
      host: hostId(imp.host),
      created: pbTime(when),
      updated: pbTime(when),
      collectedAt: new Date(when.getTime() - 5 * 60000).toISOString(),
      collector: 'stocky-collect 2.2.0',
      hostname: `demo-node-${pad(imp.host)}`,
      machineIdHash: `demo:demo-node-${pad(imp.host)}`,
      summary: imp.summary,
      movements: [],
      undone: false,
      lastMovementAfter: '',
    }
    const newUnit = (part, slot, kind, serial, firstSeen) => {
      const u = {
        id: id('dmunt', ++unitN),
        collectionName: 'units',
        user,
        part: partId(part),
        serial,
        serialKey: serialKey(serial),
        kind,
        slot,
        host: hostId(imp.host),
        location: '',
        status: 'installed',
        firstSeen,
        lastSeen: ymd(now),
        lastImport: impId,
        created: pbTime(when),
        updated: pbTime(when),
      }
      units.push(u)
      return u.id
    }
    for (const f of imp.found) {
      const unitIds = f.slots.map((slot, i) =>
        newUnit(f.part, slot, f.kind, `${f.serial}${i + 1}`, ymd(when)),
      )
      const m = addMovement(imp.day, {
        part: partId(f.part),
        type: 'found_installed',
        quantity: f.slots.length,
        toHost: hostId(imp.host),
        units: unitIds,
        import: impId,
      })
      record.movements.push(m.id)
    }
    if (imp.link) {
      newUnit(imp.link.part, imp.link.slot, imp.link.kind, imp.link.serial, ymd(when))
    }
    record.lastMovementAfter = record.movements.at(-1) ?? movements.at(-1)?.id ?? ''
    imports.push(record)
  }

  // manual movements, in date order so stock never goes negative
  const steps = []
  for (const [n, , , , , , , , plan] of PARTS) {
    plan.forEach((s, i) => steps.push({ n, i, s }))
  }
  steps.sort((a, b) => b.s[1] - a.s[1] || a.n - b.n || a.i - b.i)
  for (const { n, s } of steps) {
    const [kind, day, qty, a, b] = s
    const part = partId(n)
    if (kind === 'in') {
      addMovement(day, {
        part,
        type: 'stock_in',
        quantity: qty,
        toLocation: loc[a],
        priceMinor: b,
        priceCurrency: currencyOf[loc[a]] || 'USD',
      })
    } else if (kind === 'install') {
      addMovement(day, {
        part,
        type: 'install',
        quantity: qty,
        fromLocation: loc[a],
        toHost: hostId(b),
      })
    } else if (kind === 'move') {
      addMovement(day, {
        part,
        type: 'move',
        quantity: qty,
        fromLocation: loc[a],
        toLocation: loc[b],
        note: b === 'in_transit' ? 'Packed in the grey parts case' : '',
      })
    } else if (kind === 'out') {
      addMovement(day, { part, type: 'stock_out', quantity: qty, fromLocation: loc[a], reason: b })
    } else if (kind === 'undo-in') {
      // a stock in typed twice by mistake, then undone (shows "Undone" in History)
      const wrong = addMovement(day, {
        part,
        type: 'stock_in',
        quantity: qty,
        toLocation: loc[a],
        note: 'Typed twice by mistake',
      })
      addMovement(day, {
        part,
        type: 'stock_out',
        quantity: qty,
        fromLocation: loc[a],
        reverses: wrong.id,
      })
    }
  }

  // part totals from the movements (what the server's movement routes keep)
  const spare = {}
  const installed = {}
  const bump = (map, p, place, q) => {
    map[p] ??= {}
    map[p][place] = (map[p][place] ?? 0) + q
    if (map[p][place] === 0) delete map[p][place]
  }
  for (const m of movements) {
    if (m.toLocation) bump(spare, m.part, m.toLocation, m.quantity)
    if (m.toHost) bump(installed, m.part, m.toHost, m.quantity)
    if (m.fromLocation) bump(spare, m.part, m.fromLocation, -m.quantity)
    if (m.fromHost) bump(installed, m.part, m.fromHost, -m.quantity)
  }
  const parts = PARTS.map(([n, name, category, manufacturer, model, unit, low, notes]) => {
    const p = partId(n)
    const sp = spare[p] ?? {}
    const first = movements.find((m) => m.part === p)
    const last = movements.filter((m) => m.part === p).at(-1)
    return {
      id: p,
      collectionName: 'parts',
      user,
      name,
      nameKey: nameKey(name),
      category: cat[category],
      unit,
      manufacturer,
      model,
      notes,
      lowStockEnabled: low !== null,
      lowStockThreshold: low ?? 0,
      spare: sp,
      installed: installed[p] ?? {},
      spareTotal: Object.values(sp).reduce((x, y) => x + y, 0),
      archived: false,
      matchKeys: [],
      created: first?.created ?? created,
      updated: last?.created ?? created,
    }
  })

  const driftHost = HOSTS.find((h) => h.driftCount)
  const pending_snapshots = [
    {
      id: id('dmsnp', 1),
      collectionName: 'pending_snapshots',
      user,
      host: hostId(driftHost.n),
      status: 'drift_pending',
      collector: 'stocky-collect 2.2.0',
      collectedAt: new Date(nowMs - driftHost.seenMin * 60000).toISOString(),
      diffSummary: {
        new: 1,
        smartWarnings: ['DEMO-OR8T-0303 (sata3): reallocated sectors rising'],
      },
      snapshot: {
        host: { hostname: `demo-node-${pad(driftHost.n)}` },
        items: [
          {
            kind: 'drive',
            vendor: 'Orbis',
            model: 'OR-8000N',
            serial: 'DEMO-OR8T-0305',
            slot: 'usb1',
          },
        ],
      },
      created: pbTime(new Date(nowMs - driftHost.seenMin * 60000)),
      updated: pbTime(new Date(nowMs - driftHost.seenMin * 60000)),
    },
  ]

  return {
    user: {
      id: user,
      collectionName: 'users',
      email: '',
      seedVersion: 1,
      seedPreset: 'demo',
      lastMovementId: '', // no Undo in a read-only demo
      verified: true,
      created,
      updated: created,
    },
    locations,
    hosts,
    categories,
    parts,
    movements,
    units,
    imports,
    pending_snapshots,
    ingest_tokens: [],
  }
}
