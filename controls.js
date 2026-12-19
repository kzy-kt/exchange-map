/*
ブラウザで全部処理してるからコード丸ごとコピペできるけど、
パクったりしたら、おこおこぷんぷんまるだよ！！！
*/

"use strict";

// 1-年と通貨の選択肢
function _set_years(menu, years) {
    menu.replaceChildren();
    for (const year of years) menu.add(new Option(tr(year + "年", year), year));
}

function _set_units(unit) {
    ui.unit.replaceChildren();
    for (const code of Object.keys(ui.pairs.series).sort()) {
        ui.unit.add(new Option(currency_label(code), code));
    }
    ui.unit.value = unit;
}


// 2-実効為替と通貨ペア
function _set_mode(pair) {
    get("effective").setAttribute("aria-pressed", !pair);
    get("pair").setAttribute("aria-pressed", pair);
    get("basket").hidden = pair;
    get("unit_box").hidden = !pair;
    get("measure").hidden = !pair;
    let type;
    if (pair) {
        type = tr("2通貨間の為替レート", "Bilateral exchange rates");
        get("base_box").title = tr("各通貨の価値を基準通貨に換算し、選んだ年の平均と比べます。基準年を変えても為替レートは変わりません。",
            "Each currency’s value in the base currency is compared with its average for the selected year. The exchange rate stays the same.");
    } else {
        type = tr("名目実効為替レート", "Nominal effective exchange rates");
        get("base_box").title = tr("基準年の平均を100として表示します。",
            "The average index for the base year is 100.");
    }
    get("subtitle").textContent = type;
    get("map").setAttribute("aria-label", tr(type + "の世界地図", "World map of " + type.toLowerCase()));
    set_panel_mode(pair);
    get("restore").hidden = true;
    get("locate").hidden = true;

    for (const data of ui.tables) {
        const button = ui.buttons[data.basket];
        const first = data.dates[0].slice(0, 4);
        button.setAttribute("aria-pressed", data.basket === state.basket);
        button.querySelector("span").textContent = tr(first + "年〜", "From " + first);
        button.setAttribute("aria-description", tr(first + "年から表示", "Available from " + first));
    }
}

function change_basket(basket, refresh = false) {
    if (basket === state.basket && !refresh) return;
    const date = ui.dates?.[ui.time.value] || LAST_MONTH;
    const pair = basket === "X";
    state.basket = basket;
    _set_mode(pair);

    ui.data = pair ? ui.pairs : ui.tables.find(data => data.basket === basket);
    ui.dates = ui.data.dates;
    ui.shown_year = "";
    _set_years(ui.year, Object.keys(ui.data.months));
    ui.time.max = ui.dates.length - 1;

    // 表示月が範囲外なら最初か最後の月に合わせる
    const i = ui.dates.findIndex(d => d >= date);
    ui.time.value = i < 0 ? ui.time.max : i;
    if (pair) _set_units(refresh ? ui.unit.value : "USD");
    change_unit();
}

function change_unit() {
    let years = ui.data.years;
    if (state.basket === "X") {
        const unit = ui.unit.value;
        const base = ui.data.series[unit];
        get("unit_code").textContent = unit;
        get("unit_box").title = currency_label(unit);
        // 基準通貨のデータが12か月揃った年だけを残す
        years = years.filter(y => ui.data.months[y].every(d => base.values[d]));
    }
    let year = ui.base.value;
    _set_years(ui.base, years);
    ui.base.disabled = !years.length;
    if (!years.includes(year)) {
        year = years.includes(DEFAULT_YEAR) ? DEFAULT_YEAR : years.at(-1) || "";
    }
    ui.base.value = year;
    change_period();
}


// 3-表示年月と基準年
function choose_date() {
    const dates = ui.data.months[ui.year.value];
    let date = ui.year.value + "-" + ui.month.value;
    if (!dates.includes(date)) date = dates.at(-1);
    ui.time.value = ui.dates.indexOf(date);
    change_period();
}

function change_month(step) {
    ui.time.value = Number(ui.time.value) + step;
    change_period();
}

function _set_calendar(date, i) {
    const year = date.slice(0, 4);
    if (year !== ui.shown_year) {
        ui.year.value = year;
        ui.month.replaceChildren();
        for (const d of ui.data.months[year]) {
            const m = d.slice(5);
            ui.month.add(new Option(tr(Number(m) + "月", MONTHS[Number(m) - 1]), m));
        }
        ui.shown_year = year;
    }
    ui.month.value = date.slice(5);
    const label = date_text(date);
    ui.time.setAttribute("aria-valuetext", label);
    ui.prev.disabled = i === 0;
    ui.next.disabled = i === ui.dates.length - 1;
}

