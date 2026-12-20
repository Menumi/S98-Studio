// No driver database, saved profiles or user media are inputs to this build.
const fs = require('node:fs');
const esbuild = require('esbuild');
const read = file => fs.readFileSync(file, 'utf8');
const bundle = esbuild.buildSync({
  entryPoints: ['media.cjs'], bundle: true, format: 'iife', globalName: 's98Media',
  platform: 'browser', minify: true, write: false
}).outputFiles[0].text;
const licenses = ['gifenc/LICENSE.md', 'gifuct-js/LICENSE', 'js-binary-schema-parser/LICENSE']
  .map(f => f + '\n' + read('node_modules/' + f)).join('\n');
const logo = 'data:image/svg+xml;base64,' + fs.readFileSync('brand/S98.svg').toString('base64');
const styles = ['gif','rgb','shell','polish','remap','confirm','library','overview','rgb-extra','gif-extra','tester'];
const scripts = ['library','video','gif','rgb','remap','tester','overview','shell'];
const keys = JSON.parse(read('keys.json'));
if (keys.length !== 96 || new Set(keys.map(k => k.id)).size !== 96) throw Error('Invalid S98 layout');
const code = [bundle, 'window.KEYS=' + JSON.stringify(keys), ...scripts.map(f => read(f+'.js'))];
const html = read('shell.html').replaceAll('@@S98_MARK@@', logo)
  .replace('/*STYLES*/', () => styles.map(f => read(f+'.css')).join('\n'))
  .replace('/*CODE*/', () => code.join('\n;\n').replaceAll('</script', '<\\/script'));
fs.writeFileSync('studio.html', html + '\n<!--\n' + licenses.replaceAll('--','—') + '\n-->');
