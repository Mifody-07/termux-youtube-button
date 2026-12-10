// ==UserScript==
// @name         YouTube в Termux
// @namespace    https://github.com/Mifody-07/termux-youtube-button
// @version      1.0.0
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
    box.style.cssText = 'position:fixed;right:10px;bottom:72px;z-index:2147483646;color:white;background:#242424;border-radius:10px;padding:4px;font:15px sans-serif';
    const menu = document.createElement('div');
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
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
        status.textContent = 'Отправляю…';
        const offline = () => { status.textContent = 'Открой Termux и запусти yd-start'; };
        GM_xmlhttpRequest({
            method: 'POST', url: 'http://127.0.0.1:18765/download',
            headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
            data: JSON.stringify({kind: playlist ? 'playlist' : 'video', id, audio}),
            timeout: 5000, onerror: offline, ontimeout: offline,
            onload: ({status: code}) => {
                status.textContent = code === 202 ? 'В очереди Termux' :
                    code === 403 ? 'Нужен новый ключ: ▾ → Привязать' : `Ошибка ${code}`;
            },
        });
    }
    const main = button(box, '', () => send(!link().video, true));
    button(box, '▾', () => { menu.hidden = !menu.hidden; });
    box.append(menu, status);
    let previous;
    function update() {
        if (previous === location.href && box.isConnected) return;
        previous = location.href;
        const {video, list} = link();
        box.hidden = !video && !list;
        main.textContent = video ? 'Скачать аудио' : 'Скачать плейлист в аудио';
        menu.replaceChildren();
        menu.hidden = true;
        status.textContent = '';
        if (video) button(menu, 'Скачать видео', () => send(false, false));
        if (list) {
            if (video) button(menu, 'Плейлист в аудио', () => send(true, true));
            button(menu, 'Плейлист в видео', () => send(true, false));
        }
        button(menu, 'Привязать', pair);
        if (!box.isConnected) document.body.append(box);
    }
    update();
    setInterval(update, 800);
})();
