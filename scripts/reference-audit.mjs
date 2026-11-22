import {chromium} from '@playwright/test';
const browser=await chromium.launch({headless:true,executablePath:process.env.ARENA_BROWSER});
const page=await browser.newPage({viewport:{width:1100,height:760}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto('http://127.0.0.1:5173/.reference/');await page.waitForTimeout(6500);await page.mouse.click(555,378);await page.waitForTimeout(13000);await page.mouse.click(555,378);await page.waitForTimeout(9000);await page.screenshot({path:'artifacts/original-running.png'});await page.keyboard.press('Space');await page.waitForTimeout(1300);await page.screenshot({path:'artifacts/original-menu-current.png'});console.log({errors});await browser.close();
