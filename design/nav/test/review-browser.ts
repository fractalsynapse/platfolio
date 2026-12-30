import {chromium,expect} from '@playwright/test'
import {start} from './server.ts'
import {strict as assert} from 'node:assert'
const server=await start('design/nav/dist/server/entry.mjs',undefined,'/viewer','spoke',false,false,undefined,true)
try{
 const browser=await chromium.launch()
 try{
 const page=await browser.newPage({viewport:{width:1280,height:800}})
 const errors:string[]=[]
 page.on('pageerror',e=>errors.push(e.message))
 const initial=page.waitForResponse(r=>r.url().endsWith('/viewer-reviews'),{timeout:12000})
 await page.goto(server.origin+'/viewer')
 const snapshot=await (await initial).json()
 assert.equal(snapshot.isolated,true,'Refuse to write to the actual review store')
 const dock=page.locator('#design-dock')
 const preview=page.frameLocator('#product')
 await expect(preview.locator('main')).toBeVisible()
 await page.locator('#review-open').click()
 await expect(dock.locator('h2')).toBeVisible()
 await dock.getByRole('button',{name:'Add feedback'}).click()
 await page.getByRole('textbox',{name:'Feedback',exact:true}).fill('Adjust the heading <script>')
 await page.locator('#review-submit').click()
 await expect(dock.locator('article')).toContainText('Adjust the heading <script>')
 await page.reload()
 await expect(dock.locator('article')).toHaveCount(1)
 await expect(dock.getByLabel('Review status')).toHaveValue('changes-requested')
 await dock.getByRole('button',{name:'Edit',exact:true}).click()
 await page.getByRole('textbox',{name:'Feedback',exact:true}).fill('Adjust spacing')
 await page.locator('#review-submit').click()
 await expect(dock.locator('article p')).toHaveText('Adjust spacing')
 await dock.getByRole('button',{name:'Resolve',exact:true}).click()
 await page.getByLabel('Implementation summary').fill('Updated')
 await page.getByLabel('Changed files',{exact:false}).fill('example.ts')
 await page.getByLabel('Verification and result').fill('Fixture checks passed')
 await page.locator('#review-submit').click()
 await expect(dock.getByLabel('Review status')).toHaveValue('ready-for-review')
 await expect(dock.locator('article')).toHaveCount(0)
 assert.deepEqual(errors,[])
 console.log('Isolated viewer review lifecycle passed')
 }finally{await browser.close()}
}finally{server.stop()}
