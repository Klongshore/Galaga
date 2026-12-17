// Builds dist/lanternfall.html: one self-contained file with the scripts inlined.
// The game itself needs no build; this is only for hosting it as a single page.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
for (const name of ['core', 'game']) {
  const js = fs.readFileSync(path.join(root, 'src', name + '.js'), 'utf8');
  html = html.replace(`<script src="src/${name}.js"></script>`, () => `<script>\n${js}\n</script>`);
}
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'lanternfall.html'), html);
console.log('Wrote dist/lanternfall.html');
