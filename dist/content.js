(function(){const w="readar-global-styles",m="readar-gaze-dot";let c=!1,r=null,a=null,p=window.innerWidth/2,g=window.innerHeight/2,s=window.innerWidth/2,f=window.innerHeight/2,y=Date.now(),x=null,E=0,l=[];function u(t){let n=document.getElementById(w);if(!t||t.isEnabled===!1){n&&n.remove();return}n||(n=document.createElement("style"),n.id=w,(document.head||document.documentElement).appendChild(n)),n.textContent=`
      p, h1, h2, h3, h4, h5, h6, li, span, article {
        font-size: ${t.fontSize}px !important;
        line-height: ${t.lineHeight} !important;
        letter-spacing: ${t.letterSpacing}px !important;
        color: ${t.textColor} !important;
        background-color: ${t.bgColor} !important;
        transition: font-size 0.15s ease, line-height 0.15s ease, letter-spacing 0.15s ease !important;
      }
    `}function A(){let t=document.getElementById(m);return t||(t=document.createElement("div"),t.id=m,t.style.cssText=`
        position: fixed !important;
        top: 0px !important;
        left: 0px !important;
        width: 24px !important;
        height: 24px !important;
        border-radius: 50% !important;
        background: radial-gradient(circle, #ff2d55 50%, #e11d48 90%) !important;
        border: 3px solid #ffffff !important;
        box-shadow: 0 0 16px 4px #ff2d55, 0 2px 10px rgba(0,0,0,0.8) !important;
        pointer-events: none !important;
        z-index: 2147483647 !important;
        transform: translate(-50%, -50%) !important;
        transition: opacity 0.2s ease !important;
        display: block !important;
      `,(document.body||document.documentElement).appendChild(t)),t}function T(t,n){try{if(document.caretRangeFromPoint){const o=document.caretRangeFromPoint(t,n);if(o&&o.startContainer.nodeType===Node.TEXT_NODE){const i=o.startContainer.textContent,e=o.startOffset,d=i.substring(0,e).search(/\s\S*$/),z=i.substring(e).search(/\s/),S=d===-1?0:d+1,C=z===-1?i.length:e+z,D=i.substring(S,C).replace(/[^\w-]/g,"").trim();if(D.length>1)return D.toLowerCase()}}}catch{}try{const o=document.elementFromPoint(t,n);if(o&&o.textContent){const i=o.textContent.trim().split(/\s+/);if(i[0]&&i[0].length>1)return i[0].replace(/[^\w-]/g,"").toLowerCase()}}catch{}return null}function _(t){const n=Date.now();if(t&&t===x){const o=n-E;if(o>=500){const i=l.findIndex(e=>e.word===t&&n-e.timestamp<6e3);i!==-1?(l[i].pause_ms+=50,l[i].timestamp=n):l.push({word:t,pause_ms:o,timestamp:n}),console.log(`[ReadAR Diagnosis 🧠] Eye Fixation >500ms on "%c${t}" (${o}ms)`,"color: #f59e0b; font-weight: bold;"),typeof chrome<"u"&&chrome.storage&&chrome.storage.local.set({readarLiveFixations:l})}}else x=t,E=n}function G(){if(a){try{a.close()}catch{}a=null}try{a=new WebSocket("ws://127.0.0.1:8765"),a.onmessage=t=>{try{const n=JSON.parse(t.data);n.type==="GAZE_DATA"&&(n.norm_x!==void 0&&n.norm_y!==void 0?(s=n.norm_x*window.innerWidth,f=n.norm_y*window.innerHeight):(s=n.screen_x/1920*window.innerWidth,f=n.screen_y/1080*window.innerHeight),y=Date.now())}catch{}},a.onerror=()=>{a=null},a.onclose=()=>{a=null}}catch{a=null}}function h(){if(c)return;c=!0;const t=A();t.style.display="block",G(),r&&clearInterval(r),r=setInterval(()=>{if(!c)return;const n=A();n.style.display="block",p+=(s-p)*.35,g+=(f-g)*.35;const o=Math.round(p),i=Math.round(g);n.style.left=`${o}px`,n.style.top=`${i}px`;const e=T(o,i);e&&_(e)},33),console.log("[ReadAR Gaze Engine] 👁️ Live Eye Gaze Dot Active (Mouse Cursor Tracking Disabled)!")}function b(){if(c=!1,r&&(clearInterval(r),r=null),a){try{a.close()}catch{}a=null}const t=document.getElementById(m);t&&(t.style.display="none"),console.log("[ReadAR Gaze Engine] Eye Gaze Dot Stopped.")}function v(){var t,n,o,i;typeof chrome<"u"&&chrome.storage&&((t=chrome.storage.sync)==null||t.get(["readarSettings"],e=>{e!=null&&e.readarSettings&&u(e.readarSettings)}),(n=chrome.storage.local)==null||n.get(["readarGazeActive","readarLiveFixations"],e=>{e!=null&&e.readarLiveFixations&&(l=e.readarLiveFixations),e!=null&&e.readarGazeActive&&h()}),(o=chrome.storage.onChanged)==null||o.addListener((e,d)=>{d==="local"&&e.readarGazeActive!==void 0&&(e.readarGazeActive.newValue?h():b()),d==="sync"&&e.readarSettings&&u(e.readarSettings.newValue)}),(i=chrome.runtime.onMessage)==null||i.addListener(e=>{e.type==="READAR_SETTINGS_UPDATE"&&e.settings&&u(e.settings),e.type==="READAR_TOGGLE_GAZE"&&(e.active?h():b()),e.type==="READAR_WEBCAM_GAZE_POINT"&&(s=e.x*(window.innerWidth/(window.screen.width||1280)),f=e.y*(window.innerHeight/(window.screen.height||800)),y=Date.now())}))}document.readyState==="loading"?document.addEventListener("DOMContentLoaded",v):v()})();
