/*
ブラウザで全部処理してるからコード丸ごとコピペできるけど、
パクったりしたら、おこおこぷんぷんまるだよ！！！
*/

"use strict";

// 1-地図上の折れ線
function draw_curve(row, x, y, w, h, color) {
    const values = row.history;
    const valid = values.filter(Number.isFinite);
    if (valid.length <= 1) return;
    const low = Math.min(...valid, 100);
    const high = Math.max(...valid, 100);
    const center = (low + high) / 2;
    const span = Math.max(2, high - low);
    const step = w / (values.length - 1);
    const ctx = stamps.ctx;
    let connected = false;
    ctx.beginPath();
    for (let i = 0; i < values.length; i++) {
        if (!Number.isFinite(values[i])) {
            connected = false;
            continue;
        }
        const a = x + i * step;
        const b = y + h * (0.5 + (center - values[i]) / span);
        if (connected) ctx.lineTo(a, b);
        else ctx.moveTo(a, b);
        connected = true;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = values.length > w ? 1.1 : 1.55;
    ctx.stroke();
    // 表示月に点を打つ
    const dot_x = x + row.selected * step;
    const dot_y = y + h * (0.5 + (center - values[row.selected]) / span);
    ring(dot_x, dot_y, 2.65, 2.65, "#145b71", "#ffffff", 0.7);
}


// 2-縦軸と目盛り
function _chart_scale(low, high) {
    const power = high >= 1e7 || high < 0.0001 ? 3 * Math.floor(Math.log10(high) / 3) : 0;
    // 丸め誤差だけなら目盛りは1つにする
    if (high - low <= 4 * Number.EPSILON * high) {
        return {low, high: low, power, ticks: [low]};
    }

    const target = (high - low) / 4;
    const unit = 10 ** Math.floor(Math.log10(target));
    const step = unit * ([1, 2, 2.5, 5].find(n => n * unit >= target) || 10);
    const first = Math.floor(low / step + 1e-9);
    const last = Math.ceil(high / step - 1e-9);
    const ticks = [];
    for (let i = last; i >= first; i--) ticks.push(i * step);
    return {low: first * step, high: last * step, power, ticks};
}

function _draw_values(scale) {
    const axis = get("y_axis");
    const grid = [];
    const n = scale.ticks.length;
    axis.replaceChildren();
    for (let i = 0; i < n; i++) {
        const value = scale.ticks[i] / 10 ** scale.power;
        const label = document.createElement("span");
        label.textContent = value.toLocaleString("en-US", {maximumSignificantDigits: 8});
        axis.append(label);
        const y = n === 1 ? 50 : 100 * i / (n - 1);
        grid.push("M0 " + y + "H100");
    }
    get("grid").setAttribute("d", grid.join(""));
}


// 3-横軸
function draw_years(trend) {
    const months = trend.points.length - 1;
    // 3年未満は月まで表示する
    const short = months < 36;
    const spacing = short ? 64 : 40;
    const target = months * spacing / ui.chart.clientWidth;
    const steps = short ? [1, 2, 3, 6, 12, 24] : [12, 24, 60, 120, 180, 240, 360, 600];
    const step = steps.find(n => n >= target) || steps.at(-1);
    if (trend.step === step) return;
    trend.step = step;

    const axis = get("x_axis");
    axis.replaceChildren();
    const start = Math.ceil(trend.first / step) * step - trend.first;
    for (let i = start; i <= months; i += step) {
        const label = document.createElement("span");
        const date = trend.points[i].date;
        label.textContent = short ? date.replace("-", ".") : date.slice(0, 4);
        label.style.left = (months ? 100 * i / months : 50) + "%";
        if (short && months && i === 0) label.style.transform = "translateX(-18%)";
        if (short && months && i === months) label.style.transform = "translateX(-82%)";
        axis.append(label);
    }
}


// 4-折れ線
// 縦と横の座標はどちらも0から100まで
function _chart_point(trend, i) {
    const {points, scale} = trend;
    const value = points[i].value;
    const span = scale.high - scale.low;
    const x = points.length === 1 ? 50 : 100 * i / (points.length - 1);
    const y = span && value !== null ? 100 * (scale.high - value) / span : 50;
    return [x.toFixed(3), y.toFixed(3)];
}

function _draw_chart(trend) {
    const low = trend.low.value;
    const high = trend.high.value;
    // 100の基準線は実効為替の比較期間だけに引く
    const show_100 = trend.period && !trend.base;
    if (show_100) {
        trend.scale = _chart_scale(Math.min(100, low), Math.max(100, high));
    } else {
        trend.scale = _chart_scale(low, high);
    }
    _draw_values(trend.scale);
    const span = trend.scale.high - trend.scale.low;
    const y100 = span ? 100 * (trend.scale.high - 100) / span : 50;
    get("level_100").setAttribute("d", show_100 ? "M0 " + y100 + "H100" : "");

    const points = trend.points;
    const lines = [];
    const fills = [];
    let start = "";
    let segment = "";
    let x, y;

    for (let i = 0; i < points.length; i++) {
        if (points[i].value === null) continue;
        [x, y] = _chart_point(trend, i);
        if (!segment) start = x;
        segment += (segment ? "L" : "M") + x + " " + y;

        // 欠損をまたいで線を引かない。単独の値は点で残す
        if (i + 1 === points.length || points[i + 1].value === null) {
            if (start === x) segment += "h0";
            lines.push(segment);
            fills.push(segment + "V100H" + start + "Z");
            segment = "";
        }
    }
    get("line").setAttribute("d", lines.join(""));
    get("fill").setAttribute("d", fills.join(""));
}


// 5-期間と最高値・最低値
function _chart_labels(trend) {
    const {area, year, base, points} = trend;
    const label = get("quantity");
    if (area === base) {
        label.textContent = tr("基準値", "Reference value") + " (" + area.currency + ")";
    } else if (base) {
        const code = area.currency;
        const unit = base.currency;
        label.textContent = tr("1 " + unit + "あたりの" + code, code + " per " + unit);
    } else {
        const average = index_base(year);
        label.textContent = tr("指数（" + average + "）", "Index (" + average + ")");
    }

    const power = trend.scale.power;
    if (power) {
        const exponent = document.createElement("sup");
        exponent.textContent = power;
        label.append(" ×10", exponent);
    }

    get("range").textContent = date_range(points[0].date, points.at(-1).date);
    for (const id of ["high", "low"]) {
        const point = trend[id];
        get(id).textContent = value_text(point.value);
        get(id + "_date").textContent = date_text(point.date);
    }
}

function show_trend(area) {
    const base = ui.reference;
    const year = base ? "" : ui.base.value;
    const date = ui.dates[ui.time.value];
    get("period").hidden = !ui.period;
    const period = ui.between ? ui.period : null;
    const old = ui.trend;

    get("all_time").setAttribute("aria-pressed", !period);
    get("between").setAttribute("aria-pressed", !!period);
    const label = period ? tr("月別の推移（比較期間）", "Monthly trend, comparison period")
                         : tr("月別の推移（全期間）", "Monthly trend, full history");
    ui.chart.setAttribute("aria-label", label);

    // 通貨と基準と期間が同じなら折れ線は描き直さない
    if (!old || old.area !== area || old.year !== year || old.base !== base ||
        old.period?.first !== period?.first || old.period?.last !== period?.last) {
        ui.trend = make_trend(area, year, base, period);
        get("trend").hidden = !ui.trend;
        if (!ui.trend) return;
        _draw_chart(ui.trend);
        ui.chart.setAttribute("aria-valuemax", ui.trend.points.length - 1);
    }

    ui.trend.period = period;
    ui.selected_month = month_number(date) - ui.trend.first;
    _hide_point();
    _chart_labels(ui.trend);
}


// 6-折れ線上の年月と値
// グラフをなぞっても地図の表示月は変えない
function _mark_point(i) {
    const points = ui.trend.points;
    const point = points[i];
    const guide = get("guide");
    guide.style.display = point ? "" : "none";
    ui.chart.setAttribute("aria-valuenow", Math.max(0, Math.min(points.length - 1, i)));

    // 期間外では印を出さない。途中の欠損月には縦線だけを置く
    if (!point) {
        ui.chart.setAttribute("aria-valuetext", date_text(ui.dates[ui.time.value]) + "　—");
        return;
    }
    const [x, y] = _chart_point(ui.trend, i);
    guide.style.left = x + "%";
    get("dot").style.top = y + "%";
    get("dot").style.display = point.value === null ? "none" : "";
    const text = date_text(point.date) + "　" + value_text(point.value);
    ui.chart.setAttribute("aria-valuetext", text);
    return {x, y, text};
}

function _hide_point() {
    ui.chart.classList.remove("active");
    get("readout").hidden = true;
    if (ui.trend) _mark_point(ui.selected_month);
}

function _show_point(i) {
    const {x, y, text} = _mark_point(i);
    ui.chart.classList.add("active");
    const tag = get("readout");
    tag.textContent = text;
    tag.hidden = false;
    const width = ui.chart.clientWidth;
    const left = width * x / 100 - tag.offsetWidth / 2;
    tag.style.left = Math.max(0, Math.min(width - tag.offsetWidth, left)) + "px";
    tag.classList.toggle("below", y < 50);
}

function _point_at(event) {
    const box = ui.chart.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const end = ui.trend.points.length - 1;
    const i = Math.round(x * end);
    _show_point(Math.max(0, Math.min(end, i)));
}

function set_chart() {
    for (const button of get("period").children) {
        button.onclick = () => {
            ui.between = button.id === "between";
            show_info();
        };
    }
    const chart = ui.chart;
    chart.onpointerdown = event => {
        if (!event.isPrimary) return;
        chart.setPointerCapture(event.pointerId);
        _point_at(event);
    };
    chart.onpointermove = event => {
        if (event.isPrimary) _point_at(event);
    };
    chart.onpointerleave = event => {
        // グラフの内側で離したときは年月と値を残す
        if (!inside(chart.getBoundingClientRect(), event.clientX, event.clientY)) _hide_point();
    };
    chart.onblur = _hide_point;
    chart.onpointercancel = _hide_point;
    chart.onkeydown = event => {
        const i = Number(chart.getAttribute("aria-valuenow"));
        const end = ui.trend.points.length - 1;
        const values = {
            ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1,
            Home: 0, End: end
        };
        if (!Object.hasOwn(values, event.key)) return;
        event.preventDefault();
        _show_point(Math.max(0, Math.min(end, values[event.key])));
    };
}
