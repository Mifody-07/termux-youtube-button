// ==UserScript==
// @name         YouTube в Termux
// @namespace    https://github.com/Mifody-07/termux-youtube-button
// @version      1.3.0
// @description  Сохранение аудио, видео и плейлистов на телефоне
// @match        https://m.youtube.com/*
// @match        https://www.youtube.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      127.0.0.1
// @noframes
// ==/UserScript==

(() => {
    'use strict';
    const box = document.createElement('div');
    box.style.cssText = 'display:block;box-sizing:border-box;width:100%;clear:both;padding:6px 16px 8px;font:500 14px Roboto,Arial,sans-serif;color:inherit';
    const menu = document.createElement('div');
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    const bar = document.createElement('progress');
    bar.max = 100;
    bar.hidden = true;
    bar.style.cssText = 'box-sizing:border-box;width:100%;height:4px;margin:0;vertical-align:middle;border:0;border-radius:2px;overflow:hidden;accent-color:#f03';
    status.style.cssText = 'font-size:12px;line-height:18px;font-variant-numeric:tabular-nums;opacity:.85';
    let watching = '';
    function show(label, percent, active = false) {
        status.textContent = label;
        bar.hidden = !active && percent == null;
        if (percent == null) bar.removeAttribute('value');
        else bar.value = percent;
    }
    function track(job) {
        watching = job;
        monitor(job, () => watching === job, show);
    }
    function monitor(job, current, display) {
        let revision;
        function poll() {
            if (!current()) return;
            const retry = () => {
                if (!current()) return;
                display('Нет связи с Termux');
                setTimeout(poll, 4000);
            };
            GM_xmlhttpRequest({
                method: 'POST', url: 'http://127.0.0.1:18765/status',
                headers: {Authorization: `Bearer ${GM_getValue('token', '')}`, 'Content-Type': 'application/json'},
                data: JSON.stringify({job, revision}), timeout: 12000, ontimeout: retry, onerror: retry,
                onload: response => {
                    if (!current()) return;
                    if (response.status !== 200) {
                        display('Статус недоступен. Проверь Termux');
                        return;
                    }
                    const state = JSON.parse(response.responseText);
                    const {label, percent, done} = state;
                    revision = state.revision;
                    display(percent == null ? label : `${label}: ${Math.round(percent)}%`, percent, !done);
                    if (!done) setTimeout(poll, revision == null ? 300 : 0);
                },
            });
        }
        poll();
    }
    function button(parent, label, action) {
        const el = document.createElement('button');
        el.textContent = label;
        el.style.cssText = 'font:inherit;color:inherit;background:color-mix(in srgb,currentColor 10%,transparent);border:0;border-radius:18px;min-height:36px;padding:0 12px;cursor:pointer;';
        el.onclick = action;
        parent.append(el);
        return el;
    }
    function link() {
        const url = new URL(location.href);
        const shorts = /^\/shorts\/([\w-]{11})\/?$/.exec(url.pathname);
        const video = shorts?.[1] || (url.pathname === '/watch' && url.searchParams.get('v'));
        const list = (video || url.pathname === '/playlist') && url.searchParams.get('list');
        return {video, list};
    }
    function pair() {
        const value = prompt('Вставь ключ из Termux (команда yd-start):');
        if (!value?.trim()) return '';
        GM_setValue('token', value.trim());
        return value.trim();
    }
    function send(playlist, audio) {
        const {video, list} = link();
        const id = playlist ? list : video;
        if (!id) return;
        const token = GM_getValue('token', '') || pair();
        if (!token) return;
        menu.hidden = true;
        watching = '';
        show('Отправляю…');
        const page = location.href;
        const offline = () => { status.textContent = 'Открой Termux и запусти yd-start'; };
        enqueue(id, playlist, audio, token, job => {
            sessionStorage.setItem('yd-last-' + page, job);
            if (page === location.href) track(job);
        }, message => { status.textContent = message; }, offline);
    }
    function enqueue(id, playlist, audio, token, accepted, failed, offline) {
        GM_xmlhttpRequest({
            method: 'POST', url: 'http://127.0.0.1:18765/download',
            headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
            data: JSON.stringify({kind: playlist ? 'playlist' : 'video', id, audio}),
            timeout: 5000, onerror: offline, ontimeout: offline,
            onload: ({status: code, responseText}) => {
                if (code === 202 && responseText) {
                    const {job} = JSON.parse(responseText);
                    accepted(job);
                    return;
                }
                failed(code === 202 ? 'В очереди Termux' :
                    code === 403 ? 'Нужен новый ключ: ▾ → Привязать' :
                    code === 429 ? 'Очередь заполнена' : `Ошибка ${code}`);
            },
        });
    }
    const main = button(box, '', () => send(!link().video, true));
    main.style.borderRadius = '18px 0 0 18px';
    main.style.verticalAlign = 'middle';
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.style.cssText = 'width:20px;height:20px;vertical-align:middle;margin-right:6px;fill:none;stroke:currentColor;stroke-width:1.7';
    const path = document.createElementNS(icon.namespaceURI, 'path');
    path.setAttribute('d', 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4');
    icon.append(path);
    const title = document.createElement('span');
    main.append(icon, title);
    const more = button(box, '⌄', () => { menu.hidden = !menu.hidden; });
    more.setAttribute('aria-label', 'Другие варианты загрузки');
    more.style.cssText += 'border-radius:0 18px 18px 0;border-inline-start:1px solid color-mix(in srgb,currentColor 15%,transparent);vertical-align:middle';
    box.append(menu, status, bar);
    const cards = new WeakMap();
    const cardSelector = 'ytm-rich-item-renderer,ytm-video-with-context-renderer,ytm-compact-video-renderer,ytm-video-renderer,ytd-rich-item-renderer,ytd-video-renderer,ytd-compact-video-renderer,yt-lockup-view-model,ytm-lockup-view-model';
    function addCard(card, video) {
        const old = cards.get(card);
        if (old?.video === video && old.row.parentNode === card) return;
        old?.row.remove();
        const row = document.createElement('div');
        row.style.cssText = 'position:relative;z-index:1;padding:4px 16px 8px;font:500 13px Roboto,Arial,sans-serif';
        row.onclick = event => { event.preventDefault(); event.stopPropagation(); };
        const options = document.createElement('span');
        options.hidden = true;
        const label = document.createElement('small');
        label.style.cssText = 'display:block;line-height:1.5';
        const progress = bar.cloneNode(false);
        progress.hidden = true;
        const storageKey = 'yd-card-' + video;
        let active;
        const follow = job => {
            active = job;
            monitor(job, () => row.isConnected && active === job, (text, percent, busy) => {
                label.textContent = text;
                progress.hidden = !busy && percent == null;
                if (percent == null) progress.removeAttribute('value');
                else progress.value = percent;
            });
        };
        function start(audio) {
            const token = GM_getValue('token', '') || pair();
            if (!token) return;
            active = null;
            options.hidden = true;
            label.textContent = 'Отправляю…';
            progress.hidden = true;
            enqueue(video, false, audio, token, job => {
                sessionStorage.setItem(storageKey, job);
                follow(job);
            }, msg => { label.textContent = msg; }, () => { label.textContent = 'Запусти yd-start в Termux'; });
        }
        const quick = button(row, '', () => start(true));
        quick.append(icon.cloneNode(true), 'Аудио');
        quick.setAttribute('aria-label', 'Скачать аудио этого ролика');
        const toggle = button(row, '⌄', () => { options.hidden = !options.hidden; });
        toggle.setAttribute('aria-label', 'Варианты загрузки этого ролика');
        quick.style.borderRadius = '18px 0 0 18px';
        toggle.style.borderRadius = '0 18px 18px 0';
        button(options, 'Скачать видео', () => start(false));
        button(options, 'Привязать', pair);
        row.append(options, label, progress);
        card.append(row);
        cards.set(card, {video, row});
        const job = sessionStorage.getItem(storageKey);
        if (job) follow(job);
    }
    function updateCards() {
        for (const card of document.querySelectorAll(cardSelector)) {
            if (card.querySelector(cardSelector)) continue;
            const anchor = card.querySelector('a[href*="/watch?"], a[href^="/shorts/"]');
            if (!anchor) {
                cards.get(card)?.row.remove();
                continue;
            }
            const url = new URL(anchor.href, location.href);
            const video = url.searchParams.get('v') || url.pathname.split('/shorts/')[1];
            if (/^[\w-]{11}$/.test(video || '')) addCard(card, video);
        }
    }
    let previous;
    function update() {
        updateCards();
        const {video, list} = link();
        if (!video && !list) {
            previous = null;
            watching = '';
            box.remove();
            return;
        }
        const selectors = location.pathname === '/shorts/' + video
            ? ['ytm-reel-video-renderer[is-active] .reel-player-overlay-metadata', 'ytm-reel-player-overlay-renderer .reel-player-overlay-metadata', 'ytd-reel-video-renderer[is-active] #overlay #meta']
            : video ? ['ytm-slim-video-action-bar-renderer', 'ytm-slim-owner-renderer', 'ytm-slim-video-metadata-section-renderer', 'ytd-watch-metadata']
            : ['ytm-playlist-header-renderer', 'ytm-page-header-renderer', 'yt-page-header-renderer', 'ytd-playlist-header-renderer'];
        const anchor = selectors.map(selector => document.querySelector(selector)).find(el => el?.getClientRects().length);
        if (anchor && anchor.nextElementSibling !== box) anchor.after(box);
        if (previous === location.href) return;
        previous = location.href;
        title.textContent = video ? 'Скачать аудио' : 'Скачать плейлист в аудио';
        menu.replaceChildren();
        menu.hidden = true;
        watching = '';
        show('');
        const job = sessionStorage.getItem('yd-last-' + location.href);
        if (job) track(job);
        if (video) button(menu, 'Скачать видео', () => send(false, false));
        if (list) {
            if (video) button(menu, 'Плейлист в аудио', () => send(true, true));
            button(menu, 'Плейлист в видео', () => send(true, false));
        }
        button(menu, 'Привязать', pair);
    }
    update();
    setInterval(update, 800);
})();
