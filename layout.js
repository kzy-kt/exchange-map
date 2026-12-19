/*
ブラウザで全部処理してるからコード丸ごとコピペできるけど、
パクったりしたら、おこおこぷんぷんまるだよ！！！
*/

"use strict";

const HEIGHT_SCALE = 0.5;    // 棒の高さの倍率
const HEIGHT_LIMIT = 500;    // 棒の高さに使う指数の上限
const TOP_CONTROLS = [
    "brand", "options", "note", "measure", "jump_box", "guidekey", "restore", "locate"
];
const BOTTOM_CONTROLS = ["panel", "language", "open_ranking"];


// 1-表示範囲と重なり
function box(x, y, w, h) {
    return {x, y, w, h, left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2};
}

function joins(a, b, p = 0) {
    return a.right + p > b.left && a.left - p < b.right &&
        a.top - p < b.bottom && a.bottom + p > b.top;
}

function inside(p, x, y, plus = 0) {
    return p && x >= p.left - plus && x <= p.right + plus && y >= p.top - plus && y <= p.bottom + plus;
}

function _controls() {
    const fixed = [];
    for (const id of TOP_CONTROLS.concat(BOTTOM_CONTROLS)) {
        const rect = get(id).getBoundingClientRect();
        if (rect.height) fixed.push(rect);
    }
    return fixed;
}


// 2-棒の位置と高さ
function _project_post(view, pos, x, y, row, size, radius) {
    const [u, v] = view.project([...pos, 1e6]);
    // 1000kmを画面に投影した長さから指数100の高さを求める
    const length = Math.hypot(u - x, v - y);
    // 真上に近いときに棒が長くなりすぎないようにする
    const unit = size * HEIGHT_SCALE * 1e6 / Math.max(44, length);
    const height = unit * Math.min(row.index, HEIGHT_LIMIT) / 100;

    // 100未満は半透明の部分まで含めて重なりを調べる
    const [tx, ty] = view.project([...pos, Math.max(unit, height)]);
    const top = Math.min(y, ty) - radius * 0.88;
    const bottom = Math.max(y, ty) + radius * 0.88;
    const width = Math.abs(x - tx) + 2 * radius + 2;
    const body = box((x + tx) / 2, (top + bottom) / 2, width, bottom - top);
    return {pos, tx, ty, top, bottom, body, radius, height, unit};
}

function _priority(code, x, y, selected, base) {
    const i = PRIORITY.indexOf(code);
    let score = 0;
    if (selected) score += 10000;
    if (base) score += 5000;
    if (i >= 0) score += 1000 - 10 * i;

    // 優先度が同じなら画面中央に近い方を先に置く
    score -= Math.abs(x - innerWidth / 2) / innerWidth * 4;
    score -= Math.abs(y - innerHeight / 2) / innerHeight;
    return score;
}

function _map_points(narrow_view, pair) {
    const view = deck_instance.getViewports()[0];
    const zoom = Number(ui.slider.value);
    const size = Math.min(narrow_view ? 53 : 80, 0.105 * innerHeight) * (0.62 + zoom * 0.19);
    const radius = Math.min(narrow_view ? 8.1 : 11.7, Math.max(6, size * 0.15));
    const items = [];

    for (const row of ui.rows) {
        const pos = position(row);
        if (Math.abs(pos[0]) > 90 || Math.abs(pos[1]) > 80) continue;
        const [x, y] = view.project(pos);
        if (x < 5 || x > innerWidth - 5 || y < 4 || y > innerHeight - 4) continue;

        const code = row.currency;
        const selected = state.chosen === code;
        const base = code === ui.reference?.currency;
        const preferred = WIDE_LABELS.includes(code);
        const score = _priority(code, x, y, selected, base);
        let shape;
        if (pair) {
            shape = {body: box(x, y, 10, 9), top: y, bottom: y, tx: x, ty: y};
        } else {
            shape = _project_post(view, pos, x, y, row, size, radius);
        }
        items.push({row, pair, x, y, code, base, selected, preferred, score, ...shape});
    }
    items.sort((a, b) => b.score - a.score);
    return items;
}


// 3-棒と点の重なり
function _move_dot(item, fixed, placed) {
    const offsets = [
        [11, 0], [-11, 0], [0, 11], [0, -11], [16, 0], [-16, 0],
        [10, -10], [-10, 10], [20, 10], [-20, -10], [0, -19], [0, 19]
    ];

    for (const [dx, dy] of offsets) {
        const dot = box(item.x + dx, item.y + dy, 8, 8);
        if (dot.left <= 0 || dot.right >= innerWidth) continue;
        if (dot.top <= 0 || dot.bottom >= innerHeight) continue;
        if (fixed.some(a => joins(a, dot, 3))) continue;
        if (placed.some(a => joins(a.body, dot, 1))) continue;

        item.origin = [item.x, item.y];
        item.x = dot.x;
        item.y = dot.y;
        item.body = dot;
        break;
    }
}

