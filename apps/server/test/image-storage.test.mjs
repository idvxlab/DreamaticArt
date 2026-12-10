import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeGeneratedImage, imageStorageSettings } from '../dist/image-storage.js';
import { readRuntimeConfig, saveRuntimeConfig } from '../dist/config-store.js';

test('opaque new images default to actual JPG, preserve geometry, and quality affects file size', async () => {
 const width=192,height=128;
 const raw=Buffer.alloc(width*height*3);let seed=123;
 for(let i=0;i<raw.length;i++){seed=(seed*1664525+1013904223)>>>0;raw[i]=seed>>>24;}
 const png=await sharp(raw,{raw:{width,height,channels:3}}).png().toBuffer();const original=Buffer.from(png);
 const output=await encodeGeneratedImage(png,{});assert.equal(output.extension,'jpg');assert.equal(output.mimeType,'image/jpeg');assert.equal(output.transparent,false);
 const meta=await sharp(output.bytes).metadata();assert.equal(meta.format,'jpeg');assert.equal(meta.width,width);assert.equal(meta.height,height);assert.ok(output.bytes.length<png.length);assert.deepEqual(png,original);
 const low=await encodeGeneratedImage(png,{DREAMATIC_IMAGE_JPEG_QUALITY:'35'}),high=await encodeGeneratedImage(png,{DREAMATIC_IMAGE_JPEG_QUALITY:'95'});assert.ok(low.bytes.length<high.bytes.length);
});
test('real alpha keeps PNG, fully opaque alpha becomes JPG, PNG option preserves original PNG bytes',async()=>{
 const transparent=await sharp({create:{width:32,height:24,channels:4,background:{r:50,g:90,b:130,alpha:.4}}}).png().toBuffer();
 const preserved=await encodeGeneratedImage(transparent,{});assert.equal(preserved.extension,'png');assert.equal(preserved.transparent,true);assert.deepEqual(preserved.bytes,transparent);assert.equal((await sharp(preserved.bytes).stats()).isOpaque,false);
 const opaque=await sharp({create:{width:32,height:24,channels:4,background:{r:50,g:90,b:130,alpha:1}}}).png().toBuffer();assert.equal((await encodeGeneratedImage(opaque,{})).extension,'jpg');
 assert.deepEqual((await encodeGeneratedImage(opaque,{DREAMATIC_IMAGE_SAVE_FORMAT:'png'})).bytes,opaque);
 const jpeg=(await encodeGeneratedImage(opaque,{})).bytes;const png=await encodeGeneratedImage(jpeg,{DREAMATIC_IMAGE_SAVE_FORMAT:'png'});assert.equal(png.extension,'png');assert.equal((await sharp(png.bytes).metadata()).format,'png');
});
test('WEBP generation is encoded, invalid input/config fails and pre-cancelled conversion never runs',async()=>{
 const webp=await sharp({create:{width:20,height:20,channels:3,background:'red'}}).webp().toBuffer();assert.equal((await encodeGeneratedImage(webp,{})).extension,'jpg');
 await assert.rejects(encodeGeneratedImage(Buffer.from('not an image'),{}),/invalid image/);
 for(const value of ['0','101','85.5','bad'])assert.throws(()=>imageStorageSettings({DREAMATIC_IMAGE_JPEG_QUALITY:value}),/quality/);
 assert.throws(()=>imageStorageSettings({DREAMATIC_IMAGE_SAVE_FORMAT:'gif'}),/save format/);
 const controller=new AbortController();controller.abort();await assert.rejects(encodeGeneratedImage(webp,{},controller.signal),error=>error.name==='AbortError');
});
test('storage configuration is validated and applied atomically, defaults are exposed to admin UI',async t=>{
 const root=await mkdtemp(join(tmpdir(),'image-storage-config-'));t.after(()=>rm(root,{recursive:true,force:true}));const env={};
 const initial=await readRuntimeConfig(root,env);assert.equal(initial.values.DREAMATIC_IMAGE_SAVE_FORMAT,'jpg');assert.equal(initial.values.DREAMATIC_IMAGE_JPEG_QUALITY,'85');
 await saveRuntimeConfig(root,{values:{DREAMATIC_IMAGE_SAVE_FORMAT:'png',DREAMATIC_IMAGE_JPEG_QUALITY:'90'}},env);assert.deepEqual(imageStorageSettings(env),{format:'png',quality:90});
 const before=await readFile(join(root,'.env'),'utf8');await assert.rejects(saveRuntimeConfig(root,{values:{DREAMATIC_IMAGE_SAVE_FORMAT:'jpg',DREAMATIC_IMAGE_JPEG_QUALITY:'101'}},env));assert.equal(await readFile(join(root,'.env'),'utf8'),before);assert.equal(env.DREAMATIC_IMAGE_SAVE_FORMAT,'png');
});
