// ==UserScript==
// @name         Золотой заезд часа
// @namespace    https://github.com/TerrForCriss/world-evolved-golden-track
// @version      0.4.19
// @description  Подсвечивает золотым трассу «Золотого заезда часа» на карте мира world-evolved.ru, значки погоней и список открытых лобби.
// @author       TerrForCriss
// @match        https://world-evolved.ru/worldmap*
// @match        https://www.world-evolved.ru/worldmap*
// @run-at       document-start
// @grant        none
// @updateURL    https://raw.githubusercontent.com/TerrForCriss/world-evolved-golden-track/main/world-evolved-golden-track.user.js
// @downloadURL  https://raw.githubusercontent.com/TerrForCriss/world-evolved-golden-track/main/world-evolved-golden-track.user.js
// @supportURL   https://github.com/TerrForCriss/world-evolved-golden-track
// ==/UserScript==

/* --- Мост состояния и кнопка включения/выключения (userscript) --- */
(function () {
  var KEY = 'we-golden-enabled';
  var MSG = 'we-golden';
  function read() { try { return localStorage.getItem(KEY) !== 'false'; } catch (e) { return true; } }
  function post(v) { try { window.postMessage({ source: MSG, type: 'state', enabled: v }, location.origin); } catch (e) {} }
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin) return;
    var d = e.data;
    if (d && d.source === MSG && d.type === 'request') post(read());
  });
  function paint(v) {
    var b = document.getElementById('we-us-toggle');
    if (!b) return;
    b.textContent = v ? '\u2605 \u0417\u0417\u0427: \u0432\u043a\u043b' : '\u2605 \u0417\u0417\u0427: \u0432\u044b\u043a\u043b';
    b.title = v ? '\u041d\u0430\u0436\u043c\u0438\u0442\u0435, \u0447\u0442\u043e\u0431\u044b \u0432\u044b\u043a\u043b\u044e\u0447\u0438\u0442\u044c' : '\u041d\u0430\u0436\u043c\u0438\u0442\u0435, \u0447\u0442\u043e\u0431\u044b \u0432\u043a\u043b\u044e\u0447\u0438\u0442\u044c';
    b.style.opacity = v ? '1' : '.75';
  }
  function set(v) { try { localStorage.setItem(KEY, v ? 'true' : 'false'); } catch (e) {} post(v); paint(v); }
  function makeButton() {
    if (location.hostname === 'www.world-evolved.ru' || document.getElementById('we-us-toggle')) return;
    var b = document.createElement('button');
    b.id = 'we-us-toggle';
    b.type = 'button';
    b.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147483000;cursor:pointer;'
      + 'font-family:NFSWSubHeadline,Prototype,Arial,sans-serif;font-size:12px;letter-spacing:.04em;color:#f9fafb;'
      + 'background-image:radial-gradient(at 100% 0%, rgba(48,70,82,.5), rgba(60,100,100,.7), rgba(48,70,82,.5));'
      + 'border:1px solid rgb(38,206,213);border-radius:5px;padding:6px 10px;box-shadow:rgb(0,0,0) 0 0 10px 0;white-space:nowrap;';
    b.addEventListener('click', function () { set(!read()); });
    (document.body || document.documentElement).appendChild(b);
    // Для старых браузеров: как только появится body — переносим кнопку туда.
    if (!document.body) document.addEventListener('DOMContentLoaded', function () {
      var x = document.getElementById('we-us-toggle');
      if (x && document.body && x.parentNode !== document.body) document.body.appendChild(x);
    }, { once: true });
    paint(read());
  }
  window.__weSetEnabled = set;
  if (document.documentElement) makeButton();
  else document.addEventListener('DOMContentLoaded', makeButton, { once: true });
  post(read());
})();

