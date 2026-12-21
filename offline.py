from pathlib import Path
from base64 import b64encode
root=Path(__file__).resolve().parent
html=(root/'index.html').read_text()
html='\n'.join(line for line in html.splitlines() if not line.startswith('<link'))
html=html.replace('hills.svg','data:image/svg+xml;base64,'+b64encode((root/'hills.svg').read_bytes()).decode())
html=html.replace('<button id=install>Install App</button>','').replace('<script src="install.js"></script><script src="app.js"></script>', '<template id="snapshot"></template><script>'+(root/'app.js').read_text()+'</script>')
assert '<template id="snapshot"></template>' in html and 'src="app.js"' not in html
(root/'offline.html').write_text(html)