function change_period() {
    const i = Number(ui.time.value);
    const date = ui.dates[i];
    _set_calendar(date, i);
    set_rates(date, ui.base.value);
    if (!state.ready) return;
    hover(null);
    draw(false);
    show_info();
    show_ranking();
}


// 4-表示月のデータ
function set_rates(date, year) {
    const pair = state.basket === "X";
    ui.reference = pair ? ui.data.series[ui.unit.value] : null;
    ui.rows = monthly_rates(ui.data, date, year, ui.reference);
    ui.period = year ? comparison_period(date, year) : null;
    ui.note.textContent = "";
    get("guidekey").hidden = pair;

    if (pair) {
        _set_pair_note(date);
        return;
    }

    // 地図上の折れ線は実効為替だけに使う
    set_history(ui.rows, ui.data.series, ui.period, year);
    const first = month_key(ui.period.first);
    const last = month_key(ui.period.last);
    get("guide_base").textContent = index_base(year);
    get("guide_dates").textContent = date_range(first, last);
}

function _set_pair_note(date) {
    const unit = ui.unit.value;
    const base = ui.reference.values[date];
    get("restore").hidden = !!base;
    const jump = get("locate");
    jump.hidden = true;
    if (unit === "USD") {
        get("measure").textContent = tr("1米ドルあたり（月平均）", "Monthly average per USD");
    } else {
        get("measure").textContent = tr(per_unit(unit) + "（月平均から換算）", "Per " + unit + " · Based on monthly averages");
    }
    if (!base) {
        ui.note.textContent = tr("この月は" + unit + "のデータがありません", "No " + unit + " data this month");
        return;
    }
    // 基準通貨以外が1〜5通貨なら順に移動できるようにする
    if (ui.rows.length < 2 || ui.rows.length > 6) return;
    const others = ui.rows.filter(row => row.currency !== unit);
    if (others.length === 1) {
        const code = others[0].currency;
        jump.textContent = tr(code + "を見る", "Show " + code);
    } else jump.textContent = tr("次の通貨を見る", "Next currency");
    jump.hidden = false;
    jump.onclick = () => {
        const i = others.findIndex(row => row.currency === state.chosen);
        go_to(others[(i + 1) % others.length]);
    };
}


// 5-移動と拡大縮小
function _jump() {
    const value = get("jump").value;
    if (!value) return;
    get("jump").value = "";
    close_ranking();
    state.shift = 0;
    state.chosen = "";
    [state.x, state.y] = JUMPS[value];
    resize();
}

function set_zoom_label() {
    ui.slider.setAttribute("aria-valuetext", Number(ui.slider.value).toFixed(2) + tr("倍", "×"));
}

function resize() {
    const scale = Number(ui.slider.value);
    ui.minus.disabled = scale === Number(ui.slider.min);
    ui.plus.disabled = scale === Number(ui.slider.max);
    set_zoom_label();

    hover(null);
    set_view(scale);
    draw();
    show_info();
    if (!ui.ranking.hidden) place_ranking();
}

function zoom(step) {
    ui.slider.value = Number(ui.slider.value) + step;
    resize();
}


// 6-操作
function _set_menu() {
    get("effective").onclick = () => {
        if (state.basket === "X") change_basket("B");
    };
    get("pair").onclick = () => change_basket("X");
    ui.unit.onchange = change_unit;
    get("restore").onclick = () => {
        ui.unit.value = "USD";
        change_unit();
    };
    for (const data of ui.tables) {
        const button = ui.buttons[data.basket];
        button.onclick = () => change_basket(data.basket);
    }
}

function set_controls() {
    _set_menu();
    get("ja").onclick = () => set_language("ja");
    get("en").onclick = () => set_language("en");
    ui.year.onchange = choose_date;
    ui.month.onchange = choose_date;
    ui.base.onchange = change_period;
    ui.time.oninput = change_period;
    ui.prev.onclick = () => change_month(-1);
    ui.next.onclick = () => change_month(1);
    ui.slider.oninput = resize;
    ui.minus.onclick = () => zoom(-0.1);
    ui.plus.onclick = () => zoom(0.1);

    get("close_info").onclick = () => select(null);
    set_chart();
    set_ranking();
    get("jump").onchange = _jump;
    set_drag(get("map"));
    deck_instance.setProps({
        onResize: () => requestAnimationFrame(resize),
        getCursor({isDragging}) {
            if (isDragging) return "grabbing";
            return state.hover ? "pointer" : "grab";
        }
    });
    window.addEventListener("blur", () => hover(null));
    window.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            if (!ui.ranking.hidden) get("open_ranking").focus({preventScroll: true});
            select(null);
        }
    });
}
