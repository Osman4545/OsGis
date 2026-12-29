const $ = id => document.getElementById(id);
const esri = s => new ol.source.XYZ({ url: `https://server.arcgisonline.com/ArcGIS/rest/services/${s}/MapServer/tile/{z}/{y}/{x}`, attributions: 'Tiles © Esri' });
const sources = { topo: () => esri('World_Topo_Map'), img: () => esri('World_Imagery'), osm: () => new ol.source.OSM(), none: () => null };
const base = new ol.layer.Tile({ source: sources.topo() });
const view = new ol.View({ center: ol.proj.fromLonLat([35, 39]), zoom: 6 });
const map = new ol.Map({ target: 'map', layers: [base], view });
map.addControl(new ol.control.ScaleLine());
const format = new ol.format.GeoJSON();
const colors = ['#e4572e', '#19a7b8', '#8a4fff', '#2e933c', '#d81b60'];
let layers = [], active = null, projectFile = null, count = 0;

const log = m => { $('log').prepend(`${new Date().toLocaleTimeString('tr-TR')}  ${m}\n`); };
osgis.onLog(log);

function addLayer(name, geojson, color = colors[count++ % colors.length], visible = true) {
  const source = new ol.source.Vector({ features: format.readFeatures(geojson, { featureProjection: 'EPSG:3857' }) });
  const stroke = new ol.style.Stroke({ color, width: 2 }), fill = new ol.style.Fill({ color: color + '44' });
  const layer = new ol.layer.Vector({ source, visible, style: new ol.style.Style({ stroke, fill, image: new ol.style.Circle({ radius: 5, stroke, fill }) }) });
  map.addLayer(layer);
  active = { name, geojson, color, layer };
  layers.push(active);
  render();
}

function addRaster(name, r, visible = true) {
  const source = new ol.source.ImageStatic({ url: 'data:image/png;base64,' + r.png, imageExtent: r.extent, projection: 'EPSG:3857' });
  const layer = new ol.layer.Image({ source, visible });
  map.addLayer(layer);
  active = { name, layer, color: '#aaaaaa', raster: r.path, extent: r.extent };
  layers.push(active);
  log(`${name}: ${r.stats}`);
  render();
}

function zoom(l) {
  if (l.raster) return view.fit(l.extent, { padding: [40, 40, 40, 40] });
  if (l.layer.getSource().getFeatures().length) view.fit(l.layer.getSource().getExtent(), { padding: [40, 40, 40, 40], maxZoom: 17 });
}

function render() {
  $('empty').hidden = layers.length > 0;
  const chosen = $('other').value;
  $('other').replaceChildren(...layers.map(l => new Option(l.name, l.name)));
  if (layers.some(l => l.name === chosen)) $('other').value = chosen;
  $('layers').replaceChildren(...[...layers].reverse().map(l => {
    const li = document.createElement('li'), box = document.createElement('input'), name = document.createElement('span'), del = document.createElement('button');
    box.type = 'checkbox'; box.checked = l.layer.getVisible();
    box.onchange = () => l.layer.setVisible(box.checked);
    name.textContent = name.title = l.name; name.style.borderLeft = `4px solid ${l.color}`; name.style.paddingLeft = '6px';
    del.textContent = '×'; del.title = 'Katmanı kaldır';
    del.onclick = e => { e.stopPropagation(); map.removeLayer(l.layer); layers = layers.filter(x => x !== l); if (active === l) active = layers.at(-1) || null; render(); };
    li.className = l === active ? 'active' : '';
    li.onclick = () => { active = l; render(); };
    li.ondblclick = () => zoom(l);
    li.append(box, name, del);
    return li;
  }));
}

async function run(label, job) {
  $('busy').hidden = false; log(label + ' başladı');
  try { await job(); log(label + ' tamamlandı'); }
  catch (e) { log('Hata: ' + e.message); }
  $('busy').hidden = true;
}

async function load(paths) {
  for (const path of paths.filter(p => /\.(shp|geojson|json|gpkg|kml|gml|dxf|tiff?|img|asc|dem)$/i.test(p))) {
    const name = path.split(/[\\/]/).pop();
    await run(name + ' yükleme', async () => {
      if (/\.(tiff?|img|asc|dem)$/i.test(path)) addRaster(name, await osgis.engine('raster_load', { path }));
      else addLayer(name, await osgis.engine('load', { path }));
      zoom(active);
    });
  }
}

$('add').onclick = async () => load(await osgis.openData());
document.ondragover = e => e.preventDefault();
document.ondrop = e => { e.preventDefault(); load([...e.dataTransfer.files].map(f => osgis.pathOf(f))); };
$('base').onchange = e => base.setSource(sources[e.target.value]());
$('cancel').onclick = () => osgis.cancel();

document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => {
  const input = active, tool = b.dataset.tool;
  if (!input || input.raster) return log('Önce bir vektör katmanı seçin.');
  run(b.textContent, async () => addLayer(`${input.name} – ${b.textContent}`,
    await osgis.engine(tool, { geojson: input.geojson, distance: Number($('dist').value) })));
});

document.querySelectorAll('[data-how]').forEach(b => b.onclick = () => {
  const input = active, second = layers[$('other').selectedIndex], how = b.dataset.how;
  if (!input || !second || input === second || input.raster || second.raster) return log('Soldan bir katman, listeden farklı bir ikinci katman seçin.');
  run(b.textContent, async () => addLayer(`${input.name} – ${b.textContent}`,
    await osgis.engine('overlay', { geojson: input.geojson, other: second.geojson, how })));
});

