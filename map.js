/*
ブラウザで全部処理してるからコード丸ごとコピペできるけど、
パクったりしたら、おこおこぷんぷんまるだよ！！！
*/

"use strict";

// Natural Earthの海岸線、国境、主な湖（1億1000万分の1）
const WORLD = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json";
const LAKES = "https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/ne_110m_lakes.geojson";
const OCEAN = "#afc7d7";
const LAND = "#e3e4de";

// NOAA ETOPO1（Marine Institute）。緯度、経度ともに2.5度間隔
const ELEVATION = "https://erddap.marine.ie/erddap/griddap/etopo180.nc?altitude%5B75:150:10725%5D%5B75:150:21525%5D";
const COLS = 128;
const ROWS = 64;
const RELIEF = 14;    // 山の陰影の強さ

const LON = innerWidth < 670 ? 127.7 : 130.5;
const LAT = 35;
const PITCH = 36;      // 真上から見たときが0度
const WIDE = 2.5;      // 一番引いたときの表示範囲
const REF_LAT = 39;
const NORTH = 85;
const SOUTH = -65;

const RAD = Math.PI / 180;
let deck_instance;


// 1-海岸線と国境
async function get_map_data(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("地図データを取得できませんでした。");
    return response.json();
}

function _draw_line(ctx, points) {
    // 経度180度をまたぐ島は隣り合う点の経度差でつなぐ
    let x = points[0][0];
    if (x === -180 && points[1][0] > 0) x = 180;
    const start = x;
    ctx.moveTo(x, points[0][1]);
    for (let i = 1; i < points.length; i++) {
        x += wrap(points[i][0] - x);
        ctx.lineTo(x, points[i][1]);
    }

    // 南極大陸は南極点まで塗る
    if (Math.abs(x - start) > 180) {
        ctx.lineTo(x, -90);
        ctx.lineTo(start, -90);
    }
}

function _fill_area(ctx, rings) {
    ctx.beginPath();
    for (const line of rings) _draw_line(ctx, line);
    ctx.fill("evenodd");
}


// 2-標高（メートル）
async function _load_elevation() {
    const response = await fetch(ELEVATION, {signal: AbortSignal.timeout?.(30000)});
    if (!response.ok) throw new Error("標高データを取得できませんでした。");
    const data = new DataView(await response.arrayBuffer());

    // このNetCDFは緯度・経度の後に符号付き16ビットの標高が並ぶ
    const w = 144;
    const h = 72;
    const start = data.byteLength - w * h * 2;
    const header = start - (w + h) * 8;
    if (header < 64 || data.getUint32(0) !== 0x43444601 ||
        data.getUint32(28) !== h || data.getUint32(48) !== w ||
        data.getUint32(header - 4) !== start || data.getUint32(header - 8) !== w * h * 2) {
        throw new Error("標高データの形式が正しくありません。");
    }

    function height(i) {
        const z = data.getInt16(start + i * 2);
        return z > 0 && z !== 32767 ? z : 0;
    }

    // 南北を反転して隣り合う4点から標高を補間する
    const values = new Int16Array(COLS * ROWS);
    for (let y = 0; y < ROWS; y++) {
        const v = (ROWS - y - 0.5) * h / ROWS - 0.5;
        const row = Math.floor(v) * w;
        const dy = v - Math.floor(v);
        for (let x = 0; x < COLS; x++) {
            const u = (x + 0.5) * w / COLS - 0.5;
            const i = row + Math.floor(u);
            const dx = u - Math.floor(u);
            const a = height(i) * (1 - dx) + height(i + 1) * dx;
            const b = height(i + w) * (1 - dx) + height(i + w + 1) * dx;
            values[y * COLS + x] = Math.round(a * (1 - dy) + b * dy);
        }
    }
    if (!values.some(z => z > 0)) throw new Error("陸地の標高がありません。");
    return values;
}


