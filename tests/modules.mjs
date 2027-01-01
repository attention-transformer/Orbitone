import {build} from 'esbuild'
export async function load(names) {
 const output=await build({stdin:{contents:names.map(x=>"export * from './src/"+x+".ts'").join('\n'),resolveDir:process.cwd()},write:false,platform:'node',bundle:true,format:'esm',target:'es2022'})
 return import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].contents).toString('base64'))
}
