// ==UserScript==
// @name         YouTube в Termux
// @namespace    https://github.com/Mifody-07/termux-youtube-button
// @version      1.1.0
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
    box.style.cssText = 'display:block;clear:both;padding:6px 12px;font:14px sans-serif;color:inherit';
    const menu = document.createElement('div');
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    const bar = document.createElement('progress');
    bar.max = 100;
    bar.hidden = true;
    bar.style.cssText = 'width:min(100%,320px);accent-color:#e33';
    let watching = '';
    function show(label, percent, active = false) {
        status.textContent = label;
        bar.hidden = !active && percent == null;
        if (percent == null) bar.removeAttribute('value');
        else bar.value = percent;
    }
    function track(job) {
        watching = job;
        function poll() {
            if (watching !== job) return;
            const retry = () => {
                if (watching !== job) return;
                show('Нет связи с Termux');
                setTimeout(poll, 4000);
            };
            GM_xmlhttpRequest({
                method: 'POST', url: 'http://127.0.0.1:18765/status',
                headers: {Authorization: `Bearer ${GM_getValue('token', '')}`, 'Content-Type': 'application/json'},
                data: JSON.stringify({job}), timeout: 4000, ontimeout: retry, onerror: retry,
                onload: response => {
                    if (watching !== job) return;
                    if (response.status !== 200) {
                        show('Статус недоступен. Проверь Termux');
                        return;
                    }
                    const {label, percent, done} = JSON.parse(response.responseText);
                    show(percent == null ? label : `${label}: ${Math.round(percent)}%`, percent, !done);
                    if (!done) setTimeout(poll, 750);
                },
            });
        }
        poll();
    }
    function button(parent, label, action) {
        const el = document.createElement('button');
        el.textContent = label;
        el.style.cssText = 'font:inherit;background:#333;color:white;border:0;border-radius:8px;padding:9px;cursor:pointer';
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
        GM_xmlhttpRequest({
            method: 'POST', url: 'http://127.0.0.1:18765/download',
            headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
            data: JSON.stringify({kind: playlist ? 'playlist' : 'video', id, audio}),
            timeout: 5000, onerror: offline, ontimeout: offline,
            onload: ({status: code, responseText}) => {
                if (code === 202 && responseText) {
                    const {job} = JSON.parse(responseText);
                    sessionStorage.setItem('yd-last-' + page, job);
                    if (page === location.href) track(job);
                    return;
                }
                status.textContent = code === 202 ? 'В очереди Termux' :
                    code === 403 ? 'Нужен новый ключ: ▾ → Привязать' : `Ошибка ${code}`;
            },
        });
    }
    const main = button(box, '', () => send(!link().video, true));
    button(box, '▾', () => { menu.hidden = !menu.hidden; });
    box.append(menu, status, bar);
    let previous;
    function update() {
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
        main.textContent = video ? 'Скачать аудио' : 'Скачать плейлист в аудио';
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
