/*
ブラウザで全部処理してるからコード丸ごとコピペできるけど、
パクったりしたら、おこおこぷんぷんまるだよ！！！
*/

"use strict";

// 1-通貨の選択
function set_panel_mode(pair) {
    ui.info.classList.toggle("pair", pair);
    get("per").hidden = !pair;
    get("compare").hidden = true;
    // 通貨ペアではレートの横に単位を置く
    if (pair) get("quote").insertBefore(get("currency"), get("compare"));
    else get("name").insertBefore(get("currency"), get("date"));
}

function select(row) {
    hover(null);
    close_ranking();
    state.chosen = row?.currency || "";
    ui.info.scrollTop = 0;
    show_info();
}

function go_to(area) {
    close_ranking();
    [state.x, state.y] = area.position;
    state.chosen = area.currency;
    ui.info.scrollTop = 0;
    resize();
}


// 2-詳細の表示
function _average_label() {
    const year = ui.base.value;
    if (!year) return "";
    return tr(year + "年平均比", "vs. " + year + " average");
}

function _comparison(row) {
    const unit = ui.reference?.currency;
    const same = row.currency === unit;
    if (unit) get("per").textContent = same ? tr("基準通貨", "Base currency") : per_unit(unit, true);

    const compare = get("compare");
    compare.hidden = same || row.change === null;
    if (compare.hidden) return;
    get("baseline").textContent = _average_label();
    compare.title = unit ? get("base_box").title : index_base(ui.base.value);
    set_change(get("delta"), row.change);
}

function _quote(row) {
    const code = row.currency;
    get("currency_title").textContent = currency_name(code);
    get("currency").textContent = code;
    get("date").textContent = ui.time.getAttribute("aria-valuetext");
    const value = get("value");
    value.textContent = value_text(row.value);
    value.title = String(row.value);
    value.classList.toggle("small", value.textContent.length > 10);

    _comparison(row);
    const euro = code === "EUR" || ui.reference?.currency === "EUR";
    get("detail").textContent = euro && ui.year.value < "1999"
        ? tr("ユーロ導入前の遡及値", "Estimated value before the euro was introduced") : "";
}

function show_info() {
    const row = ui.rows.find(r => r.currency === state.chosen);
    if (!row) state.chosen = "";
    // 新しく通貨を選んだときは比較期間から表示する
    if (row?.currency !== ui.trend?.area.currency) {
        ui.between = true;
        paint_stamps();
    }
    if (!row) {
        ui.trend = null;
        _shift_map(0);
        ui.info.hidden = true;
        paint_stamps(false);
        return;
    }

    const area = ui.data.series[row.currency];
    _quote(row);
    show_trend(area);
    _place_info(area);
    paint_stamps(false);
}


// 3-パネルの表示範囲
function _panel_space(right_side = false) {
    const edge = innerWidth <= 680 ? 12 : 22;
    let top = 0;
    let bottom = innerHeight;
    for (const id of TOP_CONTROLS) {
        const box = get(id).getBoundingClientRect();
        if (right_side && box.right < innerWidth - 340) continue;
        if (box.height) top = Math.max(top, box.bottom);
    }
    for (const id of BOTTOM_CONTROLS) bottom = Math.min(bottom, get(id).getBoundingClientRect().top);
    return {edge, top: top + 9, bottom: bottom - 9};
}

function _shift_map(shift) {
    if (state.shift === shift) return;
    state.shift = shift;
    draw();
}


// 4-詳細の位置
function _beside_bar(x, y, label, bounds, w, h) {
    const {edge, top, bottom} = bounds;
    const a = label?.x ?? x;
    const b = label?.y ?? y;
    const right = innerWidth - w - edge;
    const choices = [
        [Math.max(x, label?.right ?? a) + 15, b - h * 0.37],
        [Math.min(x, label?.left ?? a) - w - 15, b - h * 0.37],
        [x - w / 2, Math.max(y, label?.bottom || y) + 15],
        [a - w / 2, Math.min(y, label?.top ?? b) - h - 15]
    ];

    // 棒やラベルが隠れない位置を優先する
    const bars = [];
    for (const item of stamps.rows) {
        bars.push({...item.body, chosen: item.selected});
        if (item.badge) bars.push({...item.badge, chosen: item.selected});
    }
    let best = Infinity;
    for (const [u, v] of choices) {
        const left = Math.max(edge, Math.min(u, right));
        const up = Math.max(4, Math.min(Math.max(top, v), bottom - h));
        let count = 0;
        for (const bar of bars) {
            if (bar.right < left || bar.left > left + w) continue;
            if (bar.bottom < up || bar.top > up + h) continue;
            count += bar.chosen ? bars.length + 1 : 1;
        }
        if (count >= best) continue;
        ui.info.style.left = left + "px";
        ui.info.style.top = up + "px";
        best = count;
        if (!count) break;
    }
}

