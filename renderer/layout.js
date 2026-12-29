function sync() {
  active.geojson = format.writeFeaturesObject(active.layer.getSource().getFeatures(), { featureProjection: 'EPSG:3857', dataProjection: 'EPSG:4326' });
}
const reopen = () => { $('dlg').close(); $('table').onclick(); };
function editField(remove) {
  const name = $('field').value.trim();
  if (!name || name === 'geometry') return log('Geçerli bir alan adı yazın.');
  if (!remove && keys.includes(name)) return log('Bu alan zaten var.');
  rows.forEach(r => remove ? r.f.unset(name) : r.f.set(name, null));
  sync(); reopen();
}
$('addField').onclick = () => editField(false);
$('delField').onclick = () => editField(true);
$('calc').onclick = () => run('Alan hesaplama', async () => {
  const target = active;
  const result = await osgis.engine('calc', { geojson: target.geojson, field: $('field').value.trim(), expression: $('formula').value });
  target.geojson = result;
  target.layer.getSource().clear();
  target.layer.getSource().addFeatures(format.readFeatures(result, { featureProjection: 'EPSG:3857' }));
  if (active === target) reopen();
});

const papers = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841] };
const xml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let shot, sheet;

function compose() {
  let [w, h] = papers[$('paper').value];
  if ($('orient').value === 'port') [w, h] = [h, w];
  const u = Math.min(w, h) / 210, m = 10 * u, legend = 55 * u, top = m + 20 * u;
  const boxW = w - 3 * m - legend, boxH = h - top - m - 22 * u;
  const k = Math.min(boxW / shot.width, boxH / shot.height), mw = shot.width * k, mh = shot.height * k;
  const perMm = shot.resolution / k;
  const max = perMm * mw / 4, step = 10 ** Math.floor(Math.log10(max));
  const length = [5, 2, 1].map(n => n * step).find(n => n <= max);
  const text = (x, y, size, value, extra = '') => `<text x="${x}" y="${y}" font-size="${size * u}" ${extra}>${xml(value)}</text>`;
  const lx = m * 2 + boxW;
  const items = layers.filter(l => l.layer.getVisible()).reverse().map((l, i) =>
    `<rect x="${lx}" y="${top + (10 + i * 7) * u}" width="${6 * u}" height="${4 * u}" fill="${l.color}"/>` +
    text(lx + 9 * u, top + (13.5 + i * 7) * u, 3.5, l.name.slice(0, 26))).join('');
  const by = top + mh + 8 * u, bar = length / perMm;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" font-family="Segoe UI, sans-serif">
<rect width="${w}" height="${h}" fill="white"/>
${text(m, m + 8 * u, 9, $('title').value)}${text(m, m + 15 * u, 4.5, $('subtitle').value)}
<image x="${m}" y="${top}" width="${mw}" height="${mh}" href="${shot.url}"/>
<rect x="${m}" y="${top}" width="${mw}" height="${mh}" fill="none" stroke="black" stroke-width="${0.4 * u}"/>
${text(lx, top + 4 * u, 5, 'Lejant')}${items}
<path d="M${lx + 6 * u} ${h - m - 32 * u}l${5 * u} ${14 * u}l${-5 * u} ${-4 * u}l${-5 * u} ${4 * u}z"/>${text(lx + 4 * u, h - m - 35 * u, 5, 'K')}
<rect x="${m}" y="${by}" width="${bar}" height="${2 * u}"/>
${text(m, by + 7 * u, 3.5, `${length >= 1000 ? length / 1000 + ' km' : length + ' m'}  (yaklaşık 1:${Math.round(perMm * 1000).toLocaleString('tr-TR')})`)}
${text(m, h - m, 3.5, $('desc').value)}
${text(lx, h - m, 2.5, $('base').value === 'osm' ? '© OpenStreetMap katkıcıları' : $('base').value === 'none' ? '' : 'Altlık © Esri')}
</svg>`;
  sheet = { svg, w, h };
  $('preview').src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

$('layout').onclick = () => run('Harita tasarımı', async () => {
  const { x, y, width, height } = $('map').getBoundingClientRect();
  document.body.classList.add('printing');
  await new Promise(r => setTimeout(r, 200));
  const url = await osgis.capture({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) });
  document.body.classList.remove('printing');
  const resolution = ol.proj.getPointResolution('EPSG:3857', view.getResolution(), view.getCenter());
  shot = { url, width, height, resolution };
  compose(); $('sheet').showModal();
});
['paper', 'orient', 'title', 'subtitle', 'desc'].forEach(id => { $(id).onchange = compose; });
$('sheetClose').onclick = () => $('sheet').close();
$('pdf').onclick = () => run('PDF çıktısı', () => { compose(); return osgis.pdf(sheet.svg, sheet.w, sheet.h); });
$('svg').onclick = () => {
  compose();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([sheet.svg], { type: 'image/svg+xml' }));
  link.download = 'harita.svg'; link.click();
};