// 3-山の陰影
function _land_color(ctx, z) {
    const tile = document.createElement("canvas");
    tile.width = COLS;
    tile.height = ROWS;
    const pen = tile.getContext("2d");
    if (!pen) throw new Error("標高の描画領域を確保できませんでした。");
    pen.fillStyle = LAND;
    pen.fillRect(0, 0, COLS, ROWS);
    const pixels = pen.getImageData(0, 0, COLS, ROWS);

    // 北西側を明るく、南東側を暗くする。平地は元の色を残す
    for (let y = 1; y < ROWS - 1; y++) {
        const width = Math.max(0.4, Math.sin((y + 0.5) * Math.PI / ROWS));
        for (let x = 0; x < COLS; x++) {
            const i = y * COLS + x;
            if (!z[i]) continue;
            const east = z[x === COLS - 1 ? i + 1 - COLS : i + 1];
            const west = z[x === 0 ? i - 1 + COLS : i - 1];
            const slope = (east - west) / width + z[i + COLS] - z[i - COLS];
            // 色の丸めで暗くなる分だけ明るい側を強める
            const strength = RELIEF * (slope > 0 ? 1.1 : 0.9);
            const light = Math.ceil(strength * Math.tanh(slope / 780));
            for (let k = 0; k < 3; k++) pixels.data[4 * i + k] += light;
        }
    }
    pen.putImageData(pixels, 0, 0);
    const land = ctx.createPattern(tile, "repeat");
    if (!land) throw new Error("地形の陰影を作成できませんでした。");
    land.setTransform(new DOMMatrix([360 / COLS, 0, 0, -180 / ROWS, -180, 90]));
    return land;
}


// 4-地表の描画
function _make_ground(world, lakes, elevation) {
    const w = 4096;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = w / 2;
    const ctx = canvas.getContext("2d", {alpha: false});
    ctx.fillStyle = OCEAN;
    ctx.fillRect(0, 0, w, w / 2);

    // 左上を西経180度、北緯90度に合わせる
    ctx.setTransform(w / 360, 0, 0, -w / 360, w / 2, w / 4);
    const land = topojson.feature(world, world.objects.land);
    ctx.fillStyle = _land_color(ctx, elevation);
    for (const area of land.features[0].geometry.coordinates) _fill_area(ctx, area);

    ctx.fillStyle = OCEAN;
    for (const lake of lakes.features) _fill_area(ctx, lake.geometry.coordinates);

    // 海岸線は縁取らず、国境線だけを引く
    const borders = topojson.mesh(world, world.objects.countries, (a, b) => a !== b);
    ctx.lineWidth = 0.5 * 360 / w;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(85, 114, 136, 0.42)";
    ctx.beginPath();
    for (const line of borders.coordinates) _draw_line(ctx, line);
    ctx.stroke();
    return canvas;
}

async function load_ground(progress) {
    // 地表は初回だけ描く
    const [world, lakes, elevation] = await Promise.all([
        get_map_data(WORLD),
        get_map_data(LAKES),
        _load_elevation()
    ]);
    progress(0.5);
    const canvas = _make_ground(world, lakes, elevation);
    const image = await createImageBitmap(canvas);
    canvas.width = canvas.height = 1;
    progress(1);
    return image;
}


