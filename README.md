# OsGis Desktop 0.1

Gerekli (yalnızca derleme için): Node.js 20+, Python 3.12, internet.

- Derleme: `build.bat` -> `dist\OsGis-Setup.exe` ve `dist\OsGis-Portable.exe`
- Geliştirme: `pip install -r engine\requirements.txt`, `npm install`, `npm start`

Çalışan: veri yükleme (SHP, GeoJSON, GPKG'nin ilk katmanı, KML, GML, DXF*), katman listesi,
öznitelik görüntüleme, Buffer, Centroid, Convex Hull, Dissolve, Parçalara ayır, Clip, Intersection, Union, Difference, .osgis proje, altlık haritalar.
*DXF dosyalarında CRS olmadığı için şimdilik hata verir.

Sınırlar: Buffer otomatik UTM diliminde hesaplanır (geniş alanlarda hassasiyet düşer).
Büyük veriler GeoJSON olarak aktarıldığından yavaşlayabilir. Altlıklar internet ister.