(function(){var e=`data:image/png;base64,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`,t=1e4,n=`we-golden`,r=`[WE Golden]`,i=`https://world-evolved.ru/worldmap/assets/`,a={A:`${i}A-d34c9c20.png`,ALL:`${i}ALL-22e68b49.png`,B:`${i}B-bb8388f4.png`,C:`${i}C-2af9fae3.png`,D:`${i}D-09268bfe.png`,E:`${i}E-d79bb701.png`,S:`${i}S-83044dd2.png`,X:`${i}X-dfc02453.png`},o=`https://world-evolved.ru/templates/statistics/images/`,s={SPRINT:`${o}gamemode/SPRINT.png`,CIRCUIT:`${o}gamemode/CIRCUIT.png`,DRAG:`${o}gamemode/DRAG.png`,ESCAPE:`${o}gamemode/PURSUIT_MP.png`,TEAM_ESCAPE:`${o}gamemode/PURSUIT_MP.png`,MEETING:`${o}gamemode/MEETINGPLACE.png`,TE:`${o}gamemode/PURSUIT_MP.png`},c={"icon-gamemode-sprint":s.SPRINT,"icon-gamemode-circuit":s.CIRCUIT,"icon-gamemode-drag":s.DRAG,"icon-gamemode-team_escape":s.TE,"icon-gamemode-pursuit-outrun":`${o}gamemode/PURSUIT_SP.png`,"icon-gamemode-interceptor":`${o}gamemode/INTERCEPTOR.png`,"icon-gamemode-meeting_place":`${o}gamemode/MEETINGPLACE.png`},l=new Set([`ESCAPE`,`TEAM_ESCAPE`]),ee=[{name:`COMPROMISED`,km:19.09,time:`7:30`,cls:`B`,lat:1046.5,lng:1002.3},{name:`HIGH STAKES`,km:7.35,time:`3:30`,cls:`ALL`,lat:684.8,lng:1850},{name:`HOTEL HEIST`,km:18,time:`7:30`,cls:`ALL`,lat:-746.8,lng:3444.8},{name:`TRIP AROUND`,km:26.32,time:`10:30`,cls:`C`,lat:-1526,lng:3265},{name:`OUTLAWS`,km:13.57,time:`6:00`,cls:`D`,lat:259.5,lng:4420.5},{name:`MONTEZUMAS CHECK-IN`,km:11.9,time:`4:40`,cls:`ALL`,lat:2680.3,lng:2911.3},{name:`OVERHEAT`,km:31.7,time:`9:30`,cls:`X`,lat:2761.6,lng:3778.1},{name:`ALL IN`,km:11.38,time:`4:45`,cls:`E`,lat:2488.5,lng:4632.5},{name:`LATE DEPARTURE`,km:16.49,time:`6:30`,cls:`A`,lat:-948.5,lng:5852.5},{name:`UNDERGROUND`,km:8.16,time:`4:00`,cls:`ALL`,lat:125.5,lng:6557.3},{name:`HOME RUN`,km:15.65,time:`6:30`,cls:`C`,lat:3080.9,lng:7842.5},{name:`CAMPING GONE WRONG`,km:14.76,time:`6:10`,cls:`ALL`,lat:2772.6,lng:8958.3},{name:`MOST WANTED`,km:17.08,time:`6:45`,cls:`S`,lat:1965.5,lng:10172.5}],te=`width:45px;height:45px;border-radius:50%;display:block;position:relative;background-image:url(${e});background-repeat:no-repeat;background-size:contain;`;function ne(){try{return new URLSearchParams(location.search).has(`we-edit`)||location.hash.includes(`we-edit`)}catch{return!1}}var u=ne(),d=ee.map(e=>({...e})),f=!0,p=null,m=null,h=null,g=null,_=!1,v=!1,y=new Set,b=[],x=new Map,S=[],C=new Set,w=null,T=null,E=!1,D=!0,O=[],k=new Set,A=new WeakMap,j=new Set;function re(e){j.add(e),e.signal.addEventListener(`abort`,()=>j.delete(e),{once:!0})}function ie(){for(let e of j)try{e.abort(`disabled`)}catch{}j.clear()}var ae=`we-golden-style`;function oe(e){if(document.documentElement){e();return}let t=window.setInterval(()=>{document.documentElement&&(window.clearInterval(t),e())},10)}function M(){if(document.getElementById(ae))return;let e=document.head||document.documentElement;if(!e){oe(M);return}let t=document.createElement(`style`);t.id=ae,t.textContent=`
.leaflet-marker-icon.event-marker.we-gold { z-index: 100000 !important; }
/* Гоночные трассы: значок перекрашивается из голубого в золотой (форма исходная). */
.leaflet-marker-icon.event-marker.we-gold:not(.we-pursuit) > span {
  filter: hue-rotate(-140deg) saturate(1.5) brightness(1.08);
}
/* Погоня-гонка (красный исходник, напр. TEAM_ESCAPE): перекрас из красного. */
.leaflet-marker-icon.event-marker.we-gold.we-gold-red:not(.we-pursuit) > span {
  filter: hue-rotate(48deg) saturate(1.6) brightness(1.12)
    drop-shadow(0 0 6px rgba(255, 190, 0, .9));
}
/* Погони: золотой вариант (из красного). */
.leaflet-marker-icon.event-marker.we-pursuit-gold > span {
  filter: hue-rotate(48deg) saturate(1.6) brightness(1.12)
    drop-shadow(0 0 6px rgba(255, 190, 0, .9));
}
/* Наведение на имя: значок плавно увеличивается и «дышит» размером. */
.leaflet-marker-icon.event-marker.we-focus { z-index: 100002 !important; }
.leaflet-marker-icon.event-marker.we-focus > span {
  transform-origin: center center;
  animation: we-focus-breathe 1.1s ease-in-out infinite;
}
@keyframes we-focus-breathe {
  0%, 100% { transform: scale(1); }
  50%      { transform: scale(1.4); }
}
.leaflet-marker-icon.event-marker.we-focus:not(.we-gold):not(.we-pursuit) > span {
  filter: drop-shadow(0 0 6px rgba(90, 200, 240, .95));
}
.leaflet-marker-icon.event-marker.we-pursuit.we-focus > span {
  filter: drop-shadow(0 0 6px rgba(255, 90, 90, .95));
}
/* Золотая погоня в фокусе: «дышит» золотым, а не красным. */
.leaflet-marker-icon.event-marker.we-pursuit.we-pursuit-gold.we-focus > span {
  filter: hue-rotate(48deg) saturate(1.6) brightness(1.2)
    drop-shadow(0 0 8px rgba(255, 190, 0, .95));
}
.leaflet-marker-icon.event-marker.we-gold.we-focus > span {
  filter: hue-rotate(-140deg) saturate(1.5) brightness(1.16)
    drop-shadow(0 0 8px rgba(255, 190, 0, .95));
}

/* Окно погони — это Leaflet-тултип (сам следит за значком при зуме/сдвиге);
   внутри используем классы сайта, поэтому вид совпадает с поп-апом трассы. */
.leaflet-tooltip.we-pursuit-tip {
  background: rgba(0, 0, 0, .8);
  border: 1px solid rgb(38, 206, 213);
  border-radius: 0;
  box-shadow: rgba(93, 185, 198, .2) 1px 1px 2px 0, rgba(93, 185, 198, .3) -1px -1px 2px 0;
  color: #f9fafb;
  padding: 8px 10px 5px;
  font-family: NFSWSubHeadline, Prototype, Arial, sans-serif;
  font-size: 12.8px;
  white-space: nowrap;
}
.leaflet-tooltip.we-pursuit-tip::before { display: none !important; }
/* Имя трассы: если не помещается — плавно «едет» влево (бегущая строка) с задержкой старта 1 с. */
.leaflet-tooltip.we-pursuit-tip .we-marquee-content { display: inline-block; white-space: nowrap; will-change: transform; }
.leaflet-tooltip.we-pursuit-tip .we-marquee-content.is-scrolling { animation: we-pursuit-marquee 8s linear 1s infinite; }
.leaflet-tooltip.we-pursuit-tip .we-marquee-item { display: inline-block; white-space: nowrap; padding-right: 44px; }
@keyframes we-pursuit-marquee {
  from { transform: translateX(0); }
  to   { transform: translateX(-50%); }
}

#we-panels {
  position: fixed; left: 14px; bottom: 14px; z-index: 2147483000;
  display: flex; flex-direction: column; gap: 8px; max-width: 370px;
  font-family: NFSWSubHeadline, Prototype, Arial, sans-serif;
}
.we-panel {
  position: relative;
  background-image: radial-gradient(at 100% 0%, rgba(48, 70, 82, .5), rgba(60, 100, 100, .7), rgba(48, 70, 82, .5));
  color: #f9fafb;
  border: 0;
  border-radius: 5px;
  box-shadow: rgb(68, 68, 68) 0 0 1px 0, rgba(60, 130, 120, .6) 0 0 1px 0 inset, rgb(0, 0, 0) 0 0 10px 0;
  padding: 8px 13px;
}
#we-golden-badge { display: flex; flex-direction: column; gap: 3px; }
#we-golden-badge .we-title {
  font-size: 12px; letter-spacing: .09em; color: #ffd54a; text-transform: uppercase;
}
#we-golden-badge .we-name {
  display: flex; align-items: center; gap: 7px;
  font-size: 18px; letter-spacing: .04em; text-transform: uppercase;
}
.we-ico { width: 20px; height: 20px; display: block; flex: 0 0 auto; object-fit: contain; }
.we-ico[hidden] { display: none; }
.we-click { cursor: pointer; }
.we-click:hover { text-decoration: underline; }

#we-lobby .we-lobby-title {
  font-size: 11px; letter-spacing: .09em; color: #9fd8e0; text-transform: uppercase; margin-bottom: 4px;
}
#we-lobby .we-lobby-list { display: flex; flex-direction: column; gap: 2px; max-height: 40vh; overflow-y: auto; }
.we-lobby-row {
  display: flex; align-items: center; gap: 6px;
  font-size: 13px; letter-spacing: .03em; text-transform: uppercase;
}
.we-lobby-row .we-lobby-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.we-lobby-empty { font-size: 12px; color: #cbd5e1; }

/* Режим калибровки */
#we-edit {
  position: fixed; right: 14px; top: 14px; z-index: 2147483001; width: 320px; max-height: 82vh; overflow: auto;
  background: rgba(10, 14, 20, .95); color: #f9fafb;
  border: 1px solid rgba(255, 213, 74, .45); border-radius: 10px; padding: 10px 12px;
  font-family: NFSWSubHeadline, Prototype, Arial, sans-serif; font-size: 12px;
  box-shadow: 0 6px 22px rgba(0, 0, 0, .5);
}
#we-edit h3 { margin: 0 0 6px; font-size: 13px; color: #ffd54a; text-transform: uppercase; letter-spacing: .08em; }
#we-edit .we-edit-hint { color: #94a3b8; font-size: 11px; margin-bottom: 6px; }
#we-edit .we-edit-row { display: flex; gap: 6px; align-items: center; margin-bottom: 3px; }
#we-edit .we-edit-row input {
  flex: 1 1 auto; min-width: 0; background: #0b1020; color: #e5e7eb;
  border: 1px solid #334155; border-radius: 4px; padding: 2px 4px; font: inherit;
}
#we-edit .we-edit-row code { color: #9fd8e0; font-size: 11px; white-space: nowrap; }
#we-edit textarea {
  width: 100%; height: 130px; background: #0b1020; color: #cbd5e1;
  border: 1px solid #334155; border-radius: 4px; font: 11px monospace;
}
#we-edit .we-edit-btns { display: flex; gap: 6px; margin: 6px 0; }
#we-edit button {
  flex: 1; cursor: pointer; background: #1f2937; color: #fff;
  border: 1px solid #475569; border-radius: 6px; padding: 5px; font: inherit;
}
#we-edit button:hover { background: #374151; }
`,e.appendChild(t)}function N(e){let t=e.options?.EventId;return typeof t==`number`?t:void 0}function se(e){let t=N(e);return t!==void 0&&y.has(t)}function P(e){if(!f)return;let t=e._icon,n=se(e);if(!t){if(n){let t=(A.get(e)??0)+1;t<=25&&(A.set(e,t),window.setTimeout(()=>P(e),100))}}else if(n){t.classList.add(`we-gold`),t.title=`Золотой заезд часа: ${p??``}`;let n=N(e),r=n===void 0?void 0:x.get(n)?.EventMode;r&&l.has(r)?t.classList.add(`we-gold-red`):t.classList.remove(`we-gold-red`)}else t.classList.contains(`we-gold`)&&!t.classList.contains(`we-pursuit`)&&(t.classList.remove(`we-gold`),t.classList.remove(`we-gold-red`),t.removeAttribute(`title`))}function F(){for(let e of k)P(e);I(),de()}function I(){for(let e of k){let t=e._icon;if(!t||t.classList.contains(`we-pursuit`))continue;let n=N(e),r=f&&n!==void 0&&C.has(n)?`none`:``;t.style.display!==r&&(t.style.display=r)}}function ce(){for(let e of k){let t=e._icon;t&&(t.classList.remove(`we-gold`),t.classList.remove(`we-gold-red`),t.classList.remove(`we-focus`),t.classList.remove(`event-marker-active`),t.removeAttribute(`title`))}for(let{marker:e}of O)e.closeTooltip?.()}function L(e){for(let e of k)e._icon?.classList.remove(`we-focus`);if(!e)return;let t=e.replace(/\s*\(TR\)\s*$/i,``).trim(),n=O.find(e=>V(e.p.name,t))?.marker;if(!n){let e=b.find(e=>V(e.EventName,t));if(e&&e.EventId!==void 0){let t=e.EventId;for(let e of k)if(N(e)===t&&e._icon&&e._icon.style.display!==`none`){n=e;break}}}n?._icon&&n._icon.classList.add(`we-focus`)}function le(e){return`<div class="map-ui__popup-event__header">
      <img class="map-ui__popup-event__header-car-class-icon" src="${a[e.cls]??a.ALL??``}" width="24px" alt="">
      <div class="map-ui__popup-event__header_marque"><span class="map-ui__popup-event__header_marque-name">${e.name} (TE)</span></div>
    </div>
    <div class="map-ui__popup-event__info" style="margin-bottom:0">
      <div class="map-ui__popup-event__info_text" style="margin-left:auto">
        <div>ПОГОНЯ</div>
        <div>${e.km.toFixed(1)} KM</div>
        <div>${e.time}</div>
      </div>
    </div>`}function ue(e){let t=e.querySelector(`.map-ui__popup-event__header_marque-name`),n=e.querySelector(`.map-ui__popup-event__header_marque`);if(!t||!n)return;let r=t.dataset.text??t.textContent??``;if(t.dataset.text=r,t.querySelector(`.we-marquee-content`)&&(t.textContent=r,t.classList.remove(`we-marquee`)),t.scrollWidth<=n.clientWidth+1)return;e.dataset.weWidth||(e.dataset.weWidth=String(Math.round(e.getBoundingClientRect().width))),e.style.boxSizing=`border-box`,e.style.width=`${Number(e.dataset.weWidth)}px`,t.classList.add(`we-marquee`),t.textContent=``;let i=document.createElement(`span`);i.className=`we-marquee-content is-scrolling`;for(let e=0;e<2;e++){let e=document.createElement(`span`);e.className=`we-marquee-item`,e.textContent=r,i.appendChild(e)}t.appendChild(i);let a=i.firstElementChild,o=a instanceof HTMLElement?a.scrollWidth:t.scrollWidth;i.style.animationDuration=`${Math.max(4,o/45)}s`}function R(){let e=window.L;if(e&&e.divIcon&&e.layerGroup&&w&&!T){T=e.layerGroup();for(let t of d){let n=e.marker([t.lat,t.lng],{icon:e.divIcon({className:`leaflet-marker-icon event-marker we-pursuit`,html:`<span style="${te}"></span>`,iconSize:[45,45],iconAnchor:[22.5,22.5]}),draggable:u,riseOnHover:!0});n.bindTooltip?.(le(t),{direction:`auto`,offset:[14,-10],className:`we-pursuit-tip`,opacity:1,sticky:!1}),n.on?.(`mouseover`,()=>n._icon?.classList.add(`event-marker-active`)),n.on?.(`mouseout`,()=>n._icon?.classList.remove(`event-marker-active`)),n.on?.(`tooltipopen`,e=>{let t=e.tooltip?.getElement?.();t&&window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>ue(t)))}),n.on?.(`dragend`,()=>{let e=n.getLatLng();t.lat=e.lat,t.lng=e.lng,je()}),O.push({p:t,marker:n}),T.addLayer(n)}z(f&&D),de()}}function de(){for(let{p:e,marker:t}of O){let n=t._icon;n&&(g&&V(g.name,e.name)?n.classList.add(`we-pursuit-gold`):n.classList.remove(`we-pursuit-gold`))}}function z(e){if(T&&w){if(e&&!E)try{w.addLayer(T),E=!0}catch{}else if(!e&&E)try{w.removeLayer(T),E=!1}catch{}}}function B(){if(document.getElementById(`toggle-pursuits`))return;let e=document.querySelector(`.map-ui__options_list_layer_toggle`);if(!e)return;let t=document.createElement(`input`);t.className=`map-control toggle`,t.id=`toggle-pursuits`,t.type=`checkbox`,t.checked=D;let n=document.createElement(`label`);n.id=`toggle-pursuits-label`,n.htmlFor=`toggle-pursuits`,n.textContent=`ПОГОНИ`,t.addEventListener(`change`,()=>{D=t.checked,z(f&&D)}),e.append(t,n)}function fe(){document.getElementById(`toggle-pursuits`)?.remove(),document.getElementById(`toggle-pursuits-label`)?.remove()}function pe(){let e=window,t=()=>{let t=e.L;if(!t||typeof t.marker!=`function`)return!1;if(t.__weHooked)return!0;let n=t.marker.bind(t);return t.marker=((...e)=>{let t=n(...e);return typeof t.on==`function`?(t.on(`add`,()=>{k.add(t),!w&&t._map&&(w=t._map),P(t),I(),f&&(B(),R())}),t.on(`remove`,()=>k.delete(t))):k.add(t),t}),t.__weHooked=!0,console.log(r,`перехват маркеров карты установлен`),!0};if(t())return;let n=0,i=window.setInterval(()=>{(t()||++n>1500)&&window.clearInterval(i)},20)}function me(){try{let e=new URLSearchParams(location.search).get(`we-golden-test`);if(e)return e}catch{}let e=location.hash.match(/we-golden-test=([^&]+)/);return e?decodeURIComponent(e[1]):null}function he(e){return e.toLowerCase().replace(/[^a-z0-9]/g,``)}function V(e,t){let n=(e??``).trim().toLowerCase(),r=(t??``).trim().toLowerCase();return!n||!r?!1:n===r||he(n)===he(r)}function ge(e){if(!e||e.includes(`class-icons`))return null;let t=/class-group-([A-Za-z0-9]+)/.exec(e);if(t)return`${o}carclasses/groups_${t[1].toLowerCase()}.png`;let n=/class-([A-Za-z0-9]+)/.exec(e);return n&&n[1].toLowerCase()!==`icons`?`${o}carclasses/${n[1].toUpperCase()}.png`:null}function _e(e){if(!e)return null;let t=Object.keys(c).find(t=>e.includes(t));return t?c[t]:null}function ve(e){let t=e.querySelector(`#boosted_event_name`);return t?{found:!0,name:(t.textContent?.trim()??``)||null}:{found:!1,name:null}}function ye(e){let t=[];for(let n of e.querySelectorAll(`.lobby-item-inner`)){let e=n.querySelector(`span`)?.textContent?.trim()??``;if(!e)continue;let r=[...n.querySelectorAll(`i`)].map(e=>e.className),i=r.find(e=>/(^|\s)class-(group-)?[A-Za-z0-9]+(\s|$)/.test(e)),a=r.find(e=>e.includes(`icon-gamemode-`));t.push({name:e,classIcon:ge(i),modeIcon:_e(a)})}return t}async function be(e){let n=new AbortController;re(n);let r=window.setTimeout(()=>n.abort(),t);try{let t=await fetch(e,{cache:`no-store`,signal:n.signal});if(!t.ok)throw Error(`HTTP ${t.status}`);return new DOMParser().parseFromString(await t.text(),`text/html`)}finally{window.clearTimeout(r)}}async function xe(){try{let e=localStorage.getItem(`MapRegions`);if(e){let t=JSON.parse(e),n=[];for(let e of t??[])for(let t of e.RegionEvents??[])n.push(t);if(n.length)return n}}catch{}let e=new AbortController;re(e);let n=window.setTimeout(()=>e.abort(),t);try{let t=await fetch(`https://core.world-evolved.ru:9000/WorldMap`,{cache:`no-store`,signal:e.signal});if(!t.ok)throw Error(`HTTP ${t.status}`);let n=await t.json(),r=[];for(let e of n.MapRegions??[])for(let t of e.RegionEvents??[])r.push(t);return r}finally{window.clearTimeout(n)}}function Se(){if(y.clear(),g=null,_=!1,!p){m=null,h=null;return}let e=d.find(e=>V(e.name,p))??null;if(e){g=e,m=e.cls,h=`TE`;return}let t=b.filter(e=>V(e.EventName,p));for(let e of t)e.EventId!==void 0&&y.add(e.EventId);_=t.length>0,m=t.length?t[0].CarClass??null:null,h=t.length?t[0].EventMode??null:null}function Ce(){C.clear();for(let e of b)e.EventId!==void 0&&d.some(t=>V(t.name,e.EventName))&&C.add(e.EventId)}async function we(){try{b=await xe(),x.clear();for(let e of b)e.EventId!==void 0&&x.set(e.EventId,e);Ce(),Se(),F()}catch(e){if(!f)return;console.warn(r,`не удалось получить события карты`,e)}}async function Te(){try{let e=await be(`https://world-evolved.ru/stats/matchmaking/?raw=y`),t=me();if(t)p=t,v=!1;else{let t=ve(e);t.found?(p=t.name,v=!1):v=!0}S=ye(e),Se(),F()}catch(e){if(!f)return;console.warn(r,`не удалось обновить «золотой заезд»/лобби`,e),v=!0}finally{De(),ke()}}var Ee=`we-panels`,H=null;function U(){let e=document.createElement(`img`);return e.className=`we-ico`,e.alt=``,e.hidden=!0,e.addEventListener(`error`,()=>{e.hidden=!0}),e}function W(e,t){e&&(t?(e.getAttribute(`src`)!==t&&(e.src=t),e.hidden=!1):(e.hidden=!0,e.removeAttribute(`src`)))}function G(){if(H&&document.documentElement.contains(H))return H;if(!document.documentElement)return null;let e=document.createElement(`div`);e.id=Ee;let t=document.createElement(`div`);t.id=`we-golden-badge`,t.className=`we-panel`;let n=document.createElement(`span`);n.className=`we-title`,n.textContent=`★ Золотой заезд часа`;let r=document.createElement(`span`);r.className=`we-name`;let i=U(),a=U(),o=document.createElement(`span`);o.id=`we-golden-name`,o.className=`we-click`,o.textContent=`—`,o.addEventListener(`mouseenter`,()=>L(p)),o.addEventListener(`mouseleave`,()=>L(null)),r.append(i,a,o),t.append(n,r);let s=document.createElement(`div`);s.id=`we-lobby`,s.className=`we-panel`;let c=document.createElement(`div`);c.className=`we-lobby-title`,c.textContent=`Открытые лобби`;let l=document.createElement(`div`);return l.className=`we-lobby-list`,l.id=`we-lobby-list`,l.addEventListener(`mouseover`,e=>{let t=e.target?.closest(`.we-lobby-name`);t&&L(t.textContent)}),l.addEventListener(`mouseout`,e=>{let t=e.target?.closest(`.we-lobby-name`);t&&!t.contains(e.relatedTarget)&&L(null)}),s.append(c,l),e.append(t,s),document.documentElement.appendChild(e),H=e,e}function K(){let e=G();e&&(e.style.display=f?`flex`:`none`)}function De(){let e=G();if(!e)return;let t=e.querySelector(`#we-golden-name`);t&&(t.textContent=p?g?`${p} (TE)`:p:`—`,t.style.opacity=v?`0.5`:``,t.title=v?`Нет связи с сайтом — показано последнее известное значение`:!p||g||_?``:`Трассы нет в текущих событиях карты (возможно, новая или не в текущей ротации)`);let n=e.querySelectorAll(`#we-golden-badge .we-ico`);W(n[0]??null,m?a[m]??null:null);let r=g?s.TE:h?s[h]??null:null;W(n[1]??null,r),K()}var Oe=``;function ke(){let e=G();if(!e)return;let t=e.querySelector(`#we-lobby-list`);if(!t)return;let n=S.map(e=>`${e.name}|${e.classIcon??``}|${e.modeIcon??``}`).join(`;`);if(!(n===Oe&&t.childElementCount>0)){if(Oe=n,L(null),t.textContent=``,!S.length){let e=document.createElement(`div`);e.className=`we-lobby-empty`,e.textContent=`Сейчас никто не ищет гонку`,t.appendChild(e)}else for(let e of S){let n=document.createElement(`div`);n.className=`we-lobby-row`;let r=U();W(r,e.classIcon);let i=U();W(i,e.modeIcon);let a=document.createElement(`span`);a.className=`we-lobby-name we-click`,a.textContent=e.name,n.append(r,i,a),t.appendChild(n)}}}function q(){return JSON.stringify(d.map(e=>({name:e.name,km:e.km,time:e.time,cls:e.cls,lat:Number(e.lat.toFixed(1)),lng:Number(e.lng.toFixed(1))})),null,2)}function Ae(){let e=document.getElementById(`we-edit`);if(e)return e;if(!document.documentElement)return null;let t=document.createElement(`div`);t.id=`we-edit`;let n=document.createElement(`h3`);n.textContent=`Калибровка погоней`;let r=document.createElement(`div`);r.className=`we-edit-hint`,r.textContent=`Перетаскивай значки на карте; имена можно править. Затем «Скопировать» или «Скачать».`;let i=document.createElement(`div`);i.id=`we-edit-list`;let a=document.createElement(`div`);a.className=`we-edit-btns`;let o=document.createElement(`button`);o.textContent=`Скопировать`,o.addEventListener(`click`,()=>{navigator.clipboard?.writeText(q()).then(()=>{o.textContent=`Скопировано ✓`,window.setTimeout(()=>o.textContent=`Скопировать`,1500)}).catch(()=>{o.textContent=`Ошибка`,window.setTimeout(()=>o.textContent=`Скопировать`,1500)})});let s=document.createElement(`button`);s.textContent=`Скачать`,s.addEventListener(`click`,()=>{let e=new Blob([q()],{type:`application/json`}),t=document.createElement(`a`);t.href=URL.createObjectURL(e),t.download=`pursuits.json`,t.click(),window.setTimeout(()=>URL.revokeObjectURL(t.href),2e3)}),a.append(o,s);let c=document.createElement(`textarea`);return c.id=`we-edit-json`,c.readOnly=!0,t.append(n,r,i,a,c),document.documentElement.appendChild(t),t}function je(){if(!u)return;let e=Ae();if(!e)return;let t=e.querySelector(`#we-edit-list`);t&&(t.textContent=``,d.forEach(e=>{let n=document.createElement(`div`);n.className=`we-edit-row`;let r=document.createElement(`input`);r.value=e.name,r.addEventListener(`input`,()=>{e.name=r.value});let i=document.createElement(`code`);i.textContent=`${e.lat.toFixed(1)}, ${e.lng.toFixed(1)}`,n.append(r,i),t.appendChild(n)}));let n=e.querySelector(`#we-edit-json`);n&&(n.value=q())}function Me(e){e!==f&&(f=e,f?(F(),B(),Q(),Le(),$()):(Ie(),Re(),ie(),ce(),fe()),z(f&&D),I(),K())}var J=!1;function Ne(){let e=document.documentElement?.dataset?.weEnabled;return e===`1`||e!==`0`&&null}function Pe(){window.addEventListener(`message`,e=>{if(e.origin!==location.origin)return;let t=e.data;t&&t.source===n&&t.type===`state`&&(J=!0,Me(t.enabled!==!1))});let e=Ne();e!==null&&(J=!0,Me(e));let t=()=>window.postMessage({source:n,type:`request`},`*`);t();let r=window.setInterval(()=>{J?window.clearInterval(r):t()},500);window.setTimeout(()=>{if(window.clearInterval(r),J)return;let e=window.setInterval(()=>{t(),J&&window.clearInterval(e)},3e4)},15e3)}function Fe(){if(M(),!document.documentElement)return;let e=document.createElement(`div`);e.className=`we-panel`,e.style.cssText=`position:fixed;left:14px;bottom:14px;z-index:2147483000;max-width:340px;font-family:NFSWSubHeadline,Prototype,Arial,sans-serif;`,e.innerHTML=`★ Золотой заезд часа работает на странице <a href="https://world-evolved.ru/worldmap/" style="color:#7fdcff">world-evolved.ru/worldmap</a>`,document.documentElement.appendChild(e)}var Y=0,X=0,Z=0;function Q(){Y||!f||document.hidden||(Y=window.setInterval(()=>void Te(),15e3),X=window.setInterval(()=>void we(),3e5))}function Ie(){Y&&=(window.clearInterval(Y),0),X&&=(window.clearInterval(X),0)}function Le(){!Z&&f&&(Z=window.setInterval(()=>{f&&(B(),R())},1e4))}function Re(){Z&&=(window.clearInterval(Z),0)}async function $(){await Promise.all([we(),Te()])}function ze(){if(location.hostname===`www.world-evolved.ru`)Fe();else{if(u){D=!0;let e=window;e.__weGoldenPursuits=q,e.__weGoldenMarkers=()=>O.map(e=>e.marker)}M(),Pe(),pe(),G(),B(),u&&je(),new URLSearchParams(location.search).has(`we-debug`)&&(window.__weGold=()=>[...k].filter(e=>e._icon?.classList.contains(`we-gold`)).map(e=>({id:N(e),title:e._icon?.title??``}))),K(),window.addEventListener(`onEventsRendered`,()=>{F(),f&&(B(),R())}),f&&($(),Q(),Le()),document.addEventListener(`visibilitychange`,()=>{document.hidden?Ie():f&&(Q(),$())})}}ze()})();