function _place_points(items, fixed) {
    const placed = [];
    for (const item of items) {
        const clipped = !item.pair && (item.tx < item.radius || item.tx > innerWidth - item.radius);
        const outside = item.top < 2 || item.bottom > innerHeight - 3;
        const covered = fixed.some(a => joins(a, item.body, 3));
        if (outside || (!item.selected && (clipped || covered))) {
            const base = box(item.x, item.y, 9, 9);
            if (!item.selected && fixed.some(a => joins(a, base, 3))) continue;
            item.tiny = true;
            item.body = box(item.x, item.y, 8, 8);
        }

        if (!item.selected && placed.some(a => joins(a.body, item.body, 3))) {
            item.tiny = true;
            item.body = box(item.x, item.y, 8, 8);
            if (placed.some(a => joins(a.body, item.body, 1))) {
                _move_dot(item, fixed, placed);
            }
        }
        placed.push(item);
    }
    return placed;
}


// 4-ラベルの大きさ
function _nearest(item, placed) {
    let distance = Infinity;
    for (const other of placed) {
        if (other === item) continue;
        const dx = other.x - item.x;
        const dy = other.y - item.y;
        distance = Math.min(distance, Math.hypot(dx, 1.4 * dy));
    }
    return distance;
}

function _label_sizes(item, value, space, narrow_view) {
    const {pair, preferred} = item;
    const empty = space > (narrow_view ? 90 : 142);
    const dense = space < (narrow_view ? 70 : 115);
    const extra = narrow_view ? 0 : 1;
    const width = text_size(item.code, 12 + extra);
    const inline = width + text_size(value, 14 + extra, 650) + 28;
    const sizes = [];

    if (pair) {
        if (empty && (preferred || item.base || space > 175) && (!narrow_view || space > 120)) {
            const w = Math.max(74, text_size(value, 18 + extra, 650) + 22);
            sizes.push(["plate", w, 52 + 5 * extra]);
        }
        sizes.push(["pair", inline, 31 + 4 * extra]);
    } else {
        const wide = empty || item.selected || (preferred && !dense);
        if (wide && item.row.has_line) {
            const w = text_size(value, 16 + extra, 650) + width + 30;
            sizes.push(["rich", Math.max(w, 99 + extra * 9), 49 + 6 * extra]);
        }
        sizes.push(["short", inline - 8, 27 + 2 * extra]);
    }
    if (!item.base) sizes.push(["code", width + 14, 22 + extra]);
    return sizes;
}


// 5-ラベルの候補
function _candidates(item, kind, w, h) {
    const {pair, preferred} = item;
    const gap = kind === "code" ? 5 : 7;
    const above = item.top - h / 2 - gap;
    const below = item.bottom + h / 2 + gap;
    const offset = Math.min(12, w * 0.18);
    const offsets = [0, -offset, offset];
    const options = [];
    const important = item.base || item.selected;

    if (important || preferred) offsets.push(-w * 0.4, w * 0.4);
    let levels = [item.y];
    if (!pair) levels = item.ty < item.y ? [above, below] : [below, above];

    for (let i = 0; i < levels.length; i++) {
        const x = i === 0 ? item.tx : item.x;
        const y = levels[i];
        if (!pair) {
            const edge = w / 2 + 7;
            const u = Math.max(edge, Math.min(innerWidth - edge, x));
            options.push([u, y], [u - 7, y], [u + 7, y]);
        }
        for (const dx of offsets) options.push([x + dx, y]);
    }

    if (pair && (important || preferred) && kind !== "code") {
        const sides = ABOVE_FIRST.includes(item.code) ? [-1, 1] : [1, -1];
        for (const dy of [h / 2 + 13, h + 10, h + 19]) {
            for (const side of sides) options.push([item.x, item.y + dy * side]);
        }
    }

    if (important || (preferred && kind !== "code")) {
        const y = pair ? item.y : item.ty;
        options.push([item.body.right + w / 2 + 9, y], [item.body.left - w / 2 - 9, y]);
    }
    return options;
}

function _place_label(item, placed, fixed, used, narrow_view) {
    const space = _nearest(item, placed);
    let value;
    if (item.base) value = "1";
    else if (item.pair) value = compact_rate(item.row.value);
    else value = short_index(item.row.index);
    const sizes = _label_sizes(item, value, space, narrow_view);

    // 大きいラベルから試し、空きがなければ通貨コードだけにする
    for (const [kind, w, h] of sizes) {
        const gap = kind === "code" ? 3 : 7;
        const options = _candidates(item, kind, w, h);
        for (const [x, y] of options) {
            const a = box(x, y, w, h);
            if (a.left < 5 || a.right > innerWidth - 5) continue;
            if (a.top < 5 || a.bottom > innerHeight - 5) continue;
            if (fixed.some(b => joins(a, b, 7))) continue;
            if (used.some(b => joins(a, b, gap))) continue;
            if (!item.selected && !item.base && placed.some(b => b !== item && joins(a, b.body, 3))) continue;
            item.badge = {...a, kind, value, extra: narrow_view ? 0 : 1};
            used.push(item.badge);
            return;
        }
    }
}


// 6-棒とラベルの配置
function layout_stamps() {
    const narrow_view = innerWidth < 660;
    const pair = !!ui.reference;
    const fixed = _controls();
    const items = _map_points(narrow_view, pair);
    const placed = _place_points(items, fixed);
    const used = [];
    const labels = new Map();

    for (const item of placed) {
        if (!item.tiny) _place_label(item, placed, fixed, used, narrow_view);
        labels.set(item.code, item);
    }
    stamps.rows = placed;
    stamps.labels = labels;
}
