// ==UserScript==
// @name         交大课堂实录 · 自定义倍速
// @namespace    sjtu-videos-custom-speed
// @version      1.1.0
// @description  在原倍速菜单中输入自定义倍率，支持课堂实录新版及好大学在线（CNMOOC）课程视频。
// @match        https://v.sjtu.edu.cn/jy-application-resourcemanage-ui/*
// @match        https://v.sjtu.edu.cn/jy-application-resmgr-ui/*
// @match        https://cnmooc.sjtu.cn/study/unit/*
// @run-at       document-end
// @grant        none
// @sandbox      raw
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const marker = 'data-sjtu-custom-speed';
  if (document.documentElement.hasAttribute(marker)) return;
  document.documentElement.setAttribute(marker, '');

  const videos = new WeakSet();
  let selectedRate = null;
  let customRate = null;
  let usingCustom = false;
  let timer;

  function jyControlProps(menu) {
    const root = menu.closest('.jy-player-control-wrap');
    // 生产构建保留渲染树，但不保留 DOM 上的开发调试标记。
    const stack = [document.querySelector('#app')?._vnode];
    while (stack.length) {
      const node = stack.pop();
      if (!node) continue;
      const component = node.component;
      if (component?.type?.name === 'JyPlayerControl' && node.el === root) {
        return component.props;
      }
      if (component?.subTree) stack.push(component.subTree);
      if (Array.isArray(node.children)) stack.push(...node.children);
    }
  }

  function ensureCnmoocStyle() {
    if (document.querySelector(`style[${marker}]`)) return;
    const style = document.createElement('style');
    style.setAttribute(marker, 'style');
    style.textContent = `
      .jwrate .jwoverlay[${marker}-overlay] {
        margin-left: 0 !important;
        transform: translateX(-50%) !important;
        width: auto !important;
        height: auto !important;
      }
      .jwrate .jwoverlay[${marker}-open] {
        opacity: 1 !important;
        visibility: visible !important;
      }
      .jwcontrolbar[${marker}-open] {
        opacity: 1 !important;
        display: inline-block !important;
      }
      .jwrate .jwoverlay[${marker}-overlay] .jwcontents,
      .jwrate .jwoverlay[${marker}-overlay] .jwmenu {
        width: auto !important;
        height: auto !important;
      }
      .jwrate .jwmenu .jwoption {
        text-align: left !important;
      }
      .jwplayer [${marker}="input"] {
        height: auto !important;
        min-height: 0 !important;
        line-height: 1.4 !important;
        padding: 4px 6px 6px !important;
        margin: 0 0 2px !important;
        border-bottom: 1px solid rgba(255,255,255,0.12) !important;
        text-align: left !important;
        position: static !important;
        overflow: visible !important;
        background: none !important;
        color: #eee !important;
        white-space: normal !important;
      }
      .jwplayer [${marker}="input"] form {
        display: flex !important;
        gap: 6px !important;
        align-items: center !important;
        height: auto !important;
        margin: 0 !important;
        padding: 0 !important;
      }
      .jwplayer [${marker}="input"] input {
        box-sizing: border-box !important;
        width: 68px !important;
        height: auto !important;
        margin: 0 !important;
        padding: 2px 4px !important;
        border: 1px solid #888 !important;
        border-radius: 3px !important;
        background: #fff !important;
        color: #111 !important;
        font: 12px/1.4 sans-serif !important;
        text-indent: 0 !important;
      }
      .jwplayer [${marker}="input"] button {
        all: unset;
        box-sizing: border-box !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        padding: 2px 8px !important;
        border: 1px solid #888 !important;
        border-radius: 3px !important;
        background: #fff !important;
        color: #111 !important;
        font: 12px/1.4 sans-serif !important;
        cursor: pointer !important;
        white-space: nowrap !important;
        width: auto !important;
        height: auto !important;
        text-indent: 0 !important;
        margin: 0 !important;
      }
      .jwplayer [${marker}="input"] [role="status"] {
        display: block !important;
        height: auto !important;
        margin-top: 4px !important;
        max-width: 150px !important;
        white-space: normal !important;
        word-break: break-word !important;
        font: 11px/1.4 sans-serif !important;
        color: #ffd27d !important;
        text-align: left !important;
      }
      .jwplayer [${marker}="input"] [role="status"]:empty {
        display: none !important;
        margin-top: 0 !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  const adapters = {
    'v.sjtu.edu.cn': {
      menus: () => [...document.querySelectorAll('.jy-player-control-wrap .control-popper')]
        .filter(menu => menu.querySelector('.popper-ul')?.textContent.includes('1.25X')),
      list: menu => menu.querySelector('.popper-ul'),
      videos: () => [...document.querySelectorAll('.jy-kmedia-player video')],
      itemTag: 'li',
      itemClass: '',
      rowTag: 'li',
      rowStyle: '',
      inputStyle: 'width:76px;padding:4px;border:1px solid #888;border-radius:3px;background:#fff;color:#111;font:inherit',
      buttonStyle: 'padding:4px 6px;border:1px solid #888;border-radius:3px;background:#fff;color:#111;font:inherit;cursor:pointer',
      statusStyle: 'display:block;max-width:190px;white-space:normal;font-size:12px;line-height:1.5',
      formatLabel: rate => `${rate}X`,
      parseNativeRate(el) {
        const rate = Number(el.textContent.trim().replace(/X$/i, ''));
        return Number.isFinite(rate) && rate > 0 ? rate : NaN;
      },
      applyRate(menu, rate) {
        const props = jyControlProps(menu);
        if (!props || props.isLive) throw new Error('当前点播播放器不可用，请刷新后重试。');
        if (props.emitter) {
          props.emitter.emit('playBackRateChange', { rate, showHint: false });
        } else {
          props.setPlaybackRate(rate, false);
        }
      },
      syncActive(_menu, item, isCustomActive) {
        item?.classList.toggle('active', isCustomActive);
      }
    },
    'cnmooc.sjtu.cn': {
      menus: () => [...document.querySelectorAll('.jwplayer .jwrate .jwmenu')]
        .filter(menu => menu.querySelector('.jwoption')),
      list: menu => menu,
      videos: () => [...document.querySelectorAll('.jwplayer video')],
      itemTag: 'div',
      itemClass: 'jwoption',
      rowTag: 'div',
      rowStyle: 'padding:4px 6px 6px;border-bottom:1px solid rgba(255,255,255,0.12);margin-bottom:2px;color:#eee',
      inputStyle: 'width:64px;padding:2px 4px;border:1px solid #888;border-radius:3px;background:#fff;color:#111;font-size:12px;line-height:1.4',
      buttonStyle: 'padding:2px 6px;border:1px solid #888;border-radius:3px;background:#fff;color:#111;font-size:12px;line-height:1.4;cursor:pointer;white-space:nowrap',
      statusStyle: 'display:block;max-width:155px;white-space:normal;font-size:11px;line-height:1.4;color:#ffd27d',
      formatLabel: rate => `${rate} 倍速`,
      parseNativeRate(el) {
        const text = el.textContent.trim();
        if (text === '正常') return 1;
        const rate = parseFloat(text);
        return Number.isFinite(rate) && rate > 0 ? rate : NaN;
      },
      applyRate(menu, rate) {
        const root = menu.closest('.jwplayer');
        const media = [...(root || document).querySelectorAll('video')]
          .filter(video => video.readyState > 0);
        if (!media.length) throw new Error('当前视频未加载完成，请稍后重试。');
        const player = typeof window.jwplayer === 'function' && root?.id ? window.jwplayer(root.id) : null;
        if (typeof player?.setPlaybackRate === 'function') {
          try { player.setPlaybackRate(rate); } catch { /* 播放器不支持接口设置时由原生 video 兜底。 */ }
        }
        for (const video of media) {
          video.playbackRate = rate;
        }
      },
      syncActive(menu, item, isCustomActive) {
        item?.classList.toggle('active', isCustomActive);
        if (isCustomActive) {
          for (const option of menu.querySelectorAll(`.jwoption:not([${marker}])`)) {
            option.classList.remove('active');
          }
        }
      },
      onAttach(menu, row) {
        ensureCnmoocStyle();
        const overlay = menu.closest('.jwoverlay');
        const controlbar = menu.closest('.jwcontrolbar');
        overlay?.setAttribute(`${marker}-overlay`, '');
        const setPinned = pinned => {
          overlay?.toggleAttribute(`${marker}-open`, pinned);
          controlbar?.toggleAttribute(`${marker}-open`, pinned);
        };
        row.addEventListener('focusin', () => setPinned(true));
        row.addEventListener('focusout', event => {
          if (!event.relatedTarget || !row.contains(event.relatedTarget)) {
            setPinned(false);
          }
        });
      }
    }
  };

  const adapter = adapters[location.hostname];
  if (!adapter) return;

  function readyVideos() {
    return adapter.videos().filter(video => video.readyState > 0);
  }

  function syncItem(menu) {
    const item = menu.querySelector(`[${marker}="item"]`);
    const media = readyVideos();
    const isCustomActive = usingCustom && customRate !== null && media.length > 0 &&
      media.every(video => Math.abs(video.playbackRate - customRate) < 0.0001);
    adapter.syncActive(menu, item, isCustomActive);
  }

  function attachMenu(menu) {
    const list = adapter.list(menu);
    if (!list || list.querySelector(`[${marker}]`)) return;

    const item = document.createElement(adapter.itemTag);
    item.setAttribute(marker, 'item');
    if (adapter.itemClass) item.className = adapter.itemClass;
    item.hidden = customRate === null;
    item.textContent = customRate === null ? '' : adapter.formatLabel(customRate);

    const row = document.createElement(adapter.rowTag);
    row.setAttribute(marker, 'input');
    if (adapter.rowStyle) row.style.cssText = adapter.rowStyle;
    row.innerHTML = `<form style="display:flex;gap:6px;align-items:center"><input aria-label="自定义倍速" type="number" min="0.0625" step="any" placeholder="如 3.25" required style="${adapter.inputStyle}"><button type="submit" style="${adapter.buttonStyle}">设置</button></form><span role="status" style="${adapter.statusStyle}"></span>`;

    const input = row.querySelector('input');
    const status = row.querySelector('[role="status"]');
    if (customRate !== null) input.value = String(customRate);

    function choose(rate) {
      try {
        adapter.applyRate(menu, rate);
        const media = readyVideos();
        if (!media.length || !media.every(video => Math.abs(video.playbackRate - rate) < 0.0001)) {
          throw new Error('播放器未接受此倍率，请选择其他数值。');
        }
        selectedRate = customRate = rate;
        usingCustom = true;
        item.hidden = false;
        item.textContent = adapter.formatLabel(rate);
        status.textContent = rate > 4 ? '高倍速可能影响声音和流畅度。' : '';
        syncItem(menu);
      } catch (error) {
        const msg = error?.name === 'NotSupportedError' || /supported playback range/i.test(error?.message)
          ? '浏览器原生播放器最高仅支持 16 倍速。'
          : error.message;
        status.textContent = msg;
      }
    }

    for (const eventName of ['click', 'mousedown', 'keydown', 'keyup', 'keypress']) {
      row.addEventListener(eventName, event => event.stopPropagation());
    }
    row.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const rate = Number(input.value);
      if (Number.isFinite(rate) && rate >= 0.0625) choose(rate);
    });
    item.addEventListener('click', event => {
      event.stopPropagation();
      choose(customRate);
    });
    list.addEventListener('click', event => {
      const nativeItem = event.target.closest(adapter.itemTag);
      if (!nativeItem || nativeItem.hasAttribute(marker) || !list.contains(nativeItem)) return;
      const rate = adapter.parseNativeRate(nativeItem);
      if (Number.isFinite(rate) && rate > 0) {
        selectedRate = rate;
        usingCustom = false;
      }
    }, true);

    list.prepend(item, row);
    adapter.onAttach?.(menu, row);
    syncItem(menu);
  }

  function restoreRate() {
    if (selectedRate === null) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      for (const menu of adapter.menus()) {
        try { adapter.applyRate(menu, selectedRate); } catch { /* 等待点播播放器加载。 */ }
        syncItem(menu);
      }
    }, 100);
  }

  function scan() {
    for (const menu of adapter.menus()) attachMenu(menu);
    for (const video of adapter.videos()) {
      if (videos.has(video)) continue;
      videos.add(video);
      video.addEventListener('loadedmetadata', restoreRate);
      video.addEventListener('playing', () => {
        if (selectedRate !== null && Math.abs(video.playbackRate - selectedRate) >= 0.0001) {
          restoreRate();
        }
      });
      video.addEventListener('ratechange', () => adapter.menus().forEach(syncItem));
      if (video.readyState > 0) restoreRate();
    }
  }

  let scanPending = false;
  new MutationObserver(() => {
    if (scanPending) return;
    scanPending = true;
    requestAnimationFrame(() => {
      scanPending = false;
      scan();
    });
  }).observe(document.body, { childList: true, subtree: true });
  scan();
})();
