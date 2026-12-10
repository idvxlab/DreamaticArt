import test from 'node:test';
import assert from 'node:assert/strict';
import {annotateModelUsage} from '@dreamatic/project-data';
import {portfolioHtml} from '../dist/portfolio-pdf.js';
test('branding replaces old model attribution exactly once without exposing receipts',()=>{
 const usage={schemaVersion:1,reasoning:[{model:'private-reasoner'}],generation:[{model:'private-image'}]};
 const html=annotateModelUsage('<html><body><h1>Work</h1><aside data-dreamatic-models>private-reasoner / private-image</aside></body></html>',usage);
 assert.doesNotMatch(html,/private-reasoner|private-image|data-dreamatic-models/);
 assert.equal(annotateModelUsage(html,usage),html);
 assert.equal(html.match(/Design by Dreamatic·Art/g).length,1);
});
test('every portfolio page carries the same brand and preserves its page number',()=>{
 const work={id:'hero',source:'data:image/png;base64,',caption:'Work',width:100,height:100};
 const html=portfolioHtml({title:'Portfolio',width:800,height:1000,theme:{background:'#fff',foreground:'#222',serif:false},pages:[{kind:'opening',title:'Cover',ids:['hero']},{kind:'detail',title:'Detail',ids:['hero']}]},[work]);
 assert.equal(html.match(/<footer><span>Design by Dreamatic·Art<\/span>/g).length,2);
 assert.match(html,/<span>02<\/span><\/footer>/);
});
