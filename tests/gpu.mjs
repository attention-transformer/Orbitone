// Compare both backends with the production inference worker.
import {spawnSync} from 'node:child_process'
const kind=process.argv[2]||'apollo',seconds=process.argv[3]||'1'
for(const backend of ['-cpu','']){
 const child=spawnSync(process.execPath,['tests/engine.mjs',kind+backend,seconds],{stdio:'inherit'})
 if(child.status)process.exit(child.status)
}
