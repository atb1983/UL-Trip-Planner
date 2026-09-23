const fs = require("fs");
const path = require("path");
const vm = require("vm");

function stripEsm(src) {
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, "").replace(/^\s*export\s+/gm, "");
}

function loadMapPanel(mockWindow) {
  const src = fs.readFileSync(path.join(process.cwd(), "src/panels/MapPanel.mjs"), "utf8");
  const mockDocument = {
    createElement: () => ({
      _innerHTML: "",
      set innerHTML(v) { this._innerHTML = v; },
      get innerHTML() { return this._innerHTML; },
      querySelector: function (sel) {
        if (sel === "#mp-wp-list" || sel === "#mp-route-stops" || sel === "#mp-poi-list") {
          if (!this._wpList) {
            this._wpList = {
              _innerHTML: "",
              set innerHTML(v) { this._innerHTML = v; },
              get innerHTML() { return this._innerHTML; },
              classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
              querySelector: function () { return null; },
              querySelectorAll: function () { return []; },
              addEventListener: function () {}
            };
          }
          return this._wpList;
        }
        return null;
      },      querySelectorAll: function (sel) { return []; }
    }),
  };
  const win = {
      document: mockDocument,
      console,
      setTimeout,
      clearTimeout,
      window: {},
      ...mockWindow
    };
    const sandbox = { console, setTimeout, clearTimeout, document: mockDocument, window: win };
    vm.createContext(sandbox);
    vm.runInContext(stripEsm(src), sandbox);
    return sandbox.window;
}

function createSlotEl() {
  var el = {
    _innerHTML: "",
    _classList: {},
    _children: [],
    isConnected: true,
    parentNode: null,
    set innerHTML(v) { this._innerHTML = v; },
    get innerHTML() { return this._innerHTML; },
    querySelector: function (sel) {
      if (sel === "#mp-wp-list" || sel === "#mp-route-stops" || sel === "#mp-poi-list") {
        if (!this._wpList) {
          this._wpList = {
            _innerHTML: "",
            set innerHTML(v) { this._innerHTML = v; },
            get innerHTML() { return this._innerHTML; },
            classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
            querySelector: function () { return null; },
            querySelectorAll: function () { return []; },
            addEventListener: function () {}
          };
        }
        return this._wpList;
      }
      return null;
    },
    querySelectorAll: function (sel) { return []; },
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    addEventListener: function () {},
    removeEventListener: function () {},
    dispatchEvent: function () { return true; },
    closest: function () { return { classList: { contains: function () { return false; } } }; }
  };
  return el;
}

const fcWin = loadMapPanel();
const fcSlot = createSlotEl();
fcSlot.closest = function () { return { classList: { contains: function () { return false; } } }; };
fcWin.MapPanel.mount(fcSlot, {
  newRoute: true,
  waypoints: [
    { lat: 40.0, lon: -3.0, name: "North Peak", type: "origin" },
    { lat: 40.1, lon: -3.1, name: "Camp", type: "waypt" }
  ],
  transportMode: "walk"
});
const fcList = fcSlot.querySelector("#mp-route-stops");
console.log("fcList:", fcList);
console.log("fcList type:", typeof fcList);
console.log("fcList is null:", fcList === null);
if (fcList) {
  console.log("innerHTML length:", fcList._innerHTML.length);
  console.log("has mp-stop-icon:", /mp-stop-icon/.test(fcList._innerHTML));
  console.log("has ⛳:", /⛳/.test(fcList._innerHTML));
  console.log("has mp-stop-role-badge:", /mp-stop-role-badge/.test(fcList._innerHTML));
  console.log("first 500 chars:", fcList._innerHTML.substring(0, 500));
}
