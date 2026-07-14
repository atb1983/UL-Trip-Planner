import re
import os
import json

PROJ = '/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner'

# ── 1. Extract all client-side RPC calls ──────────────────────────
client_calls = set()
rpc_pattern = re.compile(r"""\.rpc\s*\(\s*['"]([^'"]+)['"]""")

for root, dirs, files in os.walk(PROJ):
    # Skip node_modules, public, .git
    dirs[:] = [d for d in dirs if d not in ('node_modules', '.git', 'public', '.kilo')]
    for f in files:
        if f.endswith(('.html', '.mjs', '.js', '.cjs')):
            path = os.path.join(root, f)
            try:
                with open(path, 'r') as fh:
                    for match in rpc_pattern.findall(fh.read()):
                        client_calls.add(match)
            except:
                pass

# ── 2. Extract server-side schema registrations ───────────────────
schema_methods = set()
schema_path = os.path.join(PROJ, 'server', 'rpc-schemas.js')
try:
    with open(schema_path, 'r') as f:
        content = f.read()
    # Match: const methodName = ...
    for match in re.finditer(r'const\s+(\w+)\s*=\s*(?:permissive|z\.)', content):
        schema_methods.add(match.group(1))
    # Also match the export list entries: methodName,
    in_export = False
    for line in content.split('\n'):
        if 'module.exports' in line or 'export {' in line:
            in_export = True
            continue
        if in_export:
            if '}' in line:
                in_export = False
            for m in re.finditer(r'\b(\w+)\s*,?\s*$', line.strip()):
                name = m.group(1)
                if name not in ('permissive', 'looseObj', 'stringKey', 'z'):
                    schema_methods.add(name)
except:
    pass

# ── 3. Extract server-side implementations ────────────────────────
server_impls = set()
server_path = os.path.join(PROJ, 'server', 'server.js')
try:
    with open(server_path, 'r') as f:
        content = f.read()
    # Match: context.methodName = ... or globalThis.methodName = ...
    for match in re.finditer(r'(?:context|globalThis)\.(\w+)\s*=', content):
        server_impls.add(match.group(1))
    # Also match: context.methodName !== 'function' guards
    for match in re.finditer(r"typeof\s+context\.(\w+)\s*!==\s*'function'", content):
        server_impls.add(match.group(1))
except:
    pass

# ── 4. Cross-reference ────────────────────────────────────────────
print("=" * 70)
print("RPC AUDIT: Client Calls ↔ Schema ↔ Server Impls")
print("=" * 70)

print(f"\n📞 Client RPC calls found: {len(client_calls)}")
print(f"📋 Schema entries: {len(schema_methods)}")
print(f"⚙️  Server implementations: {len(server_impls)}")

