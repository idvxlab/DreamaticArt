import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {marked} from '/Users/nancao/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/marked/lib/marked.esm.js';
import {chromium} from '/Users/nancao/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const dir=path.resolve('tmp/pdfs/design-export');
const source=fs.readFileSync('docs/系统架构设计说明文档.md','utf8');
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
let blocks=[];
let md=source.replace(/```([^\n]*)\n([\s\S]*?)```/g,(_,lang,body)=>{let i=blocks.length;blocks.push(lang.trim()==='mermaid'?`<div class="diagram"><pre class="mermaid">${esc(body)}</pre></div>`:`<pre><code>${esc(body)}</code></pre>`);return `\n\nBLOCKTOKEN${i}END\n\n`});
md=md.replace(/\$\$([\s\S]*?)\$\$/g,(_,tex)=>`\n\n<div class="math" data-display="true" data-tex="${esc(tex.trim())}"></div>\n\n`).replace(/\$([^$\n]+)\$/g,(_,tex)=>`<span class="math" data-tex="${esc(tex)}"></span>`);
md=md.replace(/BLOCKTOKEN(\d+)END/g,(_,i)=>blocks[+i]);
let content=marked.parse(md);
let toc=[];content=content.replace(/<h2>(.*?)<\/h2>/g,(_,t)=>{const id='section-'+toc.length;toc.push([id,t]);return `<h2 id="${id}">${t}</h2>`});
content=content.replace(/<h1>.*?<\/h1>/,'');
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><link rel="stylesheet" href="katex.min.css"><style>
@page{size:A4;margin:18mm 17mm 19mm}*{box-sizing:border-box}body{font-family:"Hiragino Sans GB","PingFang SC",sans-serif;font-size:10pt;line-height:1.65;color:#20252b;margin:0}h1,h2,h3,h4{color:#111820;line-height:1.35;break-after:avoid}h2{font-size:19pt;margin:0 0 18pt;break-before:page}h2#section-0{break-before:auto}h3{font-size:14pt;margin:19pt 0 10pt}h4{font-size:11.5pt;margin:15pt 0 8pt}p{margin:7pt 0;orphans:3;widows:3}ul,ol{padding-left:20pt;margin:7pt 0}li{margin:4pt 0}strong{font-weight:700}table{border-collapse:collapse;width:100%;font-size:9pt;line-height:1.5;margin:12pt 0;table-layout:auto}thead{display:table-header-group}th{background:#eef1f5;font-weight:700;text-align:left}th,td{border:0.5pt solid #cbd2d9;padding:6pt 7pt;vertical-align:top;overflow-wrap:anywhere}tr{break-inside:avoid}blockquote{margin:12pt 0;padding:5pt 12pt;border-left:2pt solid #667c91;background:#f5f7f9}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-family:Menlo,monospace;font-size:8pt;line-height:1.5;padding:10pt;background:#f3f5f7;break-inside:avoid}code{font-family:Menlo,monospace;font-size:.88em;overflow-wrap:anywhere}a{color:#244f75;text-decoration:none;overflow-wrap:anywhere}.math[data-display]{margin:12pt 0;break-inside:avoid}.katex{font-size:1.05em}.katex-display{margin:0}.diagram{margin:14pt 0;break-inside:avoid;text-align:center}.diagram svg{max-width:100%!important;height:auto!important;max-height:225mm}.cover{break-after:page;padding:32mm 5mm 0}.cover h1{font-size:28pt;line-height:1.5;margin:0 0 18pt}.cover .sub{font-size:14pt;color:#536578}.cover .meta{margin:25pt 0 32pt;font-size:10pt;color:#52606c}.toc{padding:0;list-style:none}.toc li{margin:11pt 0;border-bottom:0.5pt solid #d9dfe5;padding-bottom:6pt}.cover p{font-size:11pt}.katex-error{color:red}
</style></head><body><section class="cover"><h1>DreamaticArt<br>系统架构设计说明文档</h1><p class="sub">Designer 预测加工推理与 DAG 规划</p><p class="meta">2026年12月2日 · 未来架构设计</p><p>围绕推理的广度、深度与细节，说明需求调研、设计推理、构建执行及 Skill 经验学习的职责与运行流程。</p><h3>内容导航</h3><ul class="toc">${toc.map(([id,t])=>`<li><a href="#${id}">${t}</a></li>`).join('')}</ul></section>${content}<script src="katex.min.js"></script><script src="mermaid.min.js"></script></body></html>`;
fs.writeFileSync(dir+'/document.html',html);
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const page=await browser.newPage({viewport:{width:1000,height:1300}});
page.on('pageerror',e=>console.log('PAGEERROR',e.message));
await page.goto(pathToFileURL(dir+'/document.html').href);
const result=await page.evaluate(async()=>{
 let errors=[];for(const el of document.querySelectorAll('.math')){try{katex.render(el.dataset.tex,el,{displayMode:el.dataset.display==='true',throwOnError:true,strict:false})}catch(e){errors.push(e.message)}}
 mermaid.initialize({startOnLoad:false,theme:'neutral',securityLevel:'strict',fontFamily:'Hiragino Sans GB',flowchart:{htmlLabels:true,useMaxWidth:true}});
 await mermaid.run({querySelector:'.mermaid'});await document.fonts.ready;
 return {math:document.querySelectorAll('.math').length,diagrams:document.querySelectorAll('.diagram svg').length,errors};
});
console.log(JSON.stringify(result));if(result.errors.length)throw Error('Formula errors');
await page.emulateMedia({media:'print'});
await page.pdf({path:path.resolve('output/pdf/系统架构设计说明文档.pdf'),format:'A4',printBackground:true,displayHeaderFooter:true,headerTemplate:'<div></div>',footerTemplate:'<div style="font-size:8px;color:#66717d;width:100%;padding:0 17mm;display:flex;justify-content:space-between"><span>DreamaticArt · 系统架构设计说明</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',preferCSSPageSize:true});
await browser.close();
