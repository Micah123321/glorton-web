import {chromium} from '@playwright/test';
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const page=await browser.newPage({viewport:{width:1100,height:760}});
await page.goto('http://127.0.0.1:5173/.reference/index.html');await page.waitForTimeout(6000);
await page.mouse.click(555,378);await page.waitForTimeout(2000);await page.screenshot({path:'artifacts/original-demo.png'});await page.keyboard.press('Space');await page.waitForTimeout(1000);await page.screenshot({path:'artifacts/original-menu.png'});await browser.close();
