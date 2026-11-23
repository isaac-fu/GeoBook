from pathlib import Path
p=Path('tmp/pdfs/build_guide.py')
s=p.read_text(encoding='utf-8')
s=s.replace("pdfmetrics.registerFontFamily('Arial'", "pdfmetrics.registerFont(TTFont('MathSymbols','C:/Windows/Fonts/seguisym.ttf'))\npdfmetrics.registerFontFamily('Arial'")
s=s.replace("p=Paragraph(txt,st[typ]); w,h=p.wrap(cw,1000)","txt=''.join(('<font name=\"MathSymbols\">'+ch+'</font>') if ord(ch)>127 and ord(ch) not in pdfmetrics.getFont('Arial').face.charToGlyph else ch for ch in txt)\n  p=Paragraph(txt,st[typ]); w,h=p.wrap(cw,1000)")
p.write_text(s,encoding='utf-8')
