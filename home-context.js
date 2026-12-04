import {deriveSpaceState, spaceCardContent} from './home-space-state.js?v=home-people-summary-20261105';
import {previewNow} from './preview-clock.js';
import {createHomeScenarios} from './home-scenarios.js?v=guest-preview-20261119';
const escapeHTML = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const clock = (stamp) => new Date(stamp || previewNow()).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
const NOTICE_INTERVAL = 6000;

export function createHomeContext({ readOnly = false, showAlerts = true, hasSpatialModel = true, seedInsights = true, container, getRooms = () => [], getPeople = () => [], getSpaceState = null, getMemories = () => [], onRemember, store, openSheet, toast, icon, onSpaceDetail, onDeviceDetail, onService, onRecord, onServiceDetail, getDiscoveries = () => [], onOpenDiscovery } = {}) {
  if (!container || !store) throw new Error('首页空间概览缺少容器或设备状态');
  let selected = getRooms()[0]?.id || null;
  let scenarios = null;
  let popupOpen = false;
  let visible = true;
  let disposed = false;
  let carouselTimer = null;
  let recoveryTimer = null;
  let paused = false;
  let checking = false;
  let checkingIds = [];
  let noticeItems = [], noticeKey = null, noticeSignature = '', noticeTimer = null;
  let noticeHovered = false, noticeGesture = null, noticeManual = false, suppressNoticeClickUntil = 0;
  let noticeListOrigin = null;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const query = (selector) => container.querySelector(selector);
  const sheetQuery = (selector) => document.querySelector(`#sheet ${selector}`);
  const roomName = (id) => getRooms().find((room) => room.id === id)?.name || '未设置空间';
  const allDevices = () => store.getDevices();
  const sheetFrame = (kind) => { const dialog = document.querySelector('#sheet'); if (dialog) dialog.dataset.content = kind; return dialog; };
  const evidenceFor = (ids) => ids.map((id) => store.get(id)).filter(Boolean).map((device) => ({ title: device.name, source: `${roomName(device.roomId)} · ${device.source}`, detail: device.online ? device.statusText : '设备离线，暂时无法执行操作', at: device.updatedAt || previewNow(), deviceId: device.id }));
  const closePopup = (restoreFocus = false) => {
    if (!popupOpen) return;
    popupOpen = false;
    renderSpace();
    if (restoreFocus) query('.hc-space-select')?.focus({ preventScroll: true });
    restartCarousel();
  };

  container.classList.add('home-context');
  if(!hasSpatialModel)container.classList.add('hc-no-spatial-model');
  container.innerHTML = `<section class="hc-hero" aria-label="家庭空间概览">
    ${!hasSpatialModel?'<div class="hc-radar-stage" aria-hidden="true"><img src="assets/space-radar.png" alt=""></div><p class="hc-radar-caption">暂未接入空间建模设备</p>':''}
    <img class="hc-house" src="assets/home-house.png" alt="家庭空间模型" draggable="false">
    <button class="hc-room-status" type="button" aria-label="查看当前空间详情"></button>
    <div class="hc-space-picker"><button class="hc-space-select" type="button" aria-haspopup="listbox" aria-expanded="false"><span></span><span class="hc-space-arrow" aria-hidden="true"><img src="assets/home-space-arrow.svg" alt=""></span></button><div class="hc-space-popup" role="listbox" aria-label="选择空间" hidden></div></div>
    <button class="hc-current-mode" type="button" hidden aria-label="查看正在进行的照料"></button>
  </section>
  <section class="hc-modes" aria-label="小元的场景照料"></section>
  <div class="hc-notice" role="group" aria-label="首页通知" hidden>
    <button type="button" class="hc-notice-action" aria-haspopup="dialog"></button>
    <span class="hc-notice-dots" aria-hidden="true" hidden></span>
  </div>`;
  const noticeBar = query('.hc-notice');
  const noticeAction = query('.hc-notice-action');
  const noticeDots = query('.hc-notice-dots');

  function restartCarousel() {
    clearTimeout(carouselTimer);
    if (disposed || !visible || paused || popupOpen || document.hidden) return;
    carouselTimer = setTimeout(() => {
      if (popupOpen || paused || document.querySelector('dialog[open]')) { restartCarousel(); return; }
      const rooms = getRooms();
      if (rooms.length > 1) selected = rooms[(Math.max(0, rooms.findIndex((room) => room.id === selected)) + 1) % rooms.length].id;
      renderSpace();
      restartCarousel();
    }, 10000);
  }

  function roomData(room) {
    return getSpaceState?.(room) || deriveSpaceState(room, allDevices());
  }

  function renderFamilyOverview() {
    const target = document.querySelector('.home-header .device-summary');
    if (!target) return;
    const rooms = getRooms(), covered = rooms.filter(room => room.observed);
    const waiting = covered.filter(room => {
      const state = roomData(room);
      return state.missing || state.values.includes('待更新') || state.airText.includes('待更新');
    }).length;
    const pending = rooms.length - covered.length;
    const details = [waiting ? `<strong>${waiting}处</strong>状态待更新` : '', pending ? `<strong>${pending}处</strong>待接入` : ''].filter(Boolean);
    const scope = covered.length ? `小元正在照看<strong>${covered.length}个</strong>空间` : '小元正在了解家庭空间';
    target.innerHTML = `${scope} · ${details.join('，') || (rooms.length ? '空间状态持续更新' : '添加空间，开始了解你的家')}`;
    target.setAttribute('aria-label', target.textContent);
  }

  function renderSpace() {
    const rooms = getRooms();
    if (!rooms.some((room) => room.id === selected)) selected = rooms[0]?.id || null;
    const room = rooms.find((item) => item.id === selected);
    const status = query('.hc-room-status');
    const select = query('.hc-space-select');
    const popup = query('.hc-space-popup');
    if (!room) {
      status.innerHTML = '<strong>空间信息待更新</strong><span>添加空间后查看状态</span>';
      status.disabled = true;
      select.disabled = true;
      select.querySelector('span').textContent = '选择空间';
      popup.hidden = true;
      return;
    }
    const data = roomData(room);
    status.disabled = false;
    status.dataset.sensing = data.missing ? 'pending' : 'available';
    status.setAttribute('aria-label', [`${room.name}：${data.primary}`, data.people.map(person => person.name).join('、'), data.unidentified ? `${data.unidentified}人待识别` : '', data.activity, data.motion, data.values, data.airText, '查看详情'].filter(Boolean).join('，'));
    status.innerHTML = spaceCardContent(data);
    select.disabled = false;
    select.querySelector('span').textContent = room.name;
    select.setAttribute('aria-expanded', String(popupOpen));
    popup.hidden = !popupOpen;
    popup.innerHTML = rooms.map((item) => `<button type="button" role="option" aria-selected="${item.id === selected}" data-select-space="${escapeHTML(item.id)}"><span>${escapeHTML(item.name)}</span>${item.id === selected ? '<span class="hc-selected-check" aria-hidden="true">✓</span>' : ''}</button>`).join('');
  }

  function alerts() {
    return allDevices().filter((device) => !device.online && device.roomId !== null).sort((a, b) => Number(b.inputCapabilities?.length > 0) - Number(a.inputCapabilities?.length > 0));
  }

  function alertTitle(device) {
    if (device.inputCapabilities?.length) return `${roomName(device.roomId)}状态待更新`;
    return `${device.name}连接中断`;
  }

  function alertDescription(device) {
    if (device.inputCapabilities?.includes('在场')) return '在场来源离线，暂不判断是否有人';
    if (device.type === 'environment') return '传感器离线，温湿度暂未更新';
    return '设备离线，暂时无法响应控制';
  }

  function noticeIcon(kind) {
    return kind === 'alert' ? '<span class="hc-alert-icon"><img src="assets/home-alert.svg" alt=""></span>' : `<span class="hc-discovery-icon" aria-hidden="true">${icon?.('plus') || '+'}</span>`;
  }

  function paintNotice(direction = 0) {
    const item = noticeItems.find(entry => entry.key === noticeKey);
    const wasHidden = noticeBar.hidden;
    noticeBar.hidden = !item;
    noticeDots.hidden = noticeItems.length < 2;
    if (item) {
      const more = noticeItems.length - 1;
      const arrow = '<span class="hc-alert-chevron"><img src="assets/home-alert-chevron.svg" alt=""></span>';
      noticeAction.innerHTML = `${noticeIcon(item.kind)}<span class="hc-alert-copy"><strong>${escapeHTML(item.title)}</strong><span>${escapeHTML(item.detail)}</span></span>${more ? `<span class="hc-alert-count">另有${more}项</span>` : ''}${arrow}`;
      noticeDots.innerHTML = noticeItems.map(entry => `<i${entry.key === noticeKey ? ' class="is-current"' : ''}></i>`).join('');
      if (more) noticeAction.setAttribute('aria-description', '左右滑动或使用左右方向键切换，点击打开通知事项');
      else noticeAction.removeAttribute('aria-description');
      if (direction && !reduceMotion.matches) {
        const copy = noticeAction.querySelector('.hc-alert-copy');
        copy.animate([{opacity:0.45,transform:`translateX(${direction * 10}px)`},{opacity:1,transform:'translateX(0)'}], {duration:200,easing:'ease-out'});
      }
    }
    if (noticeBar.hidden && noticeBar.contains(document.activeElement)) query('.hc-space-select').focus({ preventScroll: true });
    if (visible && wasHidden !== noticeBar.hidden) container.dispatchEvent(new CustomEvent('homecontext:heightchange', { bubbles: true }));
  }

  function restartNotices() {
    clearTimeout(noticeTimer);
    if (disposed || !visible || paused || document.hidden || reduceMotion.matches || noticeItems.length < 2
      || noticeHovered || noticeGesture || noticeManual || noticeBar.contains(document.activeElement)) return;
    noticeTimer = setTimeout(() => shiftNotice(1), NOTICE_INTERVAL);
  }

  function shiftNotice(direction, manual = false) {
    if (noticeItems.length < 2) return;
    if (manual) noticeManual = true;
    const index = noticeItems.findIndex(item => item.key === noticeKey);
    noticeKey = noticeItems[(index + direction + noticeItems.length) % noticeItems.length].key;
    paintNotice(direction);
    restartNotices();
  }

  function refreshNotices() {
    if (disposed) return;
    const issues = showAlerts ? alerts() : [];
    const groups = getDiscoveries();
    const items = groups.map(group => ({
      key: `${group.accountId}/${group.homeId}`, kind: 'discovery', group,
      title: `${group.providerName === 'Smart Life' ? 'Smart Life ' : group.providerName}发现 ${group.count} 台新设备`,
      detail: `${group.accountName} · ${group.homeName}`,
    }));
    items.unshift(...issues.map(device => ({
      key: `alert/${device.id}`, kind:'alert', deviceId:device.id, deviceName:device.name,
      title:alertTitle(device), detail:alertDescription(device),
    })));
    const signature = JSON.stringify(items);
    if (signature === noticeSignature) return;
    const hadAlert = noticeItems[0]?.kind === 'alert';
    noticeSignature = signature;
    noticeItems = items;
    if (!items.some(item => item.key === noticeKey) || (items[0]?.kind === 'alert' && !hadAlert && !noticeBar.contains(document.activeElement))) noticeKey = items[0]?.key || null;
    paintNotice();
    restartNotices();
    if (visible && document.querySelector('#sheet[open][data-content=home-notices]')) {
      openNoticeList(document.activeElement?.dataset.hcNoticeItem, noticeListOrigin);
    }
  }

  function focusNotice(key) {
    if (!noticeItems.some(item => item.key === key)) return false;
    noticeKey = key;
    paintNotice();
    noticeAction.focus({ preventScroll: true });
    restartNotices();
    return true;
  }

  function openNoticeList(preferredKey = null, originKey = noticeKey) {
    closePopup();
    noticeListOrigin = originKey;
    const scroll = document.querySelector('#sheet[open][data-content=home-notices]') ? sheetQuery('#sheet-body').scrollTop : 0;
    const items = noticeItems.map(item => `<button class="hc-notice-item" data-hc-notice-item="${escapeHTML(item.key)}"><span class="hc-notice-item-icon" data-kind="${item.kind}">${noticeIcon(item.kind)}</span><span><strong>${escapeHTML(item.title)}</strong><small>${escapeHTML(item.deviceName || item.detail)}</small></span>${icon?.('chevron') || ' ›'}</button>`).join('');
    const bulk = noticeItems.filter(item => item.kind === 'alert').length > 1
      ? `<div class="dialog-actions"><button class="secondary-button" id="hc-check-connection" ${checking ? 'disabled' : ''}>${checking ? '正在检查连接…' : '检查设备连接'}</button></div>`
      : '';
    openSheet('通知事项', `${items ? `<div class="hc-notice-list">${items}</div>` : '<p class="sheet-description">暂无待处理事项</p>'}${bulk}`, {
      restoreFocus: () => { if (!focusNotice(originKey) && !focusNotice(noticeKey)) query('.hc-space-select').focus({ preventScroll: true }); },
    });
    sheetFrame('home-notices');
    sheetQuery('#sheet-body').scrollTop = scroll;
    for (const button of document.querySelectorAll('#sheet [data-hc-notice-item]')) {
      const key = button.dataset.hcNoticeItem;
      if (key === preferredKey) button.focus({ preventScroll: true });
      button.onclick = () => {
        const item = noticeItems.find(entry => entry.key === key);
        const returnTo = () => openNoticeList(key, originKey);
        if (item?.kind === 'alert') openAlertDetail(item.deviceId, returnTo);
        else if (item?.group) onOpenDiscovery?.(item.group, returnTo);
        else returnTo();
      };
    }
    const checkAll = sheetQuery('#hc-check-connection');
    if (checkAll) checkAll.onclick = () => checkConnections(alerts(), () => openNoticeList(null, originKey));
  }

  function openAlertDetail(id, returnTo) {
    const device = alerts().find(item => item.id === id);
    if (!device) { returnTo(); return; }
    const detail = `<article class="hc-alert-item"><p>${escapeHTML(alertDescription(device))}</p><dl><div><dt>信息来源</dt><dd>${escapeHTML(device.name)} · ${escapeHTML(device.source)}</dd></div><div><dt>最后反馈</dt><dd>${device.updatedAt ? clock(device.updatedAt) : '暂无反馈时间'}</dd></div><div><dt>当前影响</dt><dd>${device.inputCapabilities?.length ? '相关信息待更新，不据此继续判断或执行' : '本设备暂时无法控制，其他设备照常运行'}</dd></div></dl><button class="hc-locate-device" type="button" id="hc-detail-device">查看设备${icon?.('chevron') || ' ›'}</button></article>`;
    openSheet(alertTitle(device), `<p class="sheet-description">连接中断时保留最后一次信息</p>${detail}<div class="dialog-actions"><button class="secondary-button" id="hc-back-notices">返回通知</button><button class="primary-button" id="hc-check-connection" ${checking ? 'disabled' : ''}>${checking ? '正在检查连接…' : '检查连接'}</button></div>`, { onCancel:returnTo });
    sheetFrame('home-alert').dataset.alertDevice = id;
    sheetQuery('#hc-detail-device').onclick = () => onDeviceDetail?.(id, { onReturn:returnTo });
    sheetQuery('#hc-back-notices').onclick = returnTo;
    sheetQuery('#hc-check-connection').onclick = () => checkConnections([device], returnTo);
  }

  function checkConnections(list, returnTo) {
    if (checking || disposed) return;
    checking = true;
    const dialog = document.querySelector('#sheet');
    const surface = dialog.dataset.content;
    const deviceId = dialog.dataset.alertDevice;
    checkingIds = list.map((device) => device.id);
    const button = sheetQuery('#hc-check-connection');
    if (button) { button.disabled = true; button.textContent = '正在检查连接…'; }
    recoveryTimer = setTimeout(() => {
      checking = false;
      const recovered = [];
      checkingIds.forEach((id) => {
        const device = store.get(id);
        if (!device || device.online) return;
        const patch = { online: true };
        if (device.inputCapabilities?.length && device.readings?.length) patch.readings = device.readings.map((item) => ({ ...item, updatedAt: previewNow() }));
        const result = store.patch(id, patch);
        if (result.ok) recovered.push(device);
      });
      checkingIds = [];
      refresh();
      if (!recovered.length || disposed) return;
      const id = `connection-recovered-${previewNow()}`;
      const record = { id, experienceId: id, kind: 'connection', title: recovered.length > 1 ? `${recovered.length}台设备连接已恢复` : `${recovered[0].name}连接已恢复`, summary: '已重新收到设备信息，相关状态恢复更新；未自动重试此前未完成的控制', status: '已完成', state: 'completed', scope: 'family', label: '连接恢复', text: '连接已恢复，未重新执行历史控制', createdAt: previewNow(), updatedAt: previewNow(), at: previewNow(), deviceIds: recovered.map((device) => device.id), evidence: evidenceFor(recovered.map((device) => device.id)), steps: recovered.map((device) => ({ title: device.name, detail: device.inputCapabilities?.length ? '已收到新数据，恢复相关信息更新' : '连接已恢复，可重新发起控制', state: 'completed', status: '已确认', deviceId: device.id, at: previewNow() })), reason: '设备重新建立连接并返回状态，原连接提醒已解除', next: '如有尚未完成的服务，可从原服务卡仅重试未完成项', image: recovered[0].image };
      onService?.(record);
      onRecord?.({ ...record, state: 'past' });
      const activeSheet = document.querySelector('#sheet');
      if (visible && activeSheet?.open && activeSheet.dataset.content === surface && (surface !== 'home-alert' || activeSheet.dataset.alertDevice === deviceId)) {
        openSheet('连接已恢复', `<div class="hc-recovered"><span class="hc-recovered-mark" aria-hidden="true">✓</span><p>${escapeHTML(record.title)}</p><span>空间状态已恢复更新，连接提醒已收起</span></div><p class="hc-mode-retain">此前未完成的安排不会自动重试，你可以从原服务卡继续</p><button class="primary-button" id="hc-recovered-done">完成</button>`, { onCancel:returnTo });
        sheetFrame('home-alert');
        sheetQuery('#hc-recovered-done').onclick = returnTo;
      } else toast?.(record.title);
    }, 700);
  }

  function refresh() {
    if (disposed) return;
    renderFamilyOverview();
    renderSpace();
    scenarios?.refresh();
    refreshNotices();
  }

  function setPaused(value) {
    paused = Boolean(value);
    restartCarousel();
    restartNotices();
  }

  function onViewChange(view) {
    const wasVisible = visible;
    visible = !view || view === 'home';
    closePopup();
    if (!visible) {
      noticeHovered = false;
      noticeGesture = null;
    } else {
      refresh();
      if (!wasVisible) {
        noticeManual = false;
        noticeKey = noticeItems[0]?.key || null;
        paintNotice();
      }
    }
    restartCarousel();
    restartNotices();
  }

  const onContainerClick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.matches('.hc-space-select')) {
      popupOpen = !popupOpen;
      renderSpace();
      if (popupOpen) { clearTimeout(carouselTimer); query('[data-select-space][aria-selected=true]')?.focus({ preventScroll: true }); }
      else restartCarousel();
    } else if (button.matches('[data-select-space]')) {
      selected = button.dataset.selectSpace;
      closePopup(true);
    } else if (button.matches('.hc-room-status')) onSpaceDetail?.(selected);
    else if (button === noticeAction && (!event.detail || performance.now() >= suppressNoticeClickUntil)) openNoticeList();
  };
  const onOutsidePointer = (event) => { if (popupOpen && !event.target.closest('.hc-space-picker')) closePopup(); };
  const onKeydown = (event) => {
    if (noticeItems.length > 1 && noticeBar.contains(event.target) && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      shiftNotice(event.key === 'ArrowLeft' ? -1 : 1, true);
      return;
    }
    if (!popupOpen) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closePopup(true); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const options = [...query('.hc-space-popup').querySelectorAll('button')];
      const index = options.indexOf(document.activeElement);
      options[(index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length]?.focus();
    }
  };
  const onVisibility = () => { restartCarousel(); restartNotices(); };
  const noticeEvents = new AbortController();
  const noticeListener = { signal: noticeEvents.signal };
  noticeBar.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') { noticeHovered = true; restartNotices(); }
  }, noticeListener);
  noticeBar.addEventListener('pointerleave', () => { noticeHovered = false; restartNotices(); }, noticeListener);
  noticeBar.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    noticeGesture = { id:event.pointerId, x:event.clientX, y:event.clientY };
    restartNotices();
  }, noticeListener);
  const finishNoticePress = event => {
    if (noticeGesture?.id !== event.pointerId) return;
    const dx = event.clientX - noticeGesture.x, dy = event.clientY - noticeGesture.y;
    noticeGesture = null;
    const horizontalSwipe = Math.abs(dx) >= 30 && Math.abs(dx) > Math.abs(dy) * 1.25;
    if (event.type === 'pointerup' && Math.max(Math.abs(dx), Math.abs(dy)) >= 30) suppressNoticeClickUntil = performance.now() + 350;
    if (event.type === 'pointerup' && noticeItems.length > 1 && horizontalSwipe) shiftNotice(dx < 0 ? 1 : -1, true);
    else restartNotices();
  };
  document.addEventListener('pointerup', finishNoticePress, noticeListener);
  document.addEventListener('pointercancel', finishNoticePress, noticeListener);
  noticeBar.addEventListener('focusin', restartNotices, noticeListener);
  noticeBar.addEventListener('focusout', () => queueMicrotask(restartNotices), noticeListener);
  reduceMotion.addEventListener('change', restartNotices, noticeListener);
  container.addEventListener('click', onContainerClick);
  container.addEventListener('keydown', onKeydown);
  document.addEventListener('pointerdown', onOutsidePointer);
  document.addEventListener('visibilitychange', onVisibility);
  scenarios = createHomeScenarios({readOnly,seedInsights,container, store, getRooms, getPeople, getMemories, onRemember, openSheet, toast, icon, onService, onRecord, onServiceDetail, onDeviceDetail});
  const unsubscribe = store.subscribe(refresh);
  // 初次呈现一个可定位、可恢复的来源离线状态，与设备页共用同一对象。
  const humiditySource = store.get('bathroom-humidity');
  if (humiditySource?.online) store.patch(humiditySource.id, { online: false });
  refresh();
  restartCarousel();

  return { refresh, refreshNotices, onViewChange, setPaused, openScenario: id => scenarios.open(id), openAlerts:openNoticeList, destroy() {
    disposed = true;
    clearTimeout(carouselTimer);
    clearTimeout(recoveryTimer);
    clearTimeout(noticeTimer);
    noticeEvents.abort();
    unsubscribe();
    scenarios.destroy();
    container.removeEventListener('click', onContainerClick);
    container.removeEventListener('keydown', onKeydown);
    document.removeEventListener('pointerdown', onOutsidePointer);
    document.removeEventListener('visibilitychange', onVisibility);
  } };
}
