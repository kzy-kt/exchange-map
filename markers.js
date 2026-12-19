/*
ブラウザで全部処理してるからコード丸ごとコピペできるけど、
パクったりしたら、おこおこぷんぷんまるだよ！！！
*/

"use strict";

// 1-地図に重ねる文字と図形
const symbols = document.getElementById("symbols");
const stamps = {
    ctx: symbols.getContext("2d"),
    rows: [],
    labels: new Map(),
    over: ""
};

function _set_font(size, weight = 600) {
    stamps.ctx.font = weight + " " + size + "px 'Inter','Helvetica Neue',Arial,system-ui,sans-serif";
}

function text_size(label, size, weight = 600) {
    _set_font(size, weight);
    return Math.ceil(stamps.ctx.measureText(label).width);
}

function _type_at(label, x, y, size, color, weight = 600, align = "center") {
    const ctx = stamps.ctx;
    _set_font(size, weight);
    ctx.textBaseline = "middle";
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(label, x, y + 0.55);
}

function _stroke_line(x1, y1, x2, y2, color, width = 1) {
    const ctx = stamps.ctx;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
}

function _fill_shape(ctx, color, stroke, width) {
    ctx.fillStyle = color;
    ctx.fill();
    if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.stroke();
    }
}

function _rect(x, y, w, h, r, color, stroke = null, width = 1) {
    const ctx = stamps.ctx;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, Math.min(w / 2, h / 2, r));
    _fill_shape(ctx, color, stroke, width);
}

function ring(x, y, w, h, color, stroke = null, width = 1) {
    const ctx = stamps.ctx;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, 0, 0, 2 * Math.PI);
    _fill_shape(ctx, color, stroke, width);
}


// 2-実効為替の棒
function _bar_radius(m, active) {
    return m.radius * (active ? 1.16 : 1);
}

function _column_layers(data, active) {
    const id = active ? "focus" : "bars";
    const radius = _bar_radius(data[0], active);
    const props = {
        radius, radiusUnits: "pixels", diskResolution: 4, flatShading: true, pickable: false
    };
    const surface = {
        ...props, flatShading: false,
        material: {ambient: 1.53, diffuse: 0, specularColor: [0, 0, 0]}
    };

    const body = new deck.ColumnLayer({
        ...props, id, data,
        getPosition: m => m.pos,
        getElevation: m => m.height,
        getFillColor: active ? [31, 143, 145] : [50, 104, 136],
        material: {ambient: 1, diffuse: 0.63, specularColor: [0, 0, 0]}
    });
    const cap = new deck.ColumnLayer({
        ...surface, id: id + "-cap", data,
        getPosition: m => [...m.pos, m.height],
        getElevation: 350,
        getFillColor: active ? [143, 227, 218] : [125, 191, 211]
    });

    // 100を超えた棒には基準年平均の位置に目盛りを入れる
    const line = new deck.ColumnLayer({
        ...surface, id: id + "-ref", radius: radius + 1.1,
        data: data.filter(m => m.row.index > 100),
        getPosition: m => [...m.pos, m.unit * 0.99],
        getElevation: m => Math.min(m.unit * 0.02, m.height - m.unit * 0.99),
        getFillColor: [234, 251, 253]
    });
    // 100未満は基準年平均の高さに半透明の天面を置く
    const gap = new deck.ColumnLayer({
        ...props, id: id + "-gap", extruded: false,
        data: data.filter(m => m.row.index < 100),
        getPosition: m => [...m.pos, m.unit],
        getFillColor: [238, 253, 255, 168],
        parameters: {depthWriteEnabled: false}
    });
    return [body, cap, line, gap];
}

function _update_columns() {
    const layers = [deck_instance.props.layers[0]];
    const normal = [];
    const active = [];

    for (const item of stamps.rows) {
        if (item.pair || item.tiny) continue;
        if (item.selected || item.code === state.hover) active.push(item);
        else normal.push(item);
    }
    if (normal.length) layers.push(..._column_layers(normal, false));
    if (active.length) layers.push(..._column_layers(active, true));
    deck_instance.setProps({layers});
    stamps.over = state.hover;
}

function _paint_edges(m, active) {
    const ctx = stamps.ctx;
    const view = deck_instance.getViewports()[0];
    const [x, y] = view.project([...m.pos, m.height]);
    const length = Math.hypot(m.tx - x, m.ty - y);
    if (length < 1) return;

    // 棒の半径を経度と緯度に直し、向かい合う角を地図に合わせて投影する
    const [lon, lat] = m.pos;
    const dy = _bar_radius(m, active) * view.getDistanceScales().degreesPerUnit[1] / view.scale;
    const dx = dy / Math.cos(lat * RAD);
    const color = active ? "#137f82" : "#346981";
    const step = length / Math.max(1, Math.round(length / 3));
    ctx.save();
    ctx.globalAlpha = 0.5;    // 四隅の点線の濃さ
    ctx.setLineDash([0, step]);
    ctx.lineDashOffset = step / 2;
    for (const [u, v] of [[dx, 0], [0, dy]]) {
        const a = view.project([lon + u, lat + v]);
        const b = view.project([lon - u, lat - v]);
        const w = (a[0] - b[0]) / 2;
        const h = (a[1] - b[1]) / 2;
        _stroke_line(x + w, y + h, m.tx + w, m.ty + h, color, 1.25);
        _stroke_line(x - w, y - h, m.tx - w, m.ty - h, color, 1.25);
    }
    ctx.restore();
}


