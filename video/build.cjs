// Generates index.html (the HyperFrames composition) from data/timeline.json + data/narration.json.
// Run: node build.cjs   — re-run after changing the narration timing.
const fs = require("node:fs");
const path = require("node:path");

const TL = JSON.parse(fs.readFileSync(path.join(__dirname, "data/timeline.json"), "utf8"));
const LINES = JSON.parse(fs.readFileSync(path.join(__dirname, "data/narration.json"), "utf8"));
const r2 = (n) => Math.round(n * 100) / 100;
const START = TL.scenes.map((s) => r2(Math.max(0, s.voice - 0.35)));
const END = START.map((s, i) => (i + 1 < START.length ? START[i + 1] : TL.total));
const TOTAL = TL.total;

const shield = (size, sw = 2) => `<svg width="${size}" height="${size}" viewBox="0 0 32 32"><path d="M16 2 4 7v8c0 7.5 5.1 13.4 12 15 6.9-1.6 12-7.5 12-15V7L16 2Z" fill="#172D4E" stroke="#4285E8" stroke-width="${sw}"/><path d="m10.5 16 3.8 3.8 7.4-7.6" fill="none" stroke="#8DB6F5" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const tag = (cls, txt) => `<span class="tag ${cls}">${txt}</span>`;

// ---------- scene bodies (markup; [data-in] = seconds after scene start) ----------
const HOOK = "Are we ready?";
const POS = { products: [90, 46], auth: [260, 46], cart: [90, 170], checkout: [260, 170], payments: [430, 110], orders: [430, 230], refunds: [260, 294], inventory: [90, 294] };
const LIT = { checkout: [0, 1.4], payments: [1, 3.0], orders: [1, 3.4], inventory: [1, 3.8], refunds: [2, 5.2] };
const EDGES = [["products", "cart"], ["cart", "checkout"], ["auth", "checkout"], ["checkout", "payments"], ["checkout", "orders"], ["checkout", "inventory"], ["payments", "refunds"], ["orders", "refunds"]];
const TESTS = [["smoke-auth", 1], ["smoke-catalog", 1], ["smoke-cart", 1], ["smoke-checkout", 1], ["checkout-coupon", 1], ["checkout-total-never-negative", 1], ["refunds-never-exceed-charge", 1], ["payments-capture", 1], ["orders-persist", 1], ["inventory-reserve", 1], ["products-search", 0], ["cart-quantity-limit", 0], ["auth-session", 0]];
const RUNS = [["checkout-coupon", "flat coupon takes its value off", 1], ["checkout-total-never-negative", "coupon larger than subtotal", 0], ["checkout-total-never-negative", "per-item coupon is capped", 0], ["inventory-reserve", "checkout decrements stock", 1], ["orders-persist", "order can be read back", 1], ["payments-capture", "captured amount matches total", 1], ["payments-capture", "declined card is not charged", 1], ["refunds-never-exceed-charge", "full refund never exceeds charge", 0], ["refunds-never-exceed-charge", "refund above refundable rejected", 1], ["smoke-auth", "registered user can log in", 1], ["smoke-auth", "wrong password is rejected", 1], ["smoke-cart", "adding items updates subtotal", 1], ["smoke-catalog", "catalog lists priced products", 1], ["smoke-checkout", "checkout charges the subtotal", 1]];
const BARS = [["Test failures", 30, 30, "#DC2626"], ["Code change", 25, 25, "#D97706"], ["Past defects", 11, 20, "#D97706"], ["Coverage gaps", 0, 15, "#4285E8"], ["Performance", 0, 10, "#16A34A"]];
const node = (m, cls = "") => { const [x, y] = POS[m]; return `<g class="${cls}"${cls ? ` id="lit-${m}"` : ""}><rect x="${x - 62}" y="${y - 22}" width="124" height="44" rx="11"/><text x="${x}" y="${y}">${m[0].toUpperCase() + m.slice(1)}</text></g>`; };
const edge = (a, b, hot) => `<line${hot ? ` class="hot" id="hot-${a}-${b}"` : ""} x1="${POS[a][0]}" y1="${POS[a][1]}" x2="${POS[b][0]}" y2="${POS[b][1]}"/>`;
const hotEdges = EDGES.filter(([a, b]) => LIT[a] && LIT[b]);

const SCENES = [
  `<div class="wrap center">
    <div class="eyebrow" data-in="0.2">Before every release</div>
    <div class="hook">${[...HOOK].map((c, k) => `<span class="ch${k >= 7 ? " q" : ""}" id="ch${k}">${c === " " ? "&nbsp;" : c}</span>`).join("")}<span class="cursor" id="cursor"></span></div>
  </div>`,
  `<div class="wrap center">
    <div class="brandbig" data-in="0.1">${shield(130, 1.6)}<div>Release<span>Guard</span> AI</div></div>
    <div class="tagline" data-in="0.7">Know what breaks <em>before</em> you release.</div>
    <div class="card pr" data-in="3.4">
      <div class="ic"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M6 8.5v7M18 15.5V9a3 3 0 0 0-3-3h-4"/><path d="m13 4-2 2 2 2"/></svg></div>
      <div><h3>PR #142 · Allow quantity-based coupons at checkout</h3><div class="meta"><span>primeshop ← feature/qty-coupons</span><span>build 9f538b3</span><span>+4 −3</span></div></div>
      ${tag("info", "PrimeShop demo")}
    </div>
  </div>`,
  `<div class="wrap">
    <div class="eyebrow" data-in="0.1">Step 1 · ChangeIQ</div>
    <h2 data-in="0.2">What changed?</h2>
    <div class="row" style="margin-top:36px">
      <div class="code" data-in="0.9">
        <div class="f">checkout/pricing.js · function priceCart()</div>
        <div class="pre"><span class="r">- const { subtotal } = require("../cart");</span><span class="a">+ const { subtotal, quantity } = require("../cart");</span><span class="c">  function priceCart(cart, coupon) {</span><span class="c">    const sub = subtotal(cart);</span><span class="r" id="capLine">-   const discount = coupon ? Math.min(coupon.value, sub) : 0;</span><span class="a">+   const discount = coupon ? (coupon.perItem ? coupon.value * quantity(cart) : coupon.value) : 0;</span><span class="c">    const total = round(sub - discount);</span><span class="r">-   return { subtotal: sub, discount, total, refundable: total };</span><span class="a">+   return { subtotal: sub, discount, total, refundable: sub };</span></div>
      </div>
      <div class="sigs">
        <div class="sig" data-in="5.0">${tag("danger", "high")}Boundary check removed</div>
        <div class="sig" data-in="5.6">${tag("danger", "high")}Output field "refundable" changed</div>
        <div class="sig" data-in="6.2">${tag("warn", "medium")}New arithmetic on quantity</div>
        <div class="sig" data-in="6.8">${tag("warn", "medium")}Monetary calculation changed</div>
      </div>
    </div>
  </div>`,
  `<div class="wrap">
    <div class="eyebrow" data-in="0.1">Step 2 · ImpactGraph</div>
    <h2 data-in="0.2">What could break?</h2>
    <div class="row" style="margin-top:20px;align-items:center">
      <svg class="graph" viewBox="0 0 520 340">
        ${EDGES.map(([a, b]) => edge(a, b, false)).join("")}${hotEdges.map(([a, b]) => edge(a, b, true)).join("")}
        ${Object.keys(POS).map((m) => node(m)).join("")}${Object.entries(LIT).map(([m, [d]]) => node(m, "lit d" + d)).join("")}
      </svg>
      <div class="apis">
        <div data-in="3.0"><b>POST</b> /api/checkout/confirm</div>
        <div data-in="3.6"><b>POST</b> /api/payments/capture</div>
        <div data-in="4.2"><b>GET</b> /api/orders/{id}</div>
        <div data-in="4.8"><b>GET</b> /api/inventory/{sku}</div>
        <div data-in="5.6"><b>POST</b> /api/refunds</div>
      </div>
    </div>
  </div>`,
  `<div class="wrap">
    <div class="eyebrow" data-in="0.1">Step 3 · BugDNA</div>
    <h2 data-in="0.2">Has this happened before?</h2>
    <div class="matches">
      <div class="match" data-in="2.6" id="m207"><div><div class="id">BUG-207 · verified</div><h4>Negative order total when coupons were stacked</h4></div><div class="s" style="color:var(--warn-ink)">0.63</div><div class="m">${tag("danger", "high")}${tag("", "checkout")}guarded by checkout-total-never-negative</div></div>
      <div class="match" data-in="3.2"><div><div class="id">BUG-279 · verified</div><h4>Order total off by one cent with percentage coupon</h4></div><div class="s" style="color:var(--warn-ink)">0.57</div><div class="m">${tag("warn", "medium")}${tag("", "checkout")}guarded by checkout-coupon</div></div>
      <div class="match" data-in="3.8" id="m311"><div><div class="id">BUG-311 · verified</div><h4>Refund exceeded the charged amount after a coupon was applied</h4></div><div class="s" style="color:var(--danger-ink)">0.39</div><div class="m">${tag("danger", "critical")}${tag("", "refunds")}guarded by refunds-never-exceed-charge</div></div>
    </div>
  </div>`,
  `<div class="wrap">
    <div class="eyebrow" data-in="0.1">Step 4 · TestPilot</div>
    <div class="row" style="margin-top:20px;align-items:center;gap:70px">
      <div class="big" data-in="0.4"><span class="count" id="selCount"></span><span style="color:var(--dim)">/13</span><small>registered tests selected</small></div>
      <div class="tl">${TESTS.map(([n, s], i) => `<div data-in="${r2(1.0 + i * 0.32)}" class="${s ? "" : "off"}"><b>${s ? "✓" : "–"}</b>${n}</div>`).join("")}</div>
    </div>
  </div>`,
  `<div class="wrap">
    <div class="eyebrow" data-in="0.1">Step 5 · Test execution</div>
    <h2 data-in="0.2" style="font-size:52px;margin-top:8px">The tests really run</h2>
    <div class="row" style="margin-top:20px;align-items:flex-start">
      <div class="runs">${RUNS.map(([id, n, p], i) => `<div data-in="${r2(0.9 + i * 0.26)}" class="${p ? "" : "fail"}"><div class="nm">${id} <span>› ${n}</span></div>${tag(p ? "go" : "danger", p ? "PASS" : "FAIL")}</div>`).join("")}</div>
      <div class="fails">
        <div class="failbox" data-in="4.6"><b>CRITICAL FAILURE</b>refund 90.00 exceeds captured charge 36.00 (order PS-1041)</div>
        <div class="failbox high" data-in="5.4"><b>HIGH</b>total was -30</div>
      </div>
    </div>
  </div>`,
  `<div class="wrap">
    <div class="eyebrow" data-in="0.1">Step 6 · RiskIQ</div>
    <h2 data-in="0.2">How risky is this release?</h2>
    <div class="row" style="margin-top:44px;align-items:center;gap:80px">
      <div class="ringbox" data-in="0.6">
        <svg class="ring" viewBox="0 0 330 330"><circle cx="165" cy="165" r="140" stroke="#1A3155"/><circle id="ringFg" cx="165" cy="165" r="140" stroke="#DC2626" stroke-linecap="round" stroke-dasharray="879.6" stroke-dashoffset="879.6" transform="rotate(-90 165 165)"/></svg>
        <div class="ringlabel"><span class="count" id="riskNum"></span><small>RISK / 100</small></div>
      </div>
      <div class="bars">${BARS.map(([n, p, w, c], i) => `<div class="bar" data-in="${r2(1.6 + i * 0.35)}"><span>${n}</span><div class="t"><i id="bar${i}" style="background:${c}"></i></div><span class="v">${p}/${w}</span></div>`).join("")}</div>
    </div>
  </div>`,
  `<div class="wrap center">
    <div class="eyebrow" data-in="0.1">Step 7 · ReleaseGate</div>
    <div style="margin-top:30px"><div class="stamp no" id="nogo">NO_GO</div></div>
    <div class="reasons">
      <div data-in="1.2"><b>Policy</b><span>Critical test refunds-never-exceed-charge failed. This blocks the release whatever the score.</span></div>
      <div data-in="1.8"><b>History</b><span>Same shape as BUG-311 and BUG-207.</span></div>
      <div data-in="2.4"><b>Evidence</b><span>10 of 10 selected tests executed: 8 passed, 2 failed.</span></div>
    </div>
  </div>`,
  `<div class="wrap center">
    <div class="eyebrow" data-in="0.1">PR #143 · discount capped, refunds use the amount charged</div>
    <div class="checks">${Array.from({ length: 14 }, (_, i) => `<i data-in="${r2(0.8 + i * 0.12)}">✓</i>`).join("")}</div>
    <div style="margin-top:40px"><div class="stamp yes" id="go">GO</div></div>
  </div>`,
  `<div class="wrap center">
    <div class="brandbig" data-in="0.1" style="font-size:110px"><div>Release<span>Guard</span> AI</div></div>
    <div class="tagline" data-in="0.8" style="font-size:54px">Know what breaks <em>before</em> you release.</div>
    <div class="eyebrow" data-in="3.4" style="margin-top:50px">Built by Quality Mavericks</div>
    <div class="team">${["Jaimin", "Alok", "Prit", "Vrunda"].map((n, i) => `<div data-in="${r2(4.2 + i * 0.35)}"><b>${n[0]}</b><span>${n}</span></div>`).join("")}</div>
  </div>`,
];

// ---------- timeline script ----------
const STEP_OF = [null, null, 1, 2, 3, 4, 5, 6, 7, null, null];
const js = [];
const at = (t) => r2(t);
SCENES.forEach((_, i) => {
  js.push(`tl.fromTo("#sc${i} .wrap",{opacity:0,y:18},{opacity:1,y:0,duration:0.5,ease:"power3.out"},${at(START[i])});`);
  js.push(`tl.to("#sc${i} .wrap",{opacity:0,duration:0.35,ease:"power1.in"},${at(END[i] - 0.4)});`);
  js.push(`document.querySelectorAll("#sc${i} [data-in]").forEach(el=>tl.fromTo(el,{opacity:0,y:22},{opacity:1,y:0,duration:0.55,ease:"power3.out"},${START[i]}+Number(el.dataset.in)));`);
});
// slow ambient drift so narrated holds never freeze completely
js.push(`tl.fromTo(".glow",{x:-90,y:-30,scale:1},{x:90,y:30,scale:1.1,duration:${TOTAL},ease:"none"},0);`);
// hook typing + cursor
[...HOOK].forEach((_, k) => js.push(`tl.set("#ch${k}",{opacity:1},${at(START[0] + 2.3 + k * 0.1)});`));
const hookDur = END[0] - START[0];
js.push(`tl.to("#cursor",{opacity:0,duration:0.5,ease:"steps(1)",repeat:${Math.max(0, Math.floor(hookDur / 0.5) - 1)},yoyo:true},${START[0]});`);
// ChangeIQ highlight
js.push(`tl.to("#capLine",{backgroundColor:"rgba(220,38,38,0.32)",outlineColor:"rgba(220,38,38,1)",duration:0.3},${at(START[2] + 6.0)});`);
// ImpactGraph lighting + edge flow
Object.entries(LIT).forEach(([m, [, t]]) => js.push(`tl.to("#lit-${m}",{opacity:1,duration:0.4},${at(START[3] + t)});`));
hotEdges.forEach(([a, b]) => {
  js.push(`tl.to("#hot-${a}-${b}",{opacity:1,duration:0.4},${at(START[3] + LIT[b][1])});`);
  js.push(`tl.fromTo("#hot-${a}-${b}",{strokeDashoffset:0},{strokeDashoffset:${-Math.round((END[3] - START[3]) * 30)},duration:${r2(END[3] - START[3])},ease:"none"},${START[3]});`);
});
// BugDNA focus
const FOCUS = { borderColor: "#DC2626", boxShadow: "0 0 0 3px rgba(220,38,38,0.35)" };
const UNFOCUS = { borderColor: "#1A3155", boxShadow: "0 0 0 0px rgba(220,38,38,0)" };
js.push(`tl.to("#m207",${JSON.stringify({ ...FOCUS, duration: 0.3 })},${at(START[4] + 7.0)});`);
js.push(`tl.to("#m207",${JSON.stringify({ ...UNFOCUS, duration: 0.3 })},${at(START[4] + 9.2)});`);
js.push(`tl.to("#m311",${JSON.stringify({ ...FOCUS, duration: 0.3 })},${at(START[4] + 9.2)});`);
// counters + bars + ring
js.push(`tl.fromTo("#selCount",{"--n":0},{"--n":10,duration:3.2,ease:"power2.out"},${at(START[5] + 1.0)});`);
js.push(`tl.fromTo("#riskNum",{"--n":0},{"--n":66,duration:2.2,ease:"power3.out"},${at(START[7] + 1.0)});`);
js.push(`tl.fromTo("#ringFg",{strokeDashoffset:879.6},{strokeDashoffset:${r2(879.6 * 0.34)},duration:2.2,ease:"power3.out"},${at(START[7] + 1.0)});`);
BARS.forEach(([, p, w], i) => js.push(`tl.fromTo("#bar${i}",{width:"0%"},{width:"${r2((p / w) * 100)}%",duration:0.9,ease:"power3.out"},${at(START[7] + 1.8 + i * 0.35)});`));
// stamps
js.push(`tl.fromTo("#nogo",{opacity:0,scale:1.6,rotation:-6},{opacity:1,scale:1,rotation:0,duration:0.35,ease:"power2.out"},${at(START[8] + 3.9)});`);
js.push(`tl.fromTo("#go",{opacity:0,scale:1.6,rotation:-6},{opacity:1,scale:1,rotation:0,duration:0.35,ease:"power2.out"},${at(START[9] + 3.3)});`);
// step indicator: dot i lights when its scene starts, dims when the next begins; label swaps
STEP_OF.forEach((step, i) => {
  if (!step) return;
  js.push(`tl.to("#dot${step}",{backgroundColor:"#4285E8",duration:0.3},${at(START[i])});`);
  js.push(`tl.to("#dot${step}",{backgroundColor:"#2F5C9C",duration:0.3},${at(END[i])});`);
  js.push(`tl.to("#lbl${step}",{opacity:1,duration:0.3},${at(START[i])});`);
  js.push(`tl.to("#lbl${step}",{opacity:0,duration:0.2},${at(END[i] - 0.2)});`);
});

const STEP_NAMES = ["ChangeIQ", "ImpactGraph", "BugDNA", "TestPilot", "Execution", "RiskIQ", "ReleaseGate"];

const html = `<!doctype html>
<html lang="en" data-resolution="landscape">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1920, height=1080" />
<title>ReleaseGuard AI walkthrough</title>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
@font-face{font-family:"DM Sans";src:url("assets/fonts/dmsans.woff2") format("woff2");font-weight:400 800;font-style:normal}
@font-face{font-family:"JetBrains Mono";src:url("assets/fonts/jbmono.woff2") format("woff2");font-weight:400 600;font-style:normal}
@property --n{syntax:"<integer>";inherits:false;initial-value:0}
:root{--bg:#0B1628;--surface:#122440;--surface-2:#172D4E;--line:#24406A;--line-soft:#1A3155;--text:#EAF0FA;--muted:#9AACCA;--dim:#6F84A6;--accent:#4285E8;--accent-ink:#8DB6F5;--go:#16A34A;--go-ink:#4ADE80;--warn:#D97706;--warn-ink:#FBBF24;--danger:#DC2626;--danger-ink:#F87171;--font:"DM Sans",sans-serif;--mono:"JetBrains Mono",monospace}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1920px;height:1080px;overflow:hidden;background:var(--bg)}
#root{position:relative;width:100%;height:100%;overflow:hidden;color:var(--text);font-family:var(--font);-webkit-font-smoothing:antialiased;background:var(--bg)}
.glow{position:absolute;inset:-140px;background:radial-gradient(1200px 700px at 70% 20%,rgba(66,133,232,.13),transparent 60%),radial-gradient(900px 600px at 10% 100%,rgba(23,45,78,.8),transparent 70%)}
.top{position:absolute;top:44px;left:80px;right:80px;display:flex;align-items:center;gap:16px;font-weight:700;font-size:26px;z-index:3}
.steps{margin-left:auto;display:flex;gap:10px;align-items:center}
.steps i{display:block;width:44px;height:6px;border-radius:4px;background:var(--line-soft)}
.lbls{position:relative;width:200px;height:24px;margin-right:10px}
.lbls span{position:absolute;right:0;top:0;opacity:0;font-size:18px;color:var(--muted);font-weight:600;letter-spacing:.1em;text-transform:uppercase;white-space:nowrap}
.scene{position:absolute;inset:0}
.wrap{position:absolute;inset:150px 120px 170px;display:flex;flex-direction:column;justify-content:center}
.wrap.center{align-items:center;text-align:center}
.capclip{position:absolute;left:0;right:0;bottom:52px;display:flex;justify-content:center;z-index:4}
.caption{max-width:1500px;text-align:center;font-size:30px;line-height:1.35;color:#DCE6F6;background:rgba(11,22,40,.85);padding:12px 28px;border-radius:14px;border:1px solid var(--line-soft)}
.eyebrow{font-size:24px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:var(--accent-ink)}
h2{font-size:64px;font-weight:800;margin-top:14px;letter-spacing:-.035em;line-height:1.02}
.card{background:var(--surface);border:1px solid var(--line-soft);border-radius:22px;padding:30px}
.tag{display:inline-flex;align-items:center;justify-content:center;font-size:20px;font-weight:600;padding:5px 14px;border-radius:999px;border:1px solid var(--line);color:var(--muted);white-space:nowrap}
.tag.go{color:var(--go-ink);border-color:rgba(22,163,74,.5);background:rgba(22,163,74,.12)}
.tag.warn{color:var(--warn-ink);border-color:rgba(217,119,6,.5);background:rgba(217,119,6,.12)}
.tag.danger{color:var(--danger-ink);border-color:rgba(220,38,38,.55);background:rgba(220,38,38,.13)}
.tag.info{color:var(--accent-ink);border-color:rgba(66,133,232,.5);background:rgba(66,133,232,.12)}
.row{display:flex;gap:28px;align-items:stretch}
.hook{font-size:150px;font-weight:800;letter-spacing:-.05em;line-height:1;margin-top:30px;display:flex;align-items:center}
.ch{display:inline-block;opacity:0}.ch.q{color:var(--accent)}
.cursor{display:inline-block;width:10px;height:130px;background:var(--accent);margin-left:8px}
.brandbig{display:flex;align-items:center;gap:30px;font-size:120px;font-weight:800;letter-spacing:-.045em}
.brandbig span{color:var(--accent)}
.tagline{font-size:46px;font-weight:500;margin-top:18px}.tagline em{font-style:normal;color:var(--accent-ink)}
.pr{display:flex;gap:26px;align-items:center;margin-top:60px;width:1250px;text-align:left}
.pr .ic{width:80px;height:80px;border-radius:18px;background:var(--surface-2);display:grid;place-items:center;color:var(--accent-ink);flex:none}
.pr h3{font-size:36px;letter-spacing:-.02em}
.pr .meta{font-family:var(--mono);font-size:22px;color:var(--muted);margin-top:8px;display:flex;gap:28px}
.pr .tag{margin-left:auto}
.code{background:#08111F;border:1px solid var(--line-soft);border-radius:18px;font-family:var(--mono);font-size:18.5px;line-height:1.85;flex:1.75;overflow:hidden}
.code .f{padding:14px 22px;border-bottom:1px solid var(--line-soft);color:var(--muted);font-size:20px}
.code .pre{padding:12px 0}
.code .pre span{display:block;padding:0 22px;white-space:pre}
.code .a{background:rgba(22,163,74,.14);color:#B7F0C8}.code .r{background:rgba(220,38,38,.14);color:#FBC4C4}.code .c{color:var(--muted)}
#capLine{outline:3px solid rgba(220,38,38,0);outline-offset:-3px}
.sigs{flex:1;display:flex;flex-direction:column;gap:16px;justify-content:center}
.sig{display:flex;gap:16px;align-items:center;font-size:27px;font-weight:600}
.graph{width:1040px;height:auto;flex:none}
.graph line{stroke:#24406A;stroke-width:2.5}
.graph line.hot{stroke:#D97706;stroke-width:3;stroke-dasharray:9 9;opacity:0}
.graph rect{fill:#0E1D35;stroke:#2A4A78;stroke-width:2}
.graph text{fill:#C8D5EA;font-family:var(--font);font-size:22px;font-weight:700;text-anchor:middle;dominant-baseline:central}
.graph .lit{opacity:0}
.graph .d0 rect{fill:#1B3A6B;stroke:#4285E8;stroke-width:4}
.graph .d1 rect{fill:#3A2A10;stroke:#D97706;stroke-width:3}
.graph .d2 rect{fill:#2A2414;stroke:#B08433;stroke-width:3;stroke-dasharray:7 5}
.apis{font-family:var(--mono);font-size:23px;color:var(--muted);display:flex;flex-direction:column;gap:14px}
.apis b{color:var(--warn-ink);font-weight:500}
.matches{display:flex;flex-direction:column;gap:16px;margin-top:36px}
.match{display:grid;grid-template-columns:1fr auto;gap:8px 24px;align-items:center;background:var(--surface);border:1px solid #1A3155;border-radius:18px;padding:22px 28px}
.match .id{font-family:var(--mono);font-size:20px;color:var(--accent-ink)}
.match h4{margin-top:4px;font-size:31px;letter-spacing:-.015em}
.match .s{font-family:var(--mono);font-size:44px;font-weight:600}
.match .m{grid-column:1/-1;display:flex;gap:10px;align-items:center;font-size:20px;color:var(--muted)}
.tl{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:10px 30px}
.tl div{display:flex;gap:14px;align-items:center;font-family:var(--mono);font-size:22px;padding:9px 14px;border-radius:10px;background:var(--surface);border:1px solid var(--line-soft)}
.tl div.off{color:var(--dim);background:transparent}
.tl b{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-size:15px;flex:none;background:var(--accent);color:#08111F}
.tl div.off b{background:var(--line-soft);color:var(--muted)}
.big{font-size:150px;font-weight:800;letter-spacing:-.05em;line-height:.9}
.big small{display:block;font-size:30px;font-weight:500;color:var(--muted);letter-spacing:0;margin-top:14px}
.count{counter-reset:n var(--n)}.count::after{content:counter(n)}
.runs{display:flex;flex-direction:column;gap:4px;flex:1.3}
.runs > div{display:grid;grid-template-columns:1fr 100px;gap:14px;align-items:center;font-family:var(--mono);font-size:17px;padding:3px 12px;border-radius:9px;background:var(--surface);border:1px solid var(--line-soft)}
.runs > div.fail{border-color:rgba(220,38,38,.55);background:rgba(220,38,38,.1)}
.runs .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.runs .nm span{color:var(--dim)}
.runs .tag{font-size:16px;padding:2px 10px}
.fails{flex:1;display:flex;flex-direction:column;gap:20px}
.failbox{background:rgba(220,38,38,.12);border:2px solid rgba(220,38,38,.6);border-radius:18px;padding:26px;font-family:var(--mono);font-size:25px;color:#FBC4C4;line-height:1.5}
.failbox b{display:block;font-family:var(--font);font-size:22px;letter-spacing:.12em;color:var(--danger-ink);margin-bottom:10px}
.failbox.high{border-color:rgba(217,119,6,.6);background:rgba(217,119,6,.1);color:#FDE3B0}.failbox.high b{color:var(--warn-ink)}
.ringbox{position:relative;width:330px;height:330px;flex:none}
.ring{width:330px;height:330px}
.ring circle{fill:none;stroke-width:22}
.ringlabel{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:96px;font-weight:800;line-height:1}
.ringlabel small{font-size:22px;font-weight:600;color:var(--muted);letter-spacing:.14em;margin-top:14px}
.bars{display:flex;flex-direction:column;gap:24px;flex:1}
.bar{display:grid;grid-template-columns:270px 1fr 110px;gap:22px;align-items:center;font-size:28px;font-weight:600}
.bar .t{height:18px;border-radius:10px;background:#08111F;border:1px solid var(--line-soft);overflow:hidden}
.bar .t i{display:block;height:100%;width:0%;border-radius:10px}
.bar .v{font-family:var(--mono);text-align:right;color:var(--muted);font-size:26px}
.stamp{display:inline-block;font-size:230px;font-weight:800;letter-spacing:-.05em;line-height:1;padding:10px 60px;border-radius:30px;border:6px solid;opacity:0}
.stamp.no{color:var(--danger-ink);border-color:var(--danger);background:rgba(220,38,38,.1)}
.stamp.yes{color:var(--go-ink);border-color:var(--go);background:rgba(22,163,74,.1)}
.reasons{display:flex;flex-direction:column;gap:16px;margin-top:40px;width:1300px;text-align:left}
.reasons div{display:grid;grid-template-columns:190px 1fr;gap:20px;font-size:27px;color:var(--muted)}
.reasons b{color:var(--text);font-size:21px;letter-spacing:.12em;text-transform:uppercase;padding-top:4px}
.checks{display:flex;gap:12px;flex-wrap:wrap;width:900px;justify-content:center;margin-top:40px}
.checks i{width:52px;height:52px;border-radius:12px;background:rgba(22,163,74,.15);border:2px solid rgba(22,163,74,.6);display:grid;place-items:center;color:var(--go-ink);font-style:normal;font-size:26px;font-weight:800}
.team{display:flex;gap:22px;margin-top:56px}
.team div{background:var(--surface);border:1px solid var(--line-soft);border-radius:20px;padding:22px 36px;text-align:center;min-width:210px}
.team b{display:grid;place-items:center;width:72px;height:72px;margin:0 auto 12px;border-radius:50%;background:var(--surface-2);color:var(--accent-ink);font-size:30px}
.team span{font-size:30px;font-weight:700}
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL}" data-width="1920" data-height="1080">
  <div class="glow"></div>
  <div class="top">${shield(40)} ReleaseGuard AI
    <div class="steps"><div class="lbls">${STEP_NAMES.map((n, i) => `<span id="lbl${i + 1}">${n}</span>`).join("")}</div>${STEP_NAMES.map((_, i) => `<i id="dot${i + 1}"></i>`).join("")}</div>
  </div>
${SCENES.map((body, i) => `  <section id="sc${i}" class="scene clip" data-start="${START[i]}" data-duration="${r2(END[i] - START[i])}" data-track-index="1">
  ${body}
  </section>`).join("\n")}
${TL.scenes.map((s, i) => `  <div id="cap${i}" class="capclip clip" data-start="${r2(Math.max(0, s.voice - 0.1))}" data-duration="${r2(s.dur + 0.5)}" data-track-index="2"><div class="caption">${LINES[i]}</div></div>`).join("\n")}
  <audio id="soundtrack" src="assets/soundtrack.wav" data-start="0" data-duration="${TOTAL}" data-track-index="3"></audio>
</div>
<script>
const tl = gsap.timeline({ paused: true });
${js.join("\n")}
window.__timelines["main"] = tl;
tl.seek(0);
</script>
</body>
</html>
`;
fs.writeFileSync(path.join(__dirname, "index.html"), html);
console.log("index.html written:", SCENES.length, "scenes,", TL.scenes.length, "captions,", js.length, "timeline lines, duration", TOTAL);
