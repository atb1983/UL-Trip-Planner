// 5K Verde web scaffold
document.getElementById('vk-year')?.replaceChildren(document.createTextNode(String(new Date().getFullYear())));

export async function fetchJson(url, opts) {
  const res = await fetch(url, { headers: { 'Accept': 'application/json' }, ...opts });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
