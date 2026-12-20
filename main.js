/*
ブラウザで全部処理してるからコード丸ごとコピペできるけど、
パクったりしたら、おこおこぷんぷんまるだよ！！！
*/

"use strict";

// 1-初期値
const DEFAULT_YEAR = "2000";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const state = {
    x: LON, y: LAT, shift: 0,
    basket: "",
    chosen: "", hover: "", ready: false
};

function get(id) {
    return document.getElementById(id);
}

const ui = {
    unit: get("unit"), base: get("base"),
    buttons: {B: get("broad"), N: get("narrow")},
    note: get("note"),
    year: get("year"), month: get("month"), time: get("time"),
    prev: get("prev"), next: get("next"),
    minus: get("minus"), plus: get("plus"), slider: get("scale"),
    info: get("info"), chart: get("chart"),
    ranking: get("ranking"), descending: true,
    trend: null, period: null, between: true,
    reference: null
};


// 2-表示言語
let language = "ja";

function tr(ja, en) {
    return language === "en" ? en : ja;
}

function currency_name(code) {
    return CURRENCY_NAMES[language][code] || code;
}

function currency_label(code) {
    const name = currency_name(code);
    return name === code ? code : code + tr("　", " · ") + name;
}

function set_language(lang) {
    language = lang;
    document.documentElement.lang = lang;
    for (const code of ["ja", "en"]) get(code).setAttribute("aria-pressed", lang === code);
    for (const el of document.querySelectorAll("[data-en]")) {
        const key = el.tagName === "META" ? "content" : "textContent";
        el.dataset.ja ??= el[key];
        el[key] = tr(el.dataset.ja, el.dataset.en);
    }
    for (const el of document.querySelectorAll("[data-en-label]")) {
        el.dataset.jaLabel ??= el.getAttribute("aria-label");
        el.setAttribute("aria-label", tr(el.dataset.jaLabel, el.dataset.enLabel));
    }

    // 日本語は年月、英語は月年の順
    const before = lang === "ja" ? ui.month.parentElement : ui.next;
    get("calendar").insertBefore(ui.year, before);

    if (!state.ready) return;
    set_zoom_label();
    change_basket(state.basket, true);
}


// 3-単位と桁数
function per_unit(code, show_code = false) {
    if (language === "en") return "Per 1 " + code;
    const name = code === "JPY" ? "円" : currency_name(code);
    if (name === code || name.length > 6) return "1 " + code + "あたり";
    if (show_code) return "1" + name + "（" + code + "）あたり";
    return "1" + name + "あたり";
}

function date_text(date) {
    const year = date.slice(0, 4);
    const month = Number(date.slice(5));
    return tr(year + "年" + month + "月", MONTHS[month - 1] + " " + year);
}

function date_range(first, last) {
    if (first === last) return date_text(first);
    return date_text(first) + " – " + date_text(last);
}

function index_base(year) {
    return tr(year + "年平均＝100", year + " average = 100");
}

const numbers = {
    ja: new Intl.NumberFormat("ja-JP", {maximumSignificantDigits: 9}),
    en: new Intl.NumberFormat("en-US", {maximumSignificantDigits: 9})
};

function _rate_text(value) {
    if (value < 0.000001 || value >= 1e10) return value.toExponential(5);
    return numbers[language].format(value);
}

function value_text(value) {
    if (value === null) return "—";
    return ui.reference ? _rate_text(value) : value.toFixed(2);
}

function percent_text(change) {
    if (change === null) return "—";
    if (Math.abs(change) < 0.005) return "0.00%";
    if (change < -99.995) return tr("約−100%", "≈−100%");
    const number = change >= 1e6 ? change.toExponential(2) : change.toFixed(2);
    return (change > 0 ? "+" : "") + number + "%";
}

function set_change(item, change) {
    item.textContent = percent_text(change);
    item.classList.toggle("rise", change >= 0.005);
    item.classList.toggle("fall", change <= -0.005);
}

function compact_rate(value) {
    if (value >= 1e7 || value < 1e-5) return value.toExponential(2);

    let n = 0;
    if (value < 0.1) n = Math.max(4, Math.ceil(-Math.log10(value)) + 2);
    else if (value < 1) n = 3;
    else if (value < 1000) n = 2;
    else if (value < 100000) n = 1;
    return value.toLocaleString("en-US", {minimumFractionDigits: n, maximumFractionDigits: n});
}

function short_index(value) {
    if (value > 0.005 && value < 10000) return value.toFixed(2);
    return compact_rate(value);
}


// 4-読み込みの進捗
function show_progress(value) {
    const progress = get("progress");
    if (progress.value === value) return;
    progress.value = value;
    get("percent").textContent = value + "%";
}


// 5-本体
async function main() {
    let eer = 0, xru = 0, map = 0;

    // 為替データと地表の読み込みで90%まで進める
    function update() {
        show_progress(Math.floor(5 + 25 * eer + 50 * xru + 10 * map));
    }

    update();
    const [tables, pairs, image] = await Promise.all([
        load_rates(p => { eer = p; update(); }),
        load_pairs(p => { xru = p; update(); }),
        load_ground(p => { map = p; update(); })
    ]);
    ui.tables = tables;
    ui.pairs = pairs;
    await make_map(image);
    show_progress(95);

    set_language("ja");
    set_controls();
    change_basket(location.hash === "#pair" ? "X" : "B");
    document.querySelector("header").hidden = false;
    document.querySelector("footer").hidden = false;
    get("language").hidden = false;
    resize();

    await new Promise(requestAnimationFrame);
    // 100%を表示してから読み込み画面を閉じる
    show_progress(100);
    await new Promise(requestAnimationFrame);
    get("loading").hidden = true;
    state.ready = true;
}

main();