// 3-通貨の点と引き出し線
function _paint_dot(m, hover) {
    const {x, y, badge, origin} = m;
    if (inside(badge, x, y)) return;
    if (badge) _stroke_line(x, y, badge.x, badge.y, "#34556a87", 1);
    if (origin) _stroke_line(origin[0], origin[1], x, y, "#34556a58", 0.95);
    const open = m.selected || hover;
    let size = m.tiny ? 2.9 : 3.65;
    if (open) size = 5.5;
    ring(x, y, size, size, open ? "#087d81" : "#23475e", "#fffffff2", 1.5);
}


// 4-ラベル
function _label_box(a, base, bright) {
    const ctx = stamps.ctx;
    const radius = a.kind === "rich" || a.kind === "plate" ? 12 : 8;
    let bg = a.kind === "code" ? "#ffffffdf" : "#fffffff5";
    let border = base ? "#ffffffbb" : "#365f761a";

    if (bright) {
        bg = "#ffffff";
        border = "#277d83";
        ctx.translate(a.x, a.y);
        ctx.scale(1.035, 1.035);
        ctx.translate(-a.x, -a.y);
    }
    if (base) bg = "#1b3b52";
    ctx.shadowColor = bright ? "#16384c34" : "#16384c16";
    ctx.shadowOffsetY = bright ? 3 : 1.5;
    ctx.shadowBlur = bright ? 10 : 5;
    _rect(a.left, a.top, a.w, a.h, radius, bg);
    ctx.shadowColor = "transparent";
    _rect(a.left, a.top, a.w, a.h, radius, "transparent", border, bright ? 1.6 : 0.85);
}

function _paint_badge(m, hover) {
    const a = m.badge;
    if (!a) return;
    const ctx = stamps.ctx;
    const {x, y, w, kind, value, extra} = a;
    const {code, base} = m;
    const left = a.left + 10;
    const right = a.right - 10;
    const main = base ? "#ffffff" : "#18364b";
    const sub = base ? "#bee2e2" : "#506f7f";

    ctx.save();
    _label_box(a, base, m.selected || hover);
    if (kind === "plate") {
        _type_at(code, x, y - 11, 12 + extra, sub, 650);
        _type_at(value, x, y + 9, 18 + extra, main, 650);
    } else if (kind === "rich") {
        _type_at(code, left, y - 10, 12 + extra, sub, 650, "left");
        _type_at(value, right, y - 10, 16 + extra, main, 650, "right");
        draw_curve(m.row, left + 1, y + 4, w - 22, 13, "#3f7185");
    } else if (kind === "pair" || kind === "short") {
        const size = kind === "pair" ? 12 + extra : 11 + extra;
        _type_at(code, left, y, size, sub, 650, "left");
        _type_at(value, right, y, size + 2, main, 650, "right");
    } else {
        _type_at(code, x, y, 11 + extra, main, 650);
    }
    ctx.restore();
}


// 5-描画
function paint_stamps(replan = true) {
    const ctx = stamps.ctx;
    const d = Math.min(2, Math.max(1, devicePixelRatio));
    const w = innerWidth;
    const h = innerHeight;
    if (symbols.width !== Math.round(w * d) || symbols.height !== Math.round(h * d)) {
        symbols.width = Math.round(w * d);
        symbols.height = Math.round(h * d);
    }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (replan) layout_stamps();
    if (replan || stamps.over !== state.hover) _update_columns();
    const order = stamps.rows.slice().reverse();
    for (const m of order) {
        if (m.pair || m.tiny) _paint_dot(m, m.code === state.hover);
        else if (m.row.index < 100) _paint_edges(m, m.selected || m.code === state.hover);
    }
    const avoid = ui.info.hidden ? null : ui.info.getBoundingClientRect();
    for (const m of order) {
        const overlaps = avoid && m.badge && joins(avoid, m.badge, 4);
        m.skip = !!overlaps;
        if (!m.skip) {
            _paint_badge(m, m.code === state.hover);
        } else if (!inside(avoid, m.x, m.y) && m.pair) {
            ring(m.x, m.y, 4, 4, "#1b435a", "white", 1.5);
        }
    }
}


// 6-通貨の判定
function area_at(x, y) {
    const r = 13;    // 棒と点の周りに設ける余白（px）
    const card = stamps.rows.find(m => !m.skip && inside(m.badge, x, y, 1));
    if (card) return card.row;
    let best = Infinity;
    let item;
    for (const m of stamps.rows) {
        if (!inside(m.body, x, y, r)) continue;
        const dx = m.tiny ? 0 : m.tx - m.x;
        const dy = m.tiny ? 0 : m.ty - m.y;
        // tを0から1に収めて棒の線分までの距離を求める
        const dot = (x - m.x) * dx + (y - m.y) * dy;
        const t = Math.max(0, Math.min(1, dot / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(x - m.x - t * dx, y - m.y - t * dy);
        if (d > r + (m.tiny ? 4 : m.radius || 5)) continue;
        if (d < best) {
            best = d;
            item = m.row;
        }
    }
    return item;
}

function hover(row) {
    const code = row?.currency || "";
    if (code === state.hover) return;
    state.hover = code;
    get("map").style.cursor = code ? "pointer" : "grab";
    paint_stamps(false);
}