map.on('pointermove', e => {
  const [x, y] = ol.proj.toLonLat(e.coordinate);
  $('coord').textContent = `EPSG:4326  ${x.toFixed(5)}, ${y.toFixed(5)}`;
});
map.on('singleclick', e => {
  const f = map.forEachFeatureAtPixel(e.pixel, f => f);
  $('attrs').replaceChildren();
  if (!f) return;
  for (const [k, v] of Object.entries(f.getProperties())) {
    if (k === 'geometry') continue;
    const row = $('attrs').insertRow();
    row.insertCell().textContent = k; row.insertCell().textContent = v ?? '';
  }
});

async function save(as) {
  const data = { version: 1, base: $('base').value, center: view.getCenter(), zoom: view.getZoom(),
    layers: layers.map(l => l.raster ? { name: l.name, raster: l.raster, visible: l.layer.getVisible() } : ({ name: l.name, color: l.color, visible: l.layer.getVisible(), geojson: l.geojson })) };
  await run('Kaydetme', async () => { projectFile = await osgis.save(JSON.stringify(data), as ? null : projectFile) || projectFile; });
}
$('save').onclick = () => save(false);
$('saveAs').onclick = () => save(true);
$('open').onclick = () => run('Proje açma', async () => {
  const r = await osgis.open();
  if (!r) return;
  const p = JSON.parse(r.text);
  layers.forEach(l => map.removeLayer(l.layer)); layers = []; active = null;
  for (const l of p.layers) {
    if (l.raster) addRaster(l.name, await osgis.engine('raster_load', { path: l.raster }), l.visible);
    else addLayer(l.name, l.geojson, l.color, l.visible);
  }
  $('base').value = p.base; base.setSource(sources[p.base]());
  view.setCenter(p.center); view.setZoom(p.zoom); projectFile = r.file; render();
});
document.onkeydown = e => { if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); save(e.shiftKey); } };

document.querySelectorAll('[data-raster]').forEach(b => b.onclick = () => {
  const input = active, cmd = b.dataset.raster;
  if (!input?.raster) return log('Önce bir raster katmanı seçin.');
  const args = { path: input.raster };
  if (cmd === 'band_math') args.expression = $('expr').value;
  if (cmd === 'terrain') args.kind = b.dataset.kind;
  if (cmd === 'kmeans') args.classes = Number($('classes').value);
  run(b.textContent, async () => addRaster(`${input.name} – ${b.textContent}`, await osgis.engine(cmd, args)));
});

let rows = [], keys = [], sortKey = null, direction = 1;
function drawTable() {
  const q = $('filter').value.toLocaleLowerCase('tr');
  const shown = rows.filter(r => keys.some(k => String(r.p[k] ?? '').toLocaleLowerCase('tr').includes(q)) || !q);
  if (sortKey) shown.sort((x, y) => direction * String(x.p[sortKey] ?? '').localeCompare(String(y.p[sortKey] ?? ''), 'tr', { numeric: true }));
  $('grid').replaceChildren();
  const head = $('grid').insertRow();
  head.insertCell();
  keys.forEach(k => {
    const cell = head.insertCell(); cell.textContent = k; cell.style.fontWeight = 'bold';
    cell.onclick = () => { direction = sortKey === k ? -direction : 1; sortKey = k; drawTable(); };
  });
  shown.slice(0, 2000).forEach(r => {
    const row = $('grid').insertRow();
    const go = document.createElement('button'); go.textContent = 'Git'; row.insertCell().append(go);
    keys.forEach(k => {
      const cell = row.insertCell(); cell.textContent = r.p[k] ?? ''; cell.contentEditable = 'plaintext-only';
      cell.onblur = () => {
        const t = cell.textContent.trim();
        if (t === String(r.p[k] ?? '')) return;
        const numeric = rows.some(x => typeof x.p[k] === 'number');
        const value = t === '' ? null : numeric && !isNaN(Number(t)) ? Number(t) : t;
        r.p[k] = value; r.f.set(k, value); sync();
      };
    });
    go.onclick = () => { $('dlg').close(); view.fit(r.f.getGeometry().getExtent(), { maxZoom: 17, padding: [80, 80, 80, 80] }); };
  });
  return shown;
}
$('table').onclick = () => {
  if (!active || active.raster) return log('Önce bir vektör katmanı seçin.');
  rows = active.layer.getSource().getFeatures().map(f => { const { geometry, ...p } = f.getProperties(); return { f, p }; });
  keys = [...new Set(rows.flatMap(r => Object.keys(r.p)))]; sortKey = null; $('filter').value = '';
  drawTable(); $('dlg').showModal();
};
$('filter').oninput = drawTable;
$('close').onclick = () => $('dlg').close();
$('csv').onclick = () => {
  const quote = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const text = [keys.map(quote).join(';'), ...rows.map(r => keys.map(k => quote(r.p[k])).join(';'))].join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' }));
  link.download = 'oznitelikler.csv'; link.click();
};
$('png').onclick = () => run('PNG çıktısı', () => {
  const { x, y, width, height } = $('map').getBoundingClientRect();
  return osgis.png({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) });
});