// 5-地図の初期化
async function make_map(image) {
    const ground = new deck.BitmapLayer({
        id: "ground",
        image,
        bounds: [-180, -90, 180, 90],
        _imageCoordinateSystem: "lnglat",
        pickable: false
    });
    const view = new deck._GlobeView({
        resolution: 1, altitude: 4, orthographic: true, controller: false
    });
    const light = new deck.LightingEffect({
        ambient: new deck.AmbientLight({intensity: 0.64}),
        lamp: new deck.DirectionalLight({intensity: 1.14, direction: [0.76, 0.95, 0.15]})
    });

    await new Promise((resolve, reject) => {
        deck_instance = new deck.Deck({
            canvas: document.getElementById("map"),
            views: [view],
            deviceProps: {webgl: {antialias: true}},
            initialViewState: {longitude: LON, latitude: LAT, pitch: PITCH, zoom: 4},
            effects: [light],
            layers: [ground],
            onError: reject,
            onAfterRender() {
                if (ground.isLoaded && ground.state.mesh) resolve();
            }
        });
    });

    // 経度が180度を越えたら画像の反対側に続ける
    ground.props.image.setSampler({
        addressModeU: "repeat", magFilter: "linear", minFilter: "linear", mipmapFilter: "linear"
    });
    deck_instance.setProps({onAfterRender: () => {}, onError: console.error});
}


// 6-緯度と経度
function wrap(x) {
    return x - 360 * Math.floor((x + 180) / 360);
}

function project(y) {
    const d = Math.max(0, Math.abs(y) - 40);
    return y + Math.sign(y) * state.curve * d ** 2;
}

function unproject(y) {
    const d = Math.abs(y) - 40;
    if (d <= 0) return y;
    const a = Math.sqrt(1 + 4 * state.curve * d);
    return Math.sign(y) * (40 + 2 * d / (1 + a));
}

function _map_width(lat) {
    // 高緯度で同じ大陸が重ならないようにする
    return Math.min(state.width, 4.6 * Math.cos(lat * RAD));
}


// 7-表示範囲
function set_view(scale) {
    const w = innerWidth;
    const h = innerHeight;
    const normal = Math.max(1.08 * w, 0.74 * h + 0.18 * w);

    // 四隅まで地表が映り、縦長の画面でも棒が見える半径にする
    const r = Math.max(normal, 1.25 * h);
    const k = WIDE / scale * r / normal;
    const y = (Math.sqrt(r * r - w * w / 4) - h / 2) / r;
    const pitch = Math.min(PITCH, Math.asin(y - 0.02) / RAD);
    const lat = Math.min(REF_LAT, pitch + 4);
    const zoom = Math.log2(r * Math.PI * Math.cos(lat * RAD) / 256);
    deck_instance.setProps({
        viewState: {longitude: 0, latitude: lat, pitch, bearing: 0, zoom},
        useDevicePixels: Math.min(2, window.devicePixelRatio)
    });

    const screen = deck_instance.getViewports()[0];
    const north = (screen.unproject([w / 2, 0])[1] - lat) * k;
    const south = (lat - screen.unproject([0, h])[1]) * k;
    state.k = k;
    state.lat = lat;
    state.width = k * Math.cos(lat * RAD) / Math.cos(REF_LAT * RAD);
    state.dx = state.width / (r * RAD * Math.cos(lat * RAD));
    state.dy = k / (r * RAD * Math.cos(pitch * RAD));

    // 縦長の画面でも極を越えないようにする
    const margin = 80 / (1 + k);
    state.curve = Math.max(0, north + margin - NORTH) / (NORTH - 40) ** 2;
    state.north = north;
    // 北側だけ中心から上端までの2割分余裕を持たせる
    state.upper = Math.min(project(66), project(NORTH) - north * 0.8);
    state.lower = Math.max(project(-55), project(SOUTH) + south);
}


// 8-地図と通貨の位置
function _set_ground(ground) {
    const mesh = ground.state.mesh;
    const dx = [];
    const dy = [];

    // 北に寄せたときは北緯67度より先だけを伸ばす
    const arctic = project(67);
    const span = project(NORTH) - arctic;
    const ratio = span / Math.max(span, state.cy + state.north - arctic);
    for (let lat = -90; lat <= 90; lat++) {
        let p = state.cy + (lat - state.lat) * state.k;
        if (p > arctic) p = arctic + (p - arctic) * ratio;
        const y = unproject(p);
        dx.push(_map_width(lat) / 360);
        dy.push((90 - y) / 180);
    }

    const x = (state.x + 180) / 360;
    for (let i = 0, j = 0; i < mesh.positions.length; i += 3, j += 2) {
        const n = Math.round(mesh.positions[i + 1]) + 90;
        mesh.texCoords[j] = x + mesh.positions[i] * dx[n];
        mesh.texCoords[j + 1] = dy[n];
    }
    ground.getAttributeManager().invalidate("texCoords");
    ground.setNeedsUpdate();
}

