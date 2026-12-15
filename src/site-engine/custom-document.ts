/**
 * Prepares a custom-design page (a complete HTML document) for serving: adds a small
 * script that tells the page its Nexora site (so its booking widget can use Nexora's
 * booking API) and a cookieless page-view beacon matching the one on block sites.
 */

type Context = { siteId: string; path: string; phone: string | null; /** Draft preview: no page-view count. */ preview?: boolean };

/** JSON that is safe inside a <script> element. */
function scriptJson(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

const BEACON = `(function(){try{
var n=navigator;if(n.doNotTrack==="1"||n.globalPrivacyControl||n.webdriver)return;
var s=window.NEXORA_SITE,q=new URLSearchParams(location.search),src=q.get("utm_source")||"";
if(!src&&document.referrer){try{var r=new URL(document.referrer).hostname.replace(/^www\\./,"");if(r&&r!==location.hostname.replace(/^www\\./,""))src=r}catch(e){}}
var b=JSON.stringify({siteId:s.siteId,path:("/"+s.path).slice(0,300),source:src.slice(0,100),medium:(q.get("utm_medium")||"").slice(0,60),campaign:(q.get("utm_campaign")||"").slice(0,100)});
if(!(n.sendBeacon&&n.sendBeacon("/api/site-view",new Blob([b],{type:"text/plain"}))))fetch("/api/site-view",{method:"POST",body:b,keepalive:true,headers:{"Content-Type":"text/plain"}}).catch(function(){});
}catch(e){}})();`;

export function prepareCustomDocument(html: string, ctx: Context) {
  const head = `<script>window.NEXORA_SITE=${scriptJson({ siteId: ctx.siteId, path: ctx.path, phone: ctx.phone, preview: ctx.preview === true })};</script>`;
  const tail = ctx.preview ? "" : `<script>${BEACON}</script>`;
  let out = html;
  const headOpen = /<head(\s[^>]*)?>/i.exec(out);
  out = headOpen ? out.slice(0, headOpen.index + headOpen[0].length) + head + out.slice(headOpen.index + headOpen[0].length) : head + out;
  const bodyClose = out.toLowerCase().lastIndexOf("</body>");
  out = bodyClose >= 0 ? out.slice(0, bodyClose) + tail + out.slice(bodyClose) : out + tail;
  return out;
}
