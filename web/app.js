(() => {
  const LABEL_ZOOM_THRESHOLD = 12;
  const VIETNAM_CENTER = [16.0, 106.0];
  const VIETNAM_INITIAL_ZOOM = 6;

  const map = L.map('map', { preferCanvas: true }).setView(VIETNAM_CENTER, VIETNAM_INITIAL_ZOOM);

  // CartoDB Positron instead of standard OSM raster tiles: the standard OSM
  // style renders an administrative boundary for China's "Sansha" prefecture
  // claim directly over Hoàng Sa (Paracel), which would visually contradict
  // this site's assertion of Vietnamese sovereignty. Positron's basemap omits
  // that boundary in this area entirely, and its minimal styling also suits
  // a data-dense overlay like this one better than OSM's default labels.
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxZoom: 19,
  }).addTo(map);

  const canvasRenderer = L.canvas({ padding: 0.5 });

  // Hoàng Sa (Paracel) and Trường Sa (Spratly) island wards, administered by
  // Vietnam as special zones under Đà Nẵng and Khánh Hoà respectively. They
  // sit far out in the East Sea, isolated from every other marker, so they
  // get a distinct always-visible style/label instead of the zoom-gated
  // treatment used for the other 3,319 wards.
  const SOVEREIGNTY_WARD_CODES = new Set(['20333', '22736']);

  const state = {
    centerMarkers: [], // { marker, feature }
    centersByCode: new Map(),
    wardsByProvince: new Map(), // provinceCode -> [{ code, name, fullName }]
    provinceLayer: null,
    wardLayerCache: new Map(), // provinceCode -> L.geoJSON layer
    activeWardLayer: null,
    currentProvinceFilter: '',
    highlightedMarker: null,
  };

  function normalize(str) {
    return (str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')
      .trim();
  }

  function wardTooltipLabel(props) {
    return props.name;
  }

  function updateLabelVisibility() {
    const zoom = map.getZoom();
    const bounds = map.getBounds();
    const showByZoom = zoom >= LABEL_ZOOM_THRESHOLD;
    const filterActive = !!state.currentProvinceFilter;

    for (const { marker, feature } of state.centerMarkers) {
      const tooltip = marker.getTooltip();
      if (!tooltip) continue;
      const inFilteredProvince = filterActive && feature.properties.provinceCode === state.currentProvinceFilter;
      const alwaysShow = SOVEREIGNTY_WARD_CODES.has(feature.properties.wardCode);
      const shouldShow = alwaysShow || inFilteredProvince || (showByZoom && bounds.contains(marker.getLatLng()));
      tooltip.setOpacity(shouldShow ? 0.95 : 0);
      // The label is interactive (clickable) but must not swallow map clicks
      // while invisible, so its hit area only exists while actually shown.
      const el = tooltip.getElement();
      if (el) el.style.pointerEvents = shouldShow ? 'auto' : 'none';
    }
  }

  function renderInfoBox(props) {
    const box = document.getElementById('info-box');
    box.classList.remove('hidden');
    const [lng, lat] = [props.__lng, props.__lat];
    box.innerHTML = `
      <h3>${props.fullName || props.name}</h3>
      <div class="visual-center-callout">
        <span class="visual-center-dot"></span>
        <div>
          <div class="visual-center-label">Tâm trực quan</div>
          <div class="visual-center-coords">${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
        </div>
      </div>
      <dl>
        <dt>Tỉnh/Thành phố</dt><dd>${props.provinceName}</dd>
        <dt>Tên tiếng Anh</dt><dd>${props.nameEn || '-'}</dd>
        <dt>Diện tích</dt><dd>${props.areaKm2 != null ? props.areaKm2 + ' km&sup2;' : '-'}</dd>
        <dt>Mã phường/xã</dt><dd>${props.wardCode}</dd>
      </dl>
    `;
  }

  function highlightMarker(marker) {
    if (state.highlightedMarker && state.highlightedMarker !== marker) {
      state.highlightedMarker.setStyle(state.highlightedMarker._baseStyle);
    }
    marker.setStyle({ radius: marker._baseStyle.radius + 3, weight: marker._baseStyle.weight + 1, fillOpacity: 1 });
    state.highlightedMarker = marker;
  }

  function focusWard(feature, marker) {
    const [lng, lat] = feature.geometry.coordinates;
    map.flyTo([lat, lng], 14, { duration: 0.8 });
    highlightMarker(marker);
    renderInfoBox({ ...feature.properties, __lng: lng, __lat: lat });
    marker.getTooltip() && marker.getTooltip().setOpacity(0.95);
  }

  // Focuses a ward, first switching the province filter (and its green
  // boundary layer) to that ward's province if it isn't already active. This
  // is the entry point for every user-initiated ward selection: clicking a
  // center dot, its name label, a ward boundary polygon, or a search result.
  async function selectWard(feature, marker) {
    const provinceCode = feature.properties.provinceCode;
    if (state.currentProvinceFilter !== provinceCode) {
      document.getElementById('province-select').value = provinceCode;
      await setProvinceFilter(provinceCode, { fitBounds: false });
    }
    focusWard(feature, marker);
  }

  async function loadProvinceWards(provinceCode) {
    if (state.wardLayerCache.has(provinceCode)) {
      return state.wardLayerCache.get(provinceCode);
    }
    const res = await fetch(`data/wards/${provinceCode}.geojson`);
    const geojson = await res.json();
    const layer = L.geoJSON(geojson, {
      renderer: canvasRenderer,
      style: {
        color: '#31a354',
        weight: 1.5,
        fillColor: '#a1d99b',
        fillOpacity: 0.08,
      },
      onEachFeature: (feature, lyr) => {
        lyr.bindTooltip(feature.properties.name, { sticky: true, className: 'ward-label', opacity: 0.9, direction: 'top' });
        lyr.on('click', () => {
          const entry = state.centersByCode.get(feature.properties.wardCode);
          if (entry) selectWard(entry.feature, entry.marker);
        });
      },
    });
    state.wardLayerCache.set(provinceCode, layer);
    return layer;
  }

  async function setProvinceFilter(provinceCode, { fitBounds = true } = {}) {
    state.currentProvinceFilter = provinceCode;
    resetWardSearch(provinceCode);

    if (state.activeWardLayer) {
      map.removeLayer(state.activeWardLayer);
      state.activeWardLayer = null;
    }

    if (!provinceCode) {
      updateLabelVisibility();
      return;
    }

    const layer = await loadProvinceWards(provinceCode);
    layer.addTo(map);
    state.activeWardLayer = layer;
    if (fitBounds) {
      map.fitBounds(layer.getBounds(), { padding: [20, 20] });
    }
    updateLabelVisibility();
  }

  function matchWards(query, candidates, limit = 30) {
    const normalizedQuery = normalize(query);
    const matches = [];
    for (const { marker, feature } of candidates) {
      const props = feature.properties;
      if (normalize(props.name).includes(normalizedQuery) || normalize(props.nameEn).includes(normalizedQuery)) {
        matches.push({ marker, feature });
        if (matches.length >= limit) break;
      }
    }
    return matches;
  }

  function renderResultsList(resultsEl, matches, inputEl) {
    resultsEl.innerHTML = '';
    for (const { marker, feature } of matches) {
      const item = document.createElement('div');
      item.className = 'result-item';
      item.innerHTML = `${feature.properties.fullName || feature.properties.name}<div class="result-province">${feature.properties.provinceName}</div>`;
      item.addEventListener('click', () => {
        selectWard(feature, marker);
        resultsEl.innerHTML = '';
        inputEl.value = feature.properties.name;
      });
      resultsEl.appendChild(item);
    }
  }

  function renderSearchResults(query) {
    const resultsEl = document.getElementById('search-results');
    if (!query) {
      resultsEl.innerHTML = '';
      return;
    }
    renderResultsList(resultsEl, matchWards(query, state.centerMarkers), document.getElementById('search-input'));
  }

  function renderWardSearchResults(query) {
    const resultsEl = document.getElementById('ward-search-results');
    if (!state.currentProvinceFilter) {
      resultsEl.innerHTML = '';
      return;
    }
    // Empty query matches every ward (up to the limit), so focusing the empty
    // input still shows the full, browsable list for the selected province
    // instead of requiring the user to type something first.
    const candidates = (state.wardsByProvince.get(state.currentProvinceFilter) || [])
      .map((ward) => state.centersByCode.get(ward.code))
      .filter(Boolean);
    renderResultsList(resultsEl, matchWards(query, candidates, 300), document.getElementById('ward-search-input'));
  }

  function populateProvinceSelect(provincesGeojson) {
    const select = document.getElementById('province-select');
    const sorted = [...provincesGeojson.features].sort((a, b) =>
      a.properties.name.localeCompare(b.properties.name, 'vi')
    );
    for (const feature of sorted) {
      const option = document.createElement('option');
      option.value = feature.properties.code;
      option.textContent = feature.properties.fullName || feature.properties.name;
      select.appendChild(option);
    }
    select.addEventListener('change', () => setProvinceFilter(select.value));
  }

  function renderProvinceOutlines(provincesGeojson) {
    state.provinceLayer = L.geoJSON(provincesGeojson, {
      renderer: canvasRenderer,
      style: {
        color: '#3182bd',
        weight: 1.2,
        fill: false,
      },
      onEachFeature: (feature, layer) => {
        layer.on('click', () => {
          document.getElementById('province-select').value = feature.properties.code;
          setProvinceFilter(feature.properties.code);
        });
      },
    }).addTo(map);
  }

  function renderCenterMarkers(centersGeojson) {
    for (const feature of centersGeojson.features) {
      const [lng, lat] = feature.geometry.coordinates;
      const isSovereignty = SOVEREIGNTY_WARD_CODES.has(feature.properties.wardCode);
      const baseStyle = isSovereignty
        ? { radius: 6, weight: 2, color: '#a50026', fillColor: '#ffcd00', fillOpacity: 1 }
        : { radius: 3, weight: 1, color: '#9e3d00', fillColor: '#e6550d', fillOpacity: 0.85 };

      const marker = L.circleMarker([lat, lng], { renderer: canvasRenderer, ...baseStyle }).addTo(map);
      marker._baseStyle = baseStyle;

      marker.bindTooltip(wardTooltipLabel(feature.properties), {
        permanent: true,
        direction: 'top',
        offset: [0, -4],
        className: isSovereignty ? 'ward-label sovereignty-label' : 'ward-label',
        opacity: 0,
        interactive: true,
      });
      // Interactive tooltips fire their own events rather than the marker's,
      // so clicking the name label needs its own listener to the same handler.
      marker.getTooltip().on('click', () => selectWard(feature, marker));

      marker.on('click', () => selectWard(feature, marker));

      state.centerMarkers.push({ marker, feature });
      state.centersByCode.set(feature.properties.wardCode, { marker, feature });

      const provinceCode = feature.properties.provinceCode;
      if (!state.wardsByProvince.has(provinceCode)) {
        state.wardsByProvince.set(provinceCode, []);
      }
      state.wardsByProvince.get(provinceCode).push({
        code: feature.properties.wardCode,
        name: feature.properties.name,
        fullName: feature.properties.fullName,
      });
    }

    for (const wards of state.wardsByProvince.values()) {
      wards.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    }
  }

  function resetWardSearch(provinceCode) {
    const input = document.getElementById('ward-search-input');
    const resultsEl = document.getElementById('ward-search-results');
    input.value = '';
    resultsEl.innerHTML = '';
    input.disabled = !provinceCode;
    input.placeholder = provinceCode ? 'VD: Ba Đình' : 'Chọn tỉnh/thành trước';
  }

  async function init() {
    const [centersGeojson, provincesGeojson] = await Promise.all([
      fetch('data/centers.geojson').then((r) => r.json()),
      fetch('data/provinces.geojson').then((r) => r.json()),
    ]);

    renderProvinceOutlines(provincesGeojson);
    renderCenterMarkers(centersGeojson);
    populateProvinceSelect(provincesGeojson);
    updateLabelVisibility();

    map.on('moveend zoomend', updateLabelVisibility);

    const searchInput = document.getElementById('search-input');
    searchInput.addEventListener('input', (e) => renderSearchResults(e.target.value));

    const wardSearchInput = document.getElementById('ward-search-input');
    wardSearchInput.addEventListener('input', (e) => renderWardSearchResults(e.target.value));
    wardSearchInput.addEventListener('focus', (e) => renderWardSearchResults(e.target.value));

    document.getElementById('loading-overlay').classList.add('hidden');
  }

  init().catch((err) => {
    console.error(err);
    const overlay = document.getElementById('loading-overlay');
    overlay.classList.add('error');
    overlay.querySelector('p').textContent = 'Không thể tải dữ liệu bản đồ. Vui lòng kiểm tra console để biết chi tiết.';
  });
})();
