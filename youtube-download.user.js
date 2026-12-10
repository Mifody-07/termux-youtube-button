// ==UserScript==
// @name         YouTube в Termux
// @namespace    https://github.com/Mifody-07/termux-youtube-button
// @version      1.4.0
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
        checkPair();
        return value.trim();
    }
    function send(playlist, audio) {
        const {video, list} = link();
        const id = playlist ? list : video;
        if (!id) return;
        const token = GM_getValue('token', '') || pair();
        if (!token) return;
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
                    code === 403 ? 'Нужен новый ключ: нажми «Привязать»' :
                    code === 429 ? 'Очередь заполнена' : `Ошибка ${code}`);
            },
        });
    }
    let pairing = 'Привязать';
    function paintPair(el) {
        el.textContent = pairing;
        el.style.opacity = pairing === 'Привязано ✓' ? '.62' : '1';
    }
    let probe = 0;
    function checkPair() {
        const serial = ++probe;
        const token = GM_getValue('token', '');
        function finish(label) {
            if (serial !== probe) return;
            pairing = label;
            document.querySelectorAll('button[data-yd-pair]').forEach(paintPair);
            box.querySelectorAll('button[data-yd-pair]').forEach(paintPair);
        }
        if (!token) return finish('Привязать');
        const offline = () => finish('Запустить Termux');
        GM_xmlhttpRequest({
            method: 'POST', url: 'http://127.0.0.1:18765/pair',
            headers: {Authorization: `Bearer ${token}`}, timeout: 3500,
            onerror: offline, ontimeout: offline,
            onload: ({status}) => finish(status === 200 ? 'Привязано ✓' :
                status === 403 ? 'Привязать' : 'Проверить связь'),
        });
    }
    function actions(parent, start) {
        const strip = document.createElement('div');
        strip.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;align-items:center';
        const audio = button(strip, 'Скачать аудио', () => start(true));
        const video = button(strip, 'Скачать видео', () => start(false));
        const bind = button(strip, '', () => {
            if (pairing === 'Запустить Termux') {
                alert('Открой Termux, выполни yd-start и вернись в Firefox.');
                checkPair();
            } else pair();
        });
        bind.dataset.ydPair = '';
        paintPair(bind);
        parent.append(strip);
        return {audio, video};
    }
    const main = actions(box, audio => send(!link().video, audio));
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
            label.textContent = 'Отправляю…';
            progress.hidden = true;
            enqueue(video, false, audio, token, job => {
                sessionStorage.setItem(storageKey, job);
                follow(job);
            }, msg => { label.textContent = msg; }, () => { label.textContent = 'Запусти yd-start в Termux'; });
        }
        actions(row, start);
        row.append(label, progress);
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
        main.audio.textContent = video ? 'Скачать аудио' : 'Плейлист в аудио';
        main.video.textContent = video ? 'Скачать видео' : 'Плейлист в видео';
        menu.replaceChildren();
        watching = '';
        show('');
        const job = sessionStorage.getItem('yd-last-' + location.href);
        if (job) track(job);
        if (video && list) {
            button(menu, 'Плейлист в аудио', () => send(true, true));
            button(menu, 'Плейлист в видео', () => send(true, false));
        }
    }
    update();
    checkPair();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkPair(); });
    setInterval(() => { if (!document.hidden) checkPair(); }, 30000);
    setInterval(update, 800);
})();
