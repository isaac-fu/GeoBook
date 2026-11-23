from reportlab.pdfbase.ttfonts import TTFont
from pathlib import Path
s=Path('tmp/pdfs/build_guide.py').read_text(encoding='utf-8')
for name in ['segoeui.ttf','seguisym.ttf','cambria.ttc','calibri.ttf','arial.ttf']:
 try:
  f=TTFont('Check','C:/Windows/Fonts/'+name)
  print(name,'missing',' '.join(c for c in sorted(set(s)) if ord(c)>127 and ord(c) not in f.face.charToGlyph))
 except Exception as e: print(str(e))
