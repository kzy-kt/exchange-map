/*
ブラウザで全部処理してるからコード丸ごとコピペできるけど、
パクったりしたら、おこおこぷんぷんまるだよ！！！
*/

"use strict";

// Bank for International Settlements, Effective exchange rates (WS_EER)
const EER_ZIP = "WS_EER_csv_col.csv.zip";
// Bilateral exchange rates (WS_XRU)
const XRU_ZIP = "WS_XRU_csv_col.csv.zip";
const PAIR_START = "1957-01";    // 通貨ペアの開始月
const LAST_MONTH = "2026-08";    // 表示する最終月


// 1-ZIPの読み込み
async function _open_zip(zip, progress) {
    const input = await fetch(zip);
    if (!input.ok) throw new Error(zip);

    // 受信に8割、展開と月次データの集計に2割を割り当てる
    const total = Number(input.headers.get("Content-Length"));
    const reader = input.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
        const {value, done} = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.byteLength;
        if (total) progress(0.8 * Math.min(size / total, 1));
    }
    progress(0.8);

    const csv = zip.slice(0, -4);
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    const files = fflate.unzipSync(bytes, {
        filter: entry => entry.name === csv && entry.originalSize <= 100000000
    });
    if (!files[csv]) throw new Error(csv);
    return new Response(files[csv]);
}

async function* _read_lines(input) {
    const reader = input.body.getReader();
    const decoder = new TextDecoder();
    let rest = "";
    while (true) {
        const {value, done} = await reader.read();
        const lines = (rest + decoder.decode(value, {stream: !done})).split(/\r?\n/);
        // 最後の行が途中なら次に読み込む分とつなげる
        rest = lines.pop();
        yield* lines;
        if (done) break;
    }
    if (rest) yield rest;
}


// 2-行と列の取り出し
function _split_row(line) {
    if (!line.includes('"')) return line.split(",");

    // 引用符の中のカンマでは区切らない
    const row = [];
    let item = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') {
            if (quoted && line[i + 1] === '"') {
                item += '"';
                i++;
            } else {
                quoted = !quoted;
            }
        } else if (!quoted && line[i] === ",") {
            row.push(item);
            item = "";
        } else {
            item += line[i];
        }
    }
    row.push(item);
    return row;
}

function _month_columns(fields) {
    const columns = [];
    for (let i = 0; i < fields.length; i++) {
        const month = fields[i];
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) continue;
        if (month <= LAST_MONTH) columns.push(i);
    }
    return columns;
}

function _month_values(fields, columns, row, k = 1) {
    const values = {};
    for (const j of columns) {
        const value = Number(row[j]) * k;
        if (Number.isFinite(value) && value > 0) values[fields[j]] = value;
    }
    return values;
}


// 3-名目実効為替レート
function _read_monthly(text) {
    const lines = text.trim().split(/\r?\n/);
    const fields = _split_row(lines[0]);
    const freq = fields.indexOf("FREQ");
    const type = fields.indexOf("EER_TYPE");
    const basket = fields.indexOf("EER_BASKET");
    const area = fields.indexOf("REF_AREA");

    // 日次と月次が同じCSVに入っているので月次の列だけを使う
    const columns = _month_columns(fields);
    const data = {B: {}, N: {}};
    for (let i = 1; i < lines.length; i++) {
        const row = _split_row(lines[i]);
        if (row[freq] !== "M" || row[type] !== "N") continue;

        const b = row[basket];
        const code = row[area];
        if (!Object.hasOwn(data, b) || !Object.hasOwn(PLACES, code)) continue;
        if (data[b][code]) throw new Error(code + "の実効為替が重複しています。");
        data[b][code] = _month_values(fields, columns, row);
    }

    return data;
}

async function load_rates(progress) {
    const input = await _open_zip(EER_ZIP, progress);
    const data = _read_monthly(await input.text());
    const broad = make_rates("B", data.B);
    const narrow = make_rates("N", data.N);
    progress(1);
    return [broad, narrow];
}


// 4-通貨ペア
function _pair_columns(fields) {
    const freq = fields.indexOf("FREQ");
    const area = fields.indexOf("REF_AREA");
    const currency = fields.indexOf("CURRENCY");
    const collection = fields.indexOf("COLLECTION");
    const unit = fields.indexOf("UNIT_MULT");
    const months = _month_columns(fields).filter(i => fields[i] >= PAIR_START);

    return {freq, area, currency, collection, unit, months};
}

async function load_pairs(progress) {
    const input = await _open_zip(XRU_ZIP, progress);
    const dates = new Set();
    const series = {};
    let fields, col;

    for await (const line of _read_lines(input)) {
        if (!fields) {
            fields = _split_row(line);
            col = _pair_columns(fields);
            continue;
        }

        // FREQが先頭なら月次以外の行は分割せずに飛ばす
        if (col.freq === 0 && !line.startsWith("M,") && !line.startsWith('"M",')) continue;
        const row = _split_row(line);
        // Mは月次、Aは月平均
        if (row[col.freq] !== "M" || row[col.collection] !== "A") continue;

        const code = row[col.area];
        if (!Object.hasOwn(PAIR_PLACES, code)) continue;
        const [symbol] = PAIR_PLACES[code];
        if (row[col.currency] !== symbol) continue;
        if (series[symbol]) throw new Error(symbol + "の月平均が重複しています。");

        const factor = 10 ** Number(row[col.unit] || 0);
        const values = _month_values(fields, col.months, row, factor);
        const months = Object.keys(values);
        if (!months.length) continue;
        if (symbol !== "USD") {
            for (const date of months) dates.add(date);
        }
        series[symbol] = make_area(code, values);
    }

    if (!dates.size) throw new Error(XRU_ZIP);

    // どれかの通貨に値がある月だけ米ドルを1にする
    const values = {};
    for (const date of dates) values[date] = 1;
    series.USD = make_area("US", values);
    progress(1);
    return {name: "通貨ペア", rates: Object.values(series), series, ...calendar([...dates])};
}
