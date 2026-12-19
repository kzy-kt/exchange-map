/*
ブラウザで全部処理してるからコード丸ごとコピペできるけど、
パクったりしたら、おこおこぷんぷんまるだよ！！！
*/

"use strict";

const BASE_YEAR = "2020";    // 公表指数の基準年
const BASKETS = {B: "広義", N: "狭義"};


// 1-年月
function month_number(date) {
    return 12 * Number(date.slice(0, 4)) + Number(date.slice(5)) - 1;
}

function month_key(n) {
    const year = Math.floor(n / 12);
    const month = String(n % 12 + 1).padStart(2, "0");
    return year + "-" + month;
}

function calendar(dates) {
    dates.sort();

    const months = {};
    for (const date of dates) {
        const year = date.slice(0, 4);
        if (!months[year]) months[year] = [];
        months[year].push(date);
    }

    // 12か月揃った年だけを基準年に使う
    const years = Object.keys(months).filter(y => months[y].length === 12);
    return {dates, months, years};
}


// 2-年平均
function _mean(values) {
    let sum = 0;
    for (const x of values) sum += x;
    const average = sum / values.length;

    // 平均からの偏差で丸め誤差を補正する
    let diff = 0;
    for (const x of values) diff += x - average;
    return average + diff / values.length;
}

function make_rates(basket, data) {
    const dates = new Set();
    for (const values of Object.values(data)) {
        for (const date of Object.keys(values)) dates.add(date);
    }

    const period = calendar([...dates]);
    if (!period.years.includes(BASE_YEAR)) {
        throw new Error("2020年の月次データが不足しています。");
    }

    const series = {};
    for (const code of Object.keys(PLACES)) {
        const values = data[code];
        if (!values) continue;
        const area = make_area(code, values);
        area.means = {};
        for (const year of period.years) {
            const months = period.months[year];
            if (!months.every(d => values[d])) continue;
            area.means[year] = _mean(months.map(d => values[d]));
        }
        series[area.currency] = area;
    }
    return {basket, name: BASKETS[basket], rates: Object.values(series), series, ...period};
}

function _pair_means(data, unit, year) {
    const months = data.months[year];
    const base = data.series[unit].values;
    const means = {};
    if (!months || months.length !== 12) return means;

    for (const row of data.rates) {
        // 各月のレートを逆数にしてから年平均をとる
        if (!months.every(d => base[d] && row.values[d])) continue;
        means[row.currency] = _mean(months.map(d => base[d] / row.values[d]));
    }
    return means;
}


// 3-表示月の値
function monthly_value(area, date, year, base) {
    const value = area.values[date];
    if (!value) return null;

    // 基準通貨1単位あたりのレート
    if (base) {
        const rate = base.values[date];
        return rate ? value / rate : null;
    }

    // 実効為替の2020年基準は公表値
    if (year === BASE_YEAR) return value;
    return area.means[year] ? 100 * value / area.means[year] : null;
}

function monthly_rates(data, date, year, base) {
    const rows = [];
    if (base && !base.values[date]) return rows;
    const means = base ? _pair_means(data, base.currency, year) : null;

    for (const area of data.rates) {
        const value = monthly_value(area, date, year, base);
        if (value === null) continue;

        let index = value;
        if (base) {
            const average = means[area.currency];
            index = average ? 100 / value / average : null;
            if (index !== null && Math.abs(index - 100) < 1e-8) index = 100;
        }
        const {currency, position} = area;
        const change = index === null ? null : index - 100;
        rows.push({currency, position, value, index, change});
    }
    return rows;
}


// 4-比較期間
function comparison_period(date, year) {
    const month = month_number(date);
    const june = month_number(year + "-06");
    // 基準年の6月と7月は両方含める
    const first = Math.min(month, june);
    const last = Math.max(month, june + 1);
    return {first, last, selected: month - first};
}

function set_history(rows, series, period, year) {
    const dates = [];
    for (let i = period.first; i <= period.last; i++) {
        dates.push(month_key(i));
    }

    for (const row of rows) {
        const area = series[row.currency];
        const history = dates.map(date => monthly_value(area, date, year, null));
        row.history = history;
        row.selected = period.selected;
        // 隣り合う2か月に値があるときだけ線を引く
        row.has_line = history.some((value, i) => i > 0 && value !== null && history[i - 1] !== null);
    }
}


// 5-月別の推移と最高値・最低値
function make_trend(area, year, base, period = null) {
    let first = period?.first;
    let last = period?.last;
    if (!period) {
        const dates = Object.keys(area.values).sort();
        if (!dates.length) return null;
        first = month_number(dates[0]);
        last = month_number(dates.at(-1));
    }

    // 両端はレートを計算できる月に合わせる
    const missing = i => monthly_value(area, month_key(i), year, base) === null;
    while (first <= last && missing(first)) first++;
    if (first > last) return null;
    while (missing(last)) last--;

    const points = [];
    let high = null;
    let low = null;

    // 途中で欠けている月は横軸に残す
    for (let i = first; i <= last; i++) {
        const key = month_key(i);
        const value = monthly_value(area, key, year, base);
        const point = {date: key, value};
        points.push(point);
        if (value === null) continue;
        if (!high || value >= high.value) high = point;
        if (!low || value <= low.value) low = point;
    }

    return {area, year, base, first, last, points, high, low, period};
}


// 6-基準年平均比の順位
function rank_rates(rows, base, descending) {
    const ranking = [];

    // 基準通貨と、基準年のデータが揃わない通貨は除く
    for (const row of rows) {
        if (row.currency === base?.currency || row.change === null) continue;
        const score = Number(row.change.toFixed(2)) || 0;
        ranking.push({...row, score});
    }

    ranking.sort((a, b) => {
        if (a.score === b.score) return a.currency.localeCompare(b.currency);
        return descending ? b.score - a.score : a.score - b.score;
    });

    // 小数第2位まで丸めた値が同じなら同順位
    let rank = 0;
    for (let i = 0; i < ranking.length; i++) {
        if (i === 0 || ranking[i].score !== ranking[i - 1].score) rank = i + 1;
        ranking[i].rank = rank;
    }
    return ranking;
}
