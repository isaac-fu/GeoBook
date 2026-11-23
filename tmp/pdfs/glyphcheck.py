from pathlib import Path
from reportlab.pdfbase.ttfonts import TTFont
s=Path('tmp/pdfs/build_guide.py').read_text(encoding='utf-8')
f=TTFont('Check','C:/Windows/Fonts/arial.ttf')
print('Unsupported:',[(c,hex(ord(c))) for c in sorted(set(s)) if ord(c)>127 and ord(c) not in f.face.charToGlyph])