function position(row) {
    const [x, y] = row.position;
    const lat = state.lat + (project(y) - state.cy) / state.k;
    if (lat > 80 || lat < -80) return [0, -90];
    return [wrap(x - state.x) / _map_width(lat), lat];
}

function draw(move_ground = true) {
    const ground = deck_instance.props.layers[0];
    state.cy = Math.max(state.lower, Math.min(state.upper, project(state.y) + state.shift));
    // 年月だけ変えたときは地表の座標を計算し直さない
    if (move_ground) _set_ground(ground);
    paint_stamps();
}


// 9-地図の移動
function _move_map(dx, dy) {
    if (state.chosen) {
        state.y = unproject(state.cy);
        select(null);
    }
    close_ranking();
    hover(null);
    state.x = wrap(state.x - dx * state.dx);
    if (dy) {
        const y = state.cy + dy * state.dy;
        state.y = unproject(Math.max(state.lower, Math.min(state.upper, y)));
    }
    draw();
}

function set_drag(canvas) {
    const points = new Map();
    let start, tap, span, scale, frame = null;

    function distance() {
        const [a, b] = points.values();
        return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    }

    function begin() {
        canvas.style.cursor = "grab";
        if (points.size === 1) start = points.values().next().value;
        if (points.size === 2) {
            span = distance();
            scale = Number(ui.slider.value);
        }
    }

    function pinch() {
        const d = distance();
        if (!span) {
            span = d;
            return;
        }

        // 倍率の上下限と刻みは右下のスライダーに合わせる
        const before = ui.slider.value;
        ui.slider.value = scale * d / span;
        if (frame !== null || ui.slider.value === before) return;

        // 指ごとに届く移動をまとめて、1フレームに1回だけ描画する
        frame = requestAnimationFrame(() => {
            frame = null;
            if (ui.slider.value !== before) resize();
        });
    }

    canvas.onpointerleave = () => hover(null);

    canvas.onpointerdown = event => {
        if (event.button !== 0) return;

        // マウスと指を同時に使っても、2本指として数えない
        if (points.size && event.pointerType !== points.values().next().value.pointerType) return;

        canvas.setPointerCapture(event.pointerId);
        points.set(event.pointerId, event);
        tap = points.size === 1;
        begin();
    };

    canvas.onpointermove = event => {
        const prev = points.get(event.pointerId);
        const x = event.clientX;
        const y = event.clientY;

        if (!prev) {
            if (!points.size && !event.buttons) hover(area_at(x, y));
            return;
        }

        points.set(event.pointerId, event);

        // 2本指は拡大縮小のみ
        if (points.size === 2) return pinch();
        if (points.size !== 1) return;

        // クリックしたときの小さなずれは移動に含めない
        const dx = x - (start || prev).clientX;
        const dy = y - (start || prev).clientY;
        if (start && Math.hypot(dx, dy) < 5) return;

        start = null;
        tap = false;
        _move_map(dx, dy);
        canvas.style.cursor = "grabbing";
    };

    function end(event) {
        if (!points.delete(event.pointerId)) return;
        if (event.type !== "pointerup") tap = false;
        begin();
    }

    canvas.onpointerup = end;
    canvas.onpointercancel = end;
    canvas.onlostpointercapture = end;

    // ピンチやドラッグの後に通貨の詳細を開かない
    canvas.onclick = event => {
        if (!tap || points.size || event.button !== 0) return;
        tap = false;
        select(area_at(event.clientX, event.clientY));
    };
}