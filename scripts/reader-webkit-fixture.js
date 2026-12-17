import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { Reader } from "/src/views/reader/Reader.tsx";
import { initApi } from "/src/lib/api.ts";
import { useApp, DEFAULTS } from "/src/lib/store.ts";
import { tokenize, paginate } from "/src/lib/tokenize.ts";

const report = message => window.webkit.messageHandlers.result.postMessage(message);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const assert = (ok, message) => { if (!ok) throw Error(message); };
const $ = selector => document.querySelector(selector);
async function test() {
  const settings = { ...DEFAULTS, lang:"it", ui_lang:"en", reader_layout:"scroll", media_rate:"1.5", reader_smooth_follow:"1",
    reader_highlight_word:"1", reader_highlight_paragraph:"0", reader_lantern_style:"highlight", reader_sidebar:"1", reader_hover_translation_it:"1" };
  const text = "Il treno arriva domani. La strada verso il mare è tranquilla.\n\n".repeat(82);
  const tokens = tokenize(text, "it");
  const pages = paginate(tokens);
  const words = tokens.filter(t => t.w);
  const timings = JSON.stringify(words.map(({s,e},i) => [s,e,i/3,(i+1)/3]));
  const lesson = { id:1, title:"Prova", lang:"it", kind:"audio", text, timings, anchor:0, position:0,
    page:0, word_count:words.length, media_path:"data:audio/wav;base64,", duration:words.length/3, completed:false };
  localStorage.setItem("milah-mock-db",JSON.stringify({
    settings, lessons:[lesson], terms:{}, nextId:2, activity:{}, installed:[], playlists:[],
  }));
  await initApi();
  useApp.setState({settings,lessonId:1,view:"reader",autoplay:true,ready:true});
  let time = 0, paused = true;
  Object.defineProperties(HTMLMediaElement.prototype, {
    currentTime:{get:()=>time, set:v=>{time=v;}}, duration:{get:()=>lesson.duration},
    paused:{get:()=>paused}, readyState:{get:()=>4},
    play:{value:async function(){ paused=false; this.dispatchEvent(new Event("play")); }},
    pause:{value:function(){paused=true; this.dispatchEvent(new Event("pause")); }},
  });
  createRoot($("#root")).render(createElement(Reader));
  for (let i=0; i<60 && !$("audio"); i++) await wait(50);
  assert($("audio"),"missing player "+document.body.innerText.slice(0,100));
  $("audio").dispatchEvent(new Event("loadedmetadata"));
  await wait(350);
  const sc = $(".reader-scroll");
  const nodes = [...document.querySelectorAll(".reader-chunk-host")];
  const lamp = $(".lantern");
  assert(sc && lamp && nodes.length && sc.scrollHeight>sc.clientHeight, "missing Reader layout");
  assert(!$(".virtual-spacer"), "ordinary lesson substituted a spacer");
  const boundary = words.findIndex(t => t.s >= tokens[pages[2].start].s);
  const requests = [];
  const original = sc.scrollTo.bind(sc);
  sc.scrollTo = options => {
    requests.push(options.behavior);
    original(options);
  };
  let changes = 0, lastTop = sc.scrollTop, direction = 1;
  const checkGeometry = () => {
    const view = sc.getBoundingClientRect();
    const top = sc.scrollTop;
    assert((top-lastTop)*direction >= -1, "unexpected reversal "+lastTop+" -> "+top);
    if (Math.abs(top-lastTop)>0.5) changes++;
    lastTop = top;
    assert(nodes.some(node => {
      const r = node.getBoundingClientRect();
      return r.bottom > view.top && r.top < view.bottom;
    }), "no mounted text inside viewport at "+top);
    assert(nodes.every(n => n.isConnected), "passage replaced during scroll");
  };
  sc.addEventListener("scroll", checkGeometry);
  const samples = [boundary-4, boundary-1, boundary, boundary+1, boundary+4, boundary+36, boundary+64, boundary+125, words.length-2, 1];
  for (const i of samples) {
    direction = i === 1 ? -1 : 1;
    time = i/3 + 0.02;
    report("sample "+i+" token "+tokens.indexOf(words[i])+" at "+time+" scrollTop "+sc.scrollTop+" of "+sc.scrollHeight+" viewport "+sc.clientHeight);
    for (let frame=0; frame<25 && +$("[data-spoken]")?.dataset.i !== tokens.indexOf(words[i]); frame++) await wait(80);
    await wait(450);
    checkGeometry();
    const word = $("[data-spoken]");
    assert(word && +word.dataset.i === tokens.indexOf(words[i]), "wrong word at "+i+" expected "+tokens.indexOf(words[i])+" got "+word?.dataset.i+" time "+time+" paused "+paused+" hidden "+document.hidden);
    const rect = word.getBoundingClientRect(), view = sc.getBoundingClientRect();
    assert(rect.top>=view.top-2 && rect.bottom<=view.bottom+2, "lost word "+i+" at "+rect.top+" scroll "+sc.scrollTop);
    const page = pages.findIndex(p => +word.dataset.i >= p.start && +word.dataset.i < p.end);
    assert(+$(".page[data-reader-page]").dataset.readerPage === page, "wrong playback page at "+i);
    assert(nodes.every(n => n.isConnected) && lamp === $(".lantern"), "passage or lantern remounted");
    assert(Math.abs(lamp.getBoundingClientRect().left - rect.left + 3)<2, "lantern drift at "+i);
    assert(!$(".follow-pill"), "unexpected return button");
  }
  assert(changes>=3, "missing scroll progression");
  assert(requests.length >= 3, "missing scroll glide requests "+requests.length);
  sc.removeEventListener("scroll", checkGeometry);
  // Also verify Read-along lamp mode + browsing Back-to-current detach/restore cleanly at mid-document.
  time = (boundary + 36) / 3 + 0.02;
  await wait(450);
  await useApp.getState().setSetting("reader_lantern_style", "read-along");
  await wait(80);
  assert($(".page").dataset.readAlong === "1", "read-along did not activate");
  sc.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
  await wait(80);
  assert($(".follow-pill"), "Back to current pill missing on browse detach");
  assert($(".page").dataset.readAlong === "0", "read-along dimming did not lift on browse detach");
  $(".follow-pill").click();
  await wait(580);
  assert(!$(".follow-pill"), "Back to current pill stayed visible after return");
  assert($(".page").dataset.readAlong === "1", "read-along did not restore after return");

  // Verify uniform vertical rhythm in Compact annotated mode across lines with 0, some, and many glosses.
  await useApp.getState().setSetting("line_height", "1.52");
  await useApp.getState().setSetting("font_size_it", "17");
  await useApp.getState().setSetting("word_style", "text");
  await useApp.getState().setSetting("reader_inline_translations_it", "1");
  const pins = {};
  for (const idx of [0, 3, 7, 14, 15, 22]) {
    if (words[idx]) pins[words[idx].s] = { word: words[idx].t, translation: "meaning " + idx, pinnedAt: idx + 1 };
  }
  await useApp.getState().setSetting("lesson_inline_translations_1", JSON.stringify(pins));
  await wait(120);
  const firstPara = $(".page p");
  assert(firstPara, "missing first paragraph");
  const lineTops = [];
  for (const w of firstPara.querySelectorAll(".w")) {
    const y = Math.round(w.getBoundingClientRect().top);
    if (!lineTops.length || Math.abs(y - lineTops[lineTops.length - 1]) > 4) lineTops.push(y);
  }
  for (let i = 1; i < lineTops.length; i++) {
    const gap = lineTops[i] - lineTops[i - 1];
    assert(Math.abs(gap - 42) <= 1.5, "uneven annotated Compact line spacing: " + gap + "px (expected 42px)");
  }
  // Verify gloss font size is 13px at Medium (17px) and adaptive dimmed underline applies to upcoming New word.
  const glossEl = $(".reader-inline-translation");
  assert(glossEl, "missing rendered inline gloss");
  assert(Math.abs(parseFloat(getComputedStyle(glossEl).fontSize) - 13) < 0.2,
    "expected 13px gloss at Medium preset, got " + getComputedStyle(glossEl).fontSize);
  const futureNew = $(".page[data-read-along='1'] p[data-read='future'] .w.s0");
  assert(futureNew && getComputedStyle(futureNew).textDecorationLine.includes("underline"),
    "missing adaptive dimmed underline on upcoming New word");
  // Verify selecting a word does not change its bounding box width or height.
  const sampleWord = firstPara.querySelector(".w");
  const beforeRect = sampleWord.getBoundingClientRect();
  sampleWord.classList.add("sel");
  const afterRect = sampleWord.getBoundingClientRect();
  assert(Math.abs(afterRect.width - beforeRect.width) < 0.5 && Math.abs(afterRect.height - beforeRect.height) < 0.5,
    "selection altered word geometry");
  sampleWord.classList.remove("sel");

  report("PASS "+requests.length+" scroll steps, "+changes+" position changes, "+pages.length+" pages, "+words.length+" words, "+samples.length+" playback positions, stable passages, highlight lamp, read-along detach/return, 42px uniform annotated rhythm, 13px glosses & adaptive dimmed underlines");
}
test().catch(error=>report(String(error)+" "+error.stack));
