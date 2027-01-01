import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
export async function browser(opts={}){
 const exe=[process.env.ORBITONE_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
 return chromium.launch({executablePath:exe,headless:true,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--mute-audio'],...opts})
}