function _place_info(place) {
    const screen = deck_instance.getViewports()[0];
    const narrow_portrait = innerWidth < 640 && innerHeight > innerWidth;
    const bounds = _panel_space();
    const {top, bottom} = bounds;
    const space = bottom - top;

    // 縦長の画面では詳細の上に棒の分だけ空ける
    const gap = narrow_portrait ? Math.max(48, Math.min(108, space - 350)) : 0;
    const room = Math.max(64, space - gap);
    ui.info.hidden = false;
    ui.info.classList.toggle("compact", room < (narrow_portrait ? 330 : 425));
    ui.info.classList.toggle("short", room < 275);
    ui.info.style.maxHeight = room + "px";
    const w = ui.info.offsetWidth;
    const h = ui.info.offsetHeight;
    if (narrow_portrait) {
        const center = top + 0.60 * (space - h);
        const lat = screen.unproject([innerWidth / 2, center])[1];
        const target = project(place.position[1]) - (lat - state.lat) * state.k;
        _shift_map(target - project(state.y));
    } else _shift_map(0);

    const pos = position(place);
    const [x, y] = screen.project(pos);
    const mark = stamps.labels.get(place.currency);
    const label = mark?.badge || mark?.body;
    const a = label?.x ?? x;
    const b = label?.y ?? y;
    const behind = Math.abs(pos[0]) > 90 || pos[1] === -90;
    const outside = behind || Math.max(x, a) < 0 || Math.min(x, a) > innerWidth || y < 0 || b > innerHeight;
    ui.info.hidden = outside;
    if (outside) return;
    if (ui.trend) draw_years(ui.trend);

    if (narrow_portrait) {
        ui.info.style.left = (innerWidth - w) / 2 + "px";
        ui.info.style.top = bottom - h + "px";
        return;
    }
    _beside_bar(x, y, label, bounds, w, h);
}


// 5-通貨ランキング
function place_ranking() {
    const landscape = innerHeight <= 480 && innerWidth >= 480;
    const {edge, top, bottom} = _panel_space(landscape);
    const left = landscape ? innerWidth - edge - ui.ranking.offsetWidth : edge;
    ui.ranking.style.left = left + "px";
    ui.ranking.style.maxHeight = Math.max(68, bottom - top) + "px";
    ui.ranking.style.bottom = innerHeight - bottom + "px";
}

function close_ranking() {
    ui.ranking.hidden = true;
    get("open_ranking").setAttribute("aria-expanded", "false");
}

function _rank_button(row) {
    const button = document.createElement("button");
    const rank = document.createElement("span");
    const code = document.createElement("b");
    const name = document.createElement("span");
    const change = document.createElement("b");
    rank.textContent = row.rank;
    code.textContent = row.currency;
    name.textContent = currency_name(row.currency);
    set_change(change, row.change);
    button.append(rank, code, name, change);
    button.onclick = event => {
        go_to(row);
        if (event.detail === 0) get("close_info").focus({preventScroll: true});
    };
    return button;
}

function _ranking_labels(date) {
    get("rank_date").textContent = date_text(date);
    get("rank_period").textContent = _average_label();
    if (ui.reference) {
        const unit = ui.reference.currency;
        get("rank_note").textContent = tr("通貨価値（対" + unit + "）", "Currency value in " + unit);
    } else {
        const basket = state.basket === "B" ? tr("広義", "Broad") : tr("狭義", "Narrow");
        get("rank_note").textContent = tr("名目実効為替レート（" + basket + "）",
            basket + " nominal effective index");
    }
    get("direction").textContent = ui.descending ? tr("高い順", "High to low") : tr("低い順", "Low to high");
    get("order").setAttribute("aria-description", ui.descending
        ? tr("低い順に並べ替える", "Sort from low to high")
        : tr("高い順に並べ替える", "Sort from high to low"));
    get("order").classList.toggle("reverse", !ui.descending);
}

function show_ranking() {
    if (ui.ranking.hidden) return;
    const date = ui.dates[ui.time.value];
    _ranking_labels(date);
    const ranking = rank_rates(ui.rows, ui.reference, ui.descending);
    const n = ranking.length;
    get("rank_count").textContent = n + tr("通貨", n === 1 ? " currency" : " currencies");
    const list = get("rank_list");
    list.replaceChildren(...ranking.map(_rank_button));
    list.hidden = !n;
    list.scrollTop = 0;
    get("rank_empty").hidden = n > 0;
    get("rank_empty").textContent = tr("比較に必要なデータがありません。", "Not enough data for this comparison.");
    place_ranking();
}

function set_ranking() {
    const open = get("open_ranking");
    open.onclick = () => {
        if (!ui.ranking.hidden) return close_ranking();
        select(null);
        ui.ranking.hidden = false;
        open.setAttribute("aria-expanded", "true");
        show_ranking();
        get("close_ranking").focus({preventScroll: true});
    };
    get("close_ranking").onclick = () => {
        close_ranking();
        open.focus({preventScroll: true});
    };
    get("order").onclick = () => {
        ui.descending = !ui.descending;
        show_ranking();
    };
}
