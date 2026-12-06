import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
const browser=await chromium.launch();
try{
 const p=await browser.newPage({viewport:{width:390,height:844}});
 await p.goto('http://127.0.0.1:4173');await p.getByRole('button',{name:'Masuk sebagai Admin'}).click();await p.locator('nav [data-nav=new]').click();
 const box=p.getByRole('combobox',{name:'Cari alat',exact:true});
 assert.equal(await box.count(),1,'Search must be a single labelled combobox');
 assert.equal(await p.getByLabel('Pilih alat',{exact:true}).count(),0);
 await box.fill('FX30');const results=p.getByRole('listbox');
 assert.equal(await results.getByRole('option').count(),2);
 assert.equal(await results.getByRole('option').first().getAttribute('aria-disabled'),'true');
 await box.press('ArrowDown');await box.press('Enter');assert.match(await box.inputValue(),/FX30 \(II\)/);
 await box.fill('alat tidak ada');await p.getByText('Tidak ada alat yang cocok.').waitFor();
 await p.locator('#invoice [name=name]').fill('Uji pencarian');await p.getByRole('button',{name:'Simpan nota'}).click();assert.match(await p.locator('.form-error').first().innerText(),/Pilih alat/);
 await box.fill('Canon EOS M100');await results.getByRole('option').click();assert.equal(await box.inputValue(),'Canon EOS M100');
 await box.press('Escape');assert.equal(await results.count(),0);
 console.log('PASS: one-field search, availability, keyboard, touch-style click, stale selection and empty results');
}finally{await browser.close();}
