// Records the README demo (docs/screenshots/ask.gif) from the live demo, so it can be made again
// when the screen changes. A drawn cursor and captions are added, since a recorded page has neither.
//
//   node scripts/record-demo.mjs [url] [out dir]
//   ffmpeg -ss 2 -i <out dir>/*.webm -vf "fps=10,scale=900:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" docs/screenshots/ask.gif
//   ffmpeg -ss 2 -i <out dir>/*.webm -c:v libx264 -pix_fmt yuv420p -crf 20 -movflags +faststart demo.mp4
import { chromium } from "@playwright/test";
const url = process.argv[2] ?? "https://workdd.github.io/graphrag-inspector/";
const out = (process.argv[3] ?? "demo-video") + "/";
const W = 1280, H = 800;
const b = await chromium.launch({ channel: process.env.CI ? undefined : "chrome" });
const ctx = await b.newContext({ locale: "en-US", viewport: { width: W, height: H }, deviceScaleFactor: 1,
  recordVideo: { dir: out, size: { width: W, height: H } } });
const p = await ctx.newPage();
const wait = (ms) => p.waitForTimeout(ms);
await p.goto(url);
await p.getByRole("tab", { name: "Ask", exact: true }).waitFor();
await p.evaluate(() => {
  const c = document.createElement("div"); c.id = "fake-cursor";
  c.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M3 2l7 19 2.6-7.4L20 11z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>';
  Object.assign(c.style, { position: "fixed", left: "640px", top: "420px", zIndex: 99999, pointerEvents: "none",
    transition: "left .7s cubic-bezier(.4,0,.2,1), top .7s cubic-bezier(.4,0,.2,1)" });
  document.body.appendChild(c);
  const cap = document.createElement("div"); cap.id = "cap";
  Object.assign(cap.style, { position: "fixed", left: "50%", bottom: "28px", transform: "translateX(-50%)", zIndex: 99997,
    background: "rgba(17,17,17,.88)", color: "#fff", font: "600 22px/1.3 -apple-system, system-ui, sans-serif",
    padding: "12px 22px", borderRadius: "10px", pointerEvents: "none", transition: "opacity .3s", opacity: "0", whiteSpace: "nowrap" });
  document.body.appendChild(cap);
  window.__cap = (t) => { cap.style.opacity = "0"; setTimeout(() => { cap.textContent = t; cap.style.opacity = t ? "1" : "0"; }, 250); };
  window.__ripple = (x, y) => { const r = document.createElement("div");
    Object.assign(r.style, { position: "fixed", left: x - 14 + "px", top: y - 14 + "px", width: "28px", height: "28px",
      borderRadius: "50%", border: "3px solid #2563eb", zIndex: 99998, pointerEvents: "none", transition: "all .45s ease-out" });
    document.body.appendChild(r); requestAnimationFrame(() => { r.style.transform = "scale(1.8)"; r.style.opacity = "0"; });
    setTimeout(() => r.remove(), 600); };
  window.__scrollTo = (sel, text, offset, ms) => new Promise((res) => {
    const m = document.querySelector("main.main");
    const t = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim().startsWith(text));
    const to = t.getBoundingClientRect().top + m.scrollTop - offset, from = m.scrollTop, t0 = performance.now();
    const step = (now) => { const k = Math.min(1, (now - t0) / ms), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      m.scrollTop = from + (to - from) * e; k < 1 ? requestAnimationFrame(step) : res(); };
    requestAnimationFrame(step); });
});
async function click(loc) {
  const bx = await loc.boundingBox(); const x = bx.x + bx.width / 2, y = bx.y + bx.height / 2;
  await p.evaluate(([x, y]) => { const c = document.getElementById("fake-cursor"); c.style.left = x + "px"; c.style.top = y + "px"; }, [x, y]);
  await wait(850); await p.evaluate(([x, y]) => window.__ripple(x, y), [x, y]); await loc.click(); await wait(300);
}
const scroll = (sel, text, offset, ms = 1100) => p.evaluate(([s, t, o, m]) => window.__scrollTo(s, t, o, m), [sel, text, offset, ms]);

const cap = (t) => p.evaluate((t) => window.__cap(t), t);
await p.getByRole("button", { name: "Dismiss" }).click().catch(() => {});
await click(p.getByRole("tab", { name: "Graph", exact: true }));
await wait(500);
const sels = p.locator("main select");
await sels.nth(0).selectOption({ label: "clouds" });
await sels.nth(1).selectOption({ index: 2 });
await sels.nth(2).selectOption({ index: 1 });
await p.locator(".graph-canvas-wrap canvas").first().waitFor();
await wait(700);
// Give the map the screen: hide the option rows above it and the notes below, then let it refit.
await p.evaluate(() => { const w = document.querySelector(".graph-canvas-wrap"), main = document.querySelector("main.main");
  for (let e = w; e && e.parentElement !== main; e = e.parentElement)
    for (let s = e.previousElementSibling; s; s = s.previousElementSibling)
      if (!s.querySelector("[role=tab]") && !s.textContent.trim().startsWith("Communities")) s.style.display = "none";
  for (let n = w.nextElementSibling; n; n = n.nextElementSibling) n.style.display = "none";
  window.dispatchEvent(new Event("resize")); });
await wait(400);
await p.evaluate(() => [...document.querySelectorAll("main button")].find((b) => b.textContent.trim() === "Fit")?.click());
await cap("189 entities, 29 communities, laid out in your browser");
await wait(5200);
await cap("No install, no API key: ask the index from a saved run");
await wait(800);
await click(p.getByRole("tab", { name: "Ask", exact: true }));
await wait(600);
await click(p.getByRole("button", { name: "See a saved run" }).first());
await wait(1200);
await p.evaluate(() => new Promise(r=>{const m=document.querySelector("main.main");const t=document.querySelector("textarea");const to=t.getBoundingClientRect().top+m.scrollTop-70,from=m.scrollTop,t0=performance.now();const st=n=>{const k=Math.min(1,(n-t0)/1300),e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;m.scrollTop=from+(to-from)*e;k<1?requestAnimationFrame(st):r()};requestAnimationFrame(st)}));
await cap("Every citation in the answer is a button");
await wait(2400);
await click(p.locator(".search .cite button").nth(1));
await wait(500);
await scroll("div,p", "The answer cited 14 of the 70", 120, 1400);
await cap("It opens the record and the exact text sent to the model");
await wait(3400);
await cap("And what the model was given but ignored, with scores");
await scroll("div", "Entities (10)", 160, 1300);
await wait(3800);
await ctx.close(); await b.close();