# Filter out non-RPC entries from server_impls (like HtmlService, ScriptApp, etc.)
non_rpc = {'HtmlService', 'ScriptApp', 'CacheService', 'PropertiesService', 
           'UrlFetchApp', 'ContentService', 'Session', 'Utilities',
           'console', 'global', 'process', 'require', 'module', 'exports',
           'express', 'mongoose', 'passport', 'crypto', 'path', 'fs', 'os',
           'MongoStore', 'Object', 'Array', 'String', 'Number', 'Boolean',
           'Date', 'Math', 'JSON', 'Error', 'Promise', 'Map', 'Set',
           'WeakMap', 'Proxy', 'Reflect', 'Symbol', 'Intl', 'Atomics',
           'BigInt', 'SharedArrayBuffer', 'DataView', 'Float32Array',
           'Float64Array', 'Int8Array', 'Int16Array', 'Int32Array',
           'Uint8Array', 'Uint8ClampedArray', 'Uint16Array', 'Uint32Array',
           'AbortController', 'AbortSignal', 'BroadcastChannel',
           'CustomEvent', 'Event', 'EventTarget', 'MessageChannel',
           'MessagePort', 'MutationObserver', 'ResizeObserver',
           'IntersectionObserver', 'PerformanceObserver', 'ReportingObserver',
           'TextDecoder', 'TextEncoder', 'URL', 'URLSearchParams',
           'FormData', 'Blob', 'File', 'FileReader', 'FileList',
           'DOMException', 'NodeFilter', 'XSLTProcessor', 'DOMParser',
           'XMLSerializer', 'Node', 'Document', 'Element', 'HTMLElement',
           'DocumentFragment', 'Text', 'Comment', 'Range', 'Selection',
           'fetch', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
           'queueMicrotask', 'structuredClone', 'atob', 'btoa',
           'self', 'globalThis', 'window', 'document', 'navigator',
           'location', 'history', 'screen', 'performance', 'localStorage',
           'sessionStorage', 'indexedDB', 'caches', 'CookieStore',
           'Notification', 'Worker', 'SharedWorker', 'ServiceWorker',
           'WebSocket', 'EventSource', 'RTCPeerConnection', 'MediaStream',
           'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback',
           'cancelIdleCallback', 'createImageBitmap', 'reportError',
           'eval', 'isFinite', 'isNaN', 'parseFloat', 'parseInt',
           'decodeURI', 'decodeURIComponent', 'encodeURI', 'encodeURIComponent',
           'escape', 'unescape',
           # Project-specific non-RPC globals
           'bootLog', 'renderTemplate', 'renderTemplateImpl', 'AstroEventsPresenter',
           'LunarPhasePresenter', 'GearRepository', 'FavoritePlacesRepository',
           'FavoritePlacesRepositoryInstance', 'GearRepositoryInstance',
           'WeatherInteractor', 'MissionPlanner', 'AstroEventsService',
           'api_service', 'apiService', 'FocusTrap', 'FragmentLoader',
           'ComponentStats', 'NotificationCenter', 'RosterService',
           'EnvironmentUtils', 'DesignTokens', 'i18n', 'I18nBridge',
           'MissionWindowService', 'WeatherProcessingService', 'WeatherService',
           'WeatherCoordinator', 'PayloadOptimizationService', 'NutritionService',
           'WarningService', 'JournalService', 'PdfService', 'VisualizationService',
           'GearLogicService', 'WindowNetworkMonitorService', 'AstroEvaluator',
           'TacticalWindowEvaluator', 'LogisticsEvaluator', 'SituationReportPresenter',
           'SponsorPresenter', 'SavedLocationsPresenter', 'PluginsPresenter',
           'LunarPhasePresenter', 'ApiKeyManager', 'OverpassDiscovery',
           'ConfigLoader', 'SavedLocationsPresenter',
}

# Clean server_impls
server_impls_clean = set()
for m in server_impls:
    if m not in non_rpc and not m.startswith('__') and not m.startswith('_'):
        server_impls_clean.add(m)

print(f"\n⚙️  Server impls (filtered): {len(server_impls_clean)}")

# ── 5. Gaps ───────────────────────────────────────────────────────
print("\n" + "=" * 70)
print("🔴 GAP: Called from client, in schema, but NO server impl")
print("=" * 70)
schema_no_impl = []
for m in sorted(client_calls & schema_methods):
    if m not in server_impls_clean:
        schema_no_impl.append(m)
        print(f"  ❌ {m}")

if not schema_no_impl:
    print("  ✅ None!")

print("\n" + "=" * 70)
print("🟡 GAP: Called from client, NOT in schema")
print("=" * 70)
not_in_schema = []
for m in sorted(client_calls - schema_methods):
    not_in_schema.append(m)
    print(f"  ⚠️  {m}")

if not not_in_schema:
    print("  ✅ None!")

print("\n" + "=" * 70)
print("🟠 GAP: In schema, has NO server impl AND no known client calls")
print("=" * 70)
orphan_schema = []
for m in sorted(schema_methods - client_calls - server_impls_clean):
    orphan_schema.append(m)
    print(f"  🟠 {m} (schema-only, no impl, no client caller)")

if not orphan_schema:
    print("  ✅ None!")

print("\n" + "=" * 70)
print("✅ HEALTHY: Has client calls, schema, AND server impl")
print("=" * 70)
healthy = sorted(client_calls & schema_methods & server_impls_clean)
for m in healthy:
    print(f"  ✅ {m}")
print(f"\n  Total healthy: {len(healthy)}")

# ── Summary ───────────────────────────────────────────────────────
print("\n" + "=" * 70)
print("SUMMARY")
print("=" * 70)
print(f"  Client RPC calls:        {len(client_calls)}")
print(f"  Schema entries:          {len(schema_methods)}")
print(f"  Server implementations:  {len(server_impls_clean)}")
print(f"  🔴 Schema but no impl:    {len(schema_no_impl)}")
print(f"  🟡 Not in schema:         {len(not_in_schema)}")
print(f"  🟠 Orphan schema entries: {len(orphan_schema)}")
print(f"  ✅ Healthy:               {len(healthy)}")
