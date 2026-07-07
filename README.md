# Vietnam Administrative Unit Visual Centers

**English** | [Tiếng Việt](#tiếng-việt)

Maps the visual center (pole of inaccessibility) of every commune-level
administrative unit (phường/xã — "ward") in Vietnam, using the post-July-2025
two-tier administrative structure (34 provinces → 3,321 wards).

## Data source

[`thanglequoc/vietnamese-provinces-database`](https://github.com/thanglequoc/vietnamese-provinces-database)
(MIT licensed, sourced from the General Statistics Office of Vietnam).

## Pipeline

```bash
npm install
npm run fetch   # downloads + extracts the source GeoJSON archive into data/raw/
npm run build   # computes visual centers, simplifies geometry, writes outputs
npm run serve   # serves web/ locally (http://localhost:3000)
```

`npm run build` computes, for each ward, the **pole of inaccessibility** of its
largest constituent polygon (via [`polylabel`](https://github.com/mapbox/polylabel)),
verifies the point falls inside the ward's true (pre-simplification) geometry,
and fails the build if any province/ward count or containment check doesn't match
expectations (34 provinces, 3,321 wards, 0 containment failures).

## Outputs

- **`visual-centers.json`** — the deliverable export: provinces → wards → visual
  center, e.g.:
  ```json
  {
    "generatedAt": "2026-07-07T07:56:20.513Z",
    "source": "thanglequoc/vietnamese-provinces-database",
    "provinceCount": 34,
    "wardCount": 3321,
    "provinces": [
      {
        "code": "01",
        "name": "Hà Nội",
        "fullName": "Thành phố Hà Nội",
        "wardCount": 126,
        "wards": [
          {
            "code": "00004",
            "name": "Ba Đình",
            "nameEn": "Ba Dinh",
            "fullName": "Phường Ba Đình",
            "areaKm2": 2.97,
            "visualCenter": [105.8379, 21.0364]
          }
        ]
      }
    ]
  }
  ```
- **`visual-centers.csv`** — the same data flattened to one row per ward
  (`province_code, province_name, province_full_name, ward_code, ward_name,
  ward_name_en, ward_full_name, area_km2, visual_center_lng,
  visual_center_lat`), UTF-8 with a BOM so Excel opens the Vietnamese text
  correctly.
- **`web/data/centers.geojson`** — all 3,321 ward visual centers as Point
  features (always loaded by the site).
- **`web/data/provinces.geojson`** — simplified province outlines.
- **`web/data/wards/{provinceCode}.geojson`** — simplified ward boundaries per
  province, fetched on demand when a province is selected in the site.
- **`web/downloads/`** — copies of `visual-centers.json`/`.csv` served to the
  site's download buttons.

## Website

Static site in `web/` (vanilla JS + [Leaflet](https://leafletjs.com/) +
OpenStreetMap tiles, no build step). Features:

- All ward visual centers shown as markers; ward name labels appear when
  zoomed in or when a province filter is active.
- Clicking a province outline (or picking it from the dropdown) loads and
  draws that province's ward boundaries on demand and zooms to fit.
- Text search over ward names, with Vietnamese diacritic-insensitive
  matching (e.g. "ba dinh" matches "Ba Đình").
- Download buttons for the full dataset as JSON or CSV.

Serve with `npm run serve`, or any static file server pointed at `web/`.

---

## Tiếng Việt

[English](#vietnam-administrative-unit-visual-centers) | **Tiếng Việt**

Hiển thị tâm trực quan (visual center, hay "pole of inaccessibility" — điểm
nằm sâu nhất bên trong hình dạng, cách biên giới xa nhất) của từng đơn vị
hành chính cấp xã (phường/xã) tại Việt Nam, theo mô hình chính quyền địa
phương hai cấp áp dụng từ tháng 7/2025 (34 tỉnh/thành phố → 3.321 phường/xã).

### Nguồn dữ liệu

[`thanglequoc/vietnamese-provinces-database`](https://github.com/thanglequoc/vietnamese-provinces-database)
(giấy phép MIT, dữ liệu lấy từ Tổng cục Thống kê Việt Nam).

### Quy trình xử lý dữ liệu

```bash
npm install
npm run fetch   # tải và giải nén dữ liệu GeoJSON gốc vào data/raw/
npm run build   # tính tâm trực quan, đơn giản hoá hình học, ghi ra các tệp kết quả
npm run serve   # chạy thư mục web/ ở địa chỉ http://localhost:3000
```

`npm run build` tính, với mỗi phường/xã, **điểm cực khó tiếp cận** (pole of
inaccessibility) của đa giác lớn nhất trong ranh giới đơn vị đó (dùng thư viện
[`polylabel`](https://github.com/mapbox/polylabel)), kiểm tra điểm này thực sự
nằm trong ranh giới gốc (trước khi đơn giản hoá), và sẽ báo lỗi dừng build nếu
số lượng tỉnh/phường hoặc kết quả kiểm tra không khớp kỳ vọng (34 tỉnh/thành,
3.321 phường/xã, 0 lỗi nằm ngoài ranh giới).

### Các tệp kết quả

- **`visual-centers.json`** — tệp xuất chính: tỉnh/thành → phường/xã → tâm
  trực quan (xem cấu trúc mẫu ở phần tiếng Anh phía trên).
- **`visual-centers.csv`** — cùng dữ liệu trên nhưng ở dạng bảng, mỗi dòng là
  một phường/xã (`province_code, province_name, province_full_name,
  ward_code, ward_name, ward_name_en, ward_full_name, area_km2,
  visual_center_lng, visual_center_lat`), mã hoá UTF-8 kèm BOM để Excel hiển
  thị đúng tiếng Việt có dấu.
- **`web/data/centers.geojson`** — toạ độ tâm trực quan của cả 3.321 phường/xã
  (luôn được tải khi mở trang).
- **`web/data/provinces.geojson`** — ranh giới các tỉnh/thành đã đơn giản hoá.
- **`web/data/wards/{provinceCode}.geojson`** — ranh giới phường/xã theo từng
  tỉnh/thành (đã đơn giản hoá), chỉ tải khi người dùng chọn tỉnh/thành đó.
- **`web/downloads/`** — bản sao của `visual-centers.json`/`.csv` phục vụ hai
  nút tải dữ liệu trên trang web.

### Trang web

Trang tĩnh trong thư mục `web/` (JavaScript thuần + [Leaflet](https://leafletjs.com/)
+ nền bản đồ OpenStreetMap, không cần bước build). Các tính năng:

- Hiển thị tâm trực quan của mọi phường/xã dưới dạng điểm đánh dấu; tên
  phường/xã hiện lên khi phóng to bản đồ hoặc khi đang lọc theo một tỉnh/thành.
- Nhấp vào ranh giới một tỉnh/thành (hoặc chọn từ danh sách) sẽ tải và vẽ ranh
  giới các phường/xã của tỉnh đó, đồng thời tự động phóng vừa khung hình.
- Tìm kiếm theo tên phường/xã, không phân biệt dấu tiếng Việt (gõ "ba dinh"
  vẫn tìm ra "Ba Đình").
- Ô "Đi đến phường/xã" có thể gõ để lọc nhanh trong danh sách phường/xã của
  tỉnh/thành đang chọn.
- Hai nút tải toàn bộ dữ liệu ở định dạng JSON hoặc CSV.
- Hoàng Sa và Trường Sa — hai đặc khu do Việt Nam quản lý (thuộc Đà Nẵng và
  Khánh Hoà) — luôn được hiển thị nhãn tên và đánh dấu riêng biệt trên bản đồ,
  không phụ thuộc vào mức thu phóng.

Chạy `npm run serve`, hoặc dùng bất kỳ máy chủ tệp tĩnh nào trỏ vào `web/`.
