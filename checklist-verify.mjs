import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
const browser=await chromium.launch();
const p=await browser.newPage({acceptDownloads:true});
const button=name=>p.getByRole('button',{name,exact:true});
try{
 await p.goto('http://127.0.0.1:4173');await button('Masuk sebagai Admin').click();await p.locator('nav [data-nav=new]').click();
 const box=p.getByRole('combobox',{name:'Cari alat',exact:true});
 for(const [name,label] of [['Sony FX30 (II)','Dock charger single'],['Sony NX200','Dock charger direct to camera'],['DJI Osmo Action 5 Pro','Underwater case'],['Canon 18-55mm f3.5 (kit)','Pouch'],['DJI Osmo Mobile SE','Unit Utama']]){
  await box.fill(name);await p.getByRole('listbox').getByRole('option').first().click();await p.getByText(new RegExp('^'+label+'$','i')).waitFor({timeout:2500});
 }
 console.log('PASS: all five checklist templates (including Aksesoris) appear in Buat Nota');
}finally{await browser.close();}
